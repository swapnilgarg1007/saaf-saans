"""The Saaf Saans agent: Strands Agents SDK + Amazon Nova Pro on Bedrock.

The agent decides between the options the deterministic planner produced and
explains each decision in one line. Every choice and every number it writes is
checked against the planner's output. If anything fails, the app falls back to
the planner's default choice and a template reason, so it never breaks.
"""

import json
import os
import re
from typing import Literal

from pydantic import BaseModel, Field, field_validator

import bedrock
from planner import NEAR_TIE, avg_exposure, cleanest, if_must, mask_tail, note_window, someone_elses_hours, template_reason, to_hhmm, to_minutes, trip_spans, whole
from rules import MASK_ABOVE, NON_SWAPPABLE_KINDS, category, verdict

PLAN_SYSTEM_PROMPT = """You are Saaf Saans. You help Indian families plan their day around winter smog.

You get each plan with its people, an optional note from the family, the usual start time, and up to
three candidate times. Every time was already scored with fixed air-quality rules: average PM2.5 in
µg/m³, CPCB category, a verdict for the most sensitive person (good, ok, unsafe), and how many percent
cleaner it is than the usual time.

For every plan decide:
- status: "kept" (stay at the usual time), "moved" (pick a candidate), "indoor_swap" (no outdoor time is
  safe, so do it indoors), or "mask" (commutes only: keep the usual time and wear an N95).
- start: exactly the usual start or one of the candidate starts. Never invent a time.
- reason: one warm, specific sentence of 15 to 30 words for a parent. It MUST name the person, give the
  new time, and compare the PM2.5 numbers (usual vs chosen) or the percent cleaner. Use only numbers from
  the data, rounded to whole numbers. Write times like 7 AM or 3 PM. No medical claims.

Notes are hard constraints. If a note says someone is busy (for example "school from 8 AM to 2 PM"),
do not choose a time inside that period, and do not start an activity right as it ends: leave at least
30 minutes to get there. Mention the note in the reason when it changed your choice, and only if it is true: "after school" only
when your start time is later than the end of school.
Do not give one person two activities at the same time. Otherwise prefer the cleanest candidate.
Never choose a candidate whose verdict is "unsafe" for an outdoor activity; use indoor_swap instead.
A person called "Me" is the one using the app: write "your" and "you", never "Me's".

For "indoor_swap", the reason must name the person, say to do it indoors, and compare the cleanest
outdoor PM2.5 with their limit. Never give a time for the indoor activity itself. If "least_bad_if_must" is given, you may add that its start is the least bad
time if they really must go out, with an N95. For "mask", the reason must name the person, give the start
time and the PM2.5 there, and say to wear an N95.

Also fill "busy" with every busy period the note mentions, in 24-hour HH:MM (for "tuition 5 to 7 PM"
write 17:00-19:00). Leave it empty when there is no note.

The reason must describe YOUR chosen start time exactly. Mention start times only, never when the activity ends. Style examples (different family, made-up
numbers; never copy their names, times or numbers):
- "Move Dadi's yoga from 6 AM to 1 PM, when PM2.5 falls from about 120 to 55."
- "Shift Riya's football to 5 PM, after tuition, with PM2.5 near 60 instead of 110 at 7 AM."
- "Keep Kabir's scooter ride at 10 AM, where PM2.5 is about 130, and wear an N95."
- "Do Dadi's yoga indoors today: even the cleanest outdoor PM2.5 is about 95, above her limit of 60."
"""

ASK_SYSTEM_PROMPT = """You are Saaf Saans. Answer the family's follow-up question about today's plan in
2-3 short, friendly sentences, addressed to the family. Use the check_time tool to look up any time you
talk about. Only use numbers returned by the tool or present in the plan, rounded to whole numbers, and
write times like 8 AM. Suggest the cleaner alternative when the asked time is worse. Give guidance, not
medical advice. Reply with the answer only."""


class Busy(BaseModel):
    start: str = Field(description="HH:MM, 24-hour")
    end: str = Field(description="HH:MM, 24-hour")


class Decision(BaseModel):
    id: str
    busy: list[Busy] = Field(default_factory=list,
                             description="Times the plan's note says these people are busy, e.g. school 08:00-14:00. Empty if no note.")
    status: Literal["kept", "moved", "indoor_swap", "mask"]
    start: str = Field(default="", description="HH:MM, the usual start or one of the candidate starts")
    reason: str = ""

    # One slip in one field must not throw away the decisions for the whole family.
    @field_validator("status", mode="before")
    @classmethod
    def _status(cls, v):
        v = str(v).strip().lower().replace(" ", "_").replace("-", "_")
        return {"keep": "kept", "move": "moved", "indoor": "indoor_swap", "indoors": "indoor_swap", "swap": "indoor_swap"}.get(v, v)

    @field_validator("busy", mode="before")
    @classmethod
    def _busy(cls, v):
        return [b for b in v if not isinstance(b, dict) or {"start", "end"} <= set(b)] if isinstance(v, list) else []

    @field_validator("start", "reason", mode="before")
    @classmethod
    def _text(cls, v):
        return "" if v is None else str(v)


class DayDecisions(BaseModel):
    decisions: list[Decision]


def _agent_view(planned: dict) -> list[dict]:
    """Trim the planner output to what the model needs."""
    view = []
    for p in planned["plans"]:
        if "error" in p:
            continue
        view.append({
            "id": p["id"], "activity": p["activity"], "kind": p["kind"], "note": p["note"],
            "people": [f"{m['name']} ({m['label']})" for m in p["people"]],
            "duration_min": p["duration_min"],
            "usual": p["usual"],
            "usual_time_not_allowed": bool(p.get("usual_passed")),
            "busy_times_from_note": p.get("busy", []),
            "candidates": [{**o, "pct_cleaner_than_usual": _pct(p.get("usual"), o)} for o in p["options"]],
            "rule_default": p["default"],
            "least_bad_if_must": if_must(p, p["default"]["start"]),
        })
    return view


def _pct(usual: dict | None, o: dict) -> int | None:
    if not usual or not usual["avg_pm2_5"]:
        return None
    return round(100 * (usual["avg_pm2_5"] - o["avg_pm2_5"]) / usual["avg_pm2_5"])


THINKING_RE = re.compile(r"<thinking>.*?</thinking>", re.S | re.I)


def clean_text(text: str) -> str:
    """Remove the model's <thinking> blocks and stray tags."""
    text = THINKING_RE.sub("", text or "")
    text = re.sub(r"</?(thinking|response|answer)>", "", text, flags=re.I)
    return " ".join(text.split())


def _allowed_numbers(p: dict) -> set[str]:
    nums = {"2", "5", "2.5", "95", "1", "0", "30"}  # PM2.5, N95, "one", 30-minute buffer
    nums.update(re.findall(r"\d+", p.get("note") or ""))  # times the family wrote in the note
    must = if_must(p, p["default"]["start"]) if p.get("all_options") else None
    for o in [p.get("usual"), must] + p["options"]:
        if not o:
            continue
        nums.add(str(whole(o["avg_pm2_5"])))  # same rounding as the card, so 74.5 is "75", never "74"
        for t in (o["start"], o["end"]):
            h, m = (int(x) for x in t.split(":"))
            nums.update({str(h), f"{h:02d}", str(h % 12 or 12), str(m), f"{m:02d}", t})
    d = p["default"]
    if d.get("drop_pct") is not None:
        nums.add(str(d["drop_pct"]))
    usual = p.get("usual")
    if usual:
        for o in p["options"]:
            if usual["avg_pm2_5"]:
                nums.add(str(round(100 * (usual["avg_pm2_5"] - o["avg_pm2_5"]) / usual["avg_pm2_5"])))
    nums.update({str(p["duration_min"]), str(p["limits"]["ideal"]), str(p["limits"]["limit"])})
    return nums


TIME_12H = re.compile(r"\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m\b", re.I)
TIME_24H = re.compile(r"\b(\d{1,2}):(\d{2})\b(?!\s*[ap]\.?\s*m)", re.I)


def _times_in(text: str) -> set[int]:
    """All clock times mentioned in a text, as minutes after midnight."""
    out = set()
    for h, m, ap in TIME_12H.findall(text or ""):
        h = int(h) % 12 + (12 if ap.lower() == "p" else 0)
        out.add(h * 60 + int(m or 0))
    for h, m in TIME_24H.findall(TIME_12H.sub(" ", text or "")):
        out.add(int(h) * 60 + int(m))
    return out


def _parse_busy(busy) -> list[tuple[int, int]]:
    spans = []
    for b in busy or []:
        try:
            a, z = to_minutes(b.start), to_minutes(b.end)
        except Exception:
            continue
        if 0 <= a < z <= 24 * 60:
            spans.append((a, z))
    return spans


TRAVEL_BUFFER_MIN = 30


# Words from the data the model was shown ("usual_time_not_allowed"), or "You, move your run".
_AWKWARD = re.compile(r"\b(?:not allowed|candidates?|verdict|rule default)\b|^You\b"
                      r"|\bindoors? at \d", re.I)  # "do it indoors at 2 PM" mixes the indoor plan with the outdoor time
MUCH_CLEANER = 5.0  # µg/m³


def usual_start(p: dict) -> str | None:
    return p["usual"]["start"] if p.get("usual") else None


def _no_labels(reason: str, p: dict) -> str:
    """The model copies the health label it was shown: "Papa (Elder)'s walk" -> "Papa's walk"."""
    for m in p["people"]:
        reason = re.sub(rf"\s*\(\s*{re.escape(m['label'])}\s*\)", "", reason, flags=re.I)
    return reason


def _agent_spans(p: dict, d) -> list[tuple[int, int]]:
    """Busy times the agent read from the note, unless the rules know better."""
    if not d or note_window(p.get("note")) or someone_elses_hours(p.get("note"), p["people"]):
        return []  # "free 3 to 5 pm", "only evenings": the model tends to list the free time as busy
    spans = _parse_busy(d.busy)
    if p["kind"] in NON_SWAPPABLE_KINDS and p.get("usual"):
        spans = trip_spans(spans, to_minutes(p["usual"]["start"]), p["duration_min"])
    return spans


def _open(o: dict, p: dict, spans) -> bool:
    return not _clashes(o["start"], p["duration_min"], spans)


def _clashes(start: str, duration: int, spans: list[tuple[int, int]]) -> bool:
    s0 = to_minutes(start)
    s1 = s0 + duration
    return any(s0 < z + TRAVEL_BUFFER_MIN and a < s1 for a, z in spans)


UNTIL_TIME = re.compile(r"\b(?:until|till|ending at|ends at|finishing at)\s+\d{1,2}(?::\d{2})?(?:\s*[ap]\.?\s*m\b)?", re.I)


def _times_match(reason: str, p: dict, start: str, spans) -> bool:
    """Every time in the reason must be the usual or chosen START, or come from the note.

    An end time is only accepted right after words like "until", so "from 7 AM to 3:45 PM"
    can't pass when the activity really starts at 3 PM.
    """
    allowed = {to_minutes(start)}
    if p.get("usual"):
        allowed.add(to_minutes(p["usual"]["start"]))
    allowed |= _times_in(p.get("note") or "")
    for a, z in spans:
        allowed |= {a, z}
    ends = {to_minutes(start) + p["duration_min"]}
    if p.get("usual"):
        ends.add(to_minutes(p["usual"]["end"]))
    until_times = set()
    for m in UNTIL_TIME.finditer(reason):
        until_times |= _times_in(m.group(0)) or {int(x) * 60 for x in re.findall(r"\d{1,2}", m.group(0))[:1]}
    if not until_times <= ends | allowed:
        return False
    said = _times_in(UNTIL_TIME.sub(" ", reason))
    # A reason that names times must name the chosen one: "to 3 PM" (from the note) is wrong on a 2 PM card.
    return said <= allowed and (not said or to_minutes(start) in said)


def _reason_is_good(reason: str, p: dict) -> bool:
    """Specific enough for the demo: names a person, has a number, 10+ words."""
    names = [m["name"].lower() for m in p["people"]]
    words = set(re.findall(r"[a-z']+", reason.lower()))
    # "Me" is the person using the app, so "your"/"you" counts as naming them.
    has_name = not names or any(n in reason.lower() if n != "me" else bool(words & {"your", "you"}) for n in names)
    return has_name and bool(re.search(r"\d", reason)) and len(reason.split()) >= 10


def _reason_is_grounded(reason: str, p: dict) -> bool:
    found = re.findall(r"\d+(?:\.\d+)?", reason)
    allowed = _allowed_numbers(p)
    return all(n in allowed or n.split(".")[0] in allowed for n in found) and len(reason) < 260


def _finalise(p: dict, status: str, start: str, reason: str, agent_used: bool, decided: bool = False) -> dict:
    opts = {o["start"]: o for o in p.get("all_options", []) + p["options"]}
    if p.get("usual"):
        opts.setdefault(p["usual"]["start"], p["usual"])
    chosen = opts[start]
    return {
        "id": p["id"], "activity": p["activity"],
        "people": [m["name"] for m in p["people"]],
        "original_start": p["usual"]["start"] if p.get("usual") else None,
        "suggested_start": chosen["start"], "suggested_end": chosen["end"],
        "status": status, "reason": reason,
        "original_avg_pm2_5": p["usual"]["avg_pm2_5"] if p.get("usual") else None,
        "avg_pm2_5": chosen["avg_pm2_5"], "category": chosen["category"], "color": chosen["color"],
        "options": p["options"], "reason_source": "agent" if agent_used else "rules",
        # Nova Pro's choice was accepted, even when its wording was replaced by the template.
        "decision_source": "agent" if (agent_used or decided) else "rules",
        "limit": p["limits"]["limit"],
        **({"if_must": if_must(p, start)} if status == "indoor_swap" else {}),
        "mask_advised": status == "mask" or (status != "indoor_swap" and chosen["avg_pm2_5"] > MASK_ABOVE),
    }


def fallback_decisions(planned: dict) -> list[dict]:
    out = []
    for p in planned["plans"]:
        if "error" in p:
            out.append(p)
            continue
        d = p["default"]
        out.append(_finalise(p, d["status"], d["start"], template_reason(p, d["status"], d["start"]), False))
    return resolve_overlaps(planned, out)


HALF_CLAIM = re.compile(r"\s*[,;—–-]\s*(?:which is |that's |that is )?(?:\w+\s+){0,2}half\b[^.]*(?=\.|$)", re.I)


_ORDER = r"\b(after|before) (?:(?:his|her|their|your|the|a|an|\w+(?:'|’)s) )?(?:\w+ )?(?:school|tuition|class(?:es)?|office|work|college|coaching|appointment|physio|exam|meeting)\b"


def _order_claims(reason: str, spans, start: str, duration: int, indoor: bool = False) -> list[str]:
    """"after tuition" for a 1 PM slot when tuition is at 3: the phrases that aren't true."""
    s, wrong = to_minutes(start), []
    for m in re.finditer(_ORDER, reason, re.I):
        true = any(z <= s for _, z in spans) if m.group(1).lower() == "after" else any(a >= s + duration for a, _ in spans)
        if indoor or not true:
            wrong.append(m.group(0))
    return wrong


def _drop_false_after(reason: str, spans, start: str, duration: int, indoor: bool = False) -> str:
    """Cut ", after tuition" when it isn't true and the sentence still reads well without it."""
    for phrase in _order_claims(reason, spans, start, duration, indoor):
        reason = re.sub(rf",\s*{re.escape(phrase)}(?=[,.])", "", reason)
    return reason


def _drop_half_claim(reason: str) -> str:
    """Cut endings like ", nearly half the smog": the model gets them wrong, and the numbers already say it."""
    return HALF_CLAIM.sub("", reason)


# "Cleanest", "least bad", "best time" and the like all claim no allowed time is cleaner.
_SUPERLATIVE = re.compile(r"\b(cleanest|least[ -]bad|best|safest|lowest)\b", re.I)


def _false_cleanest(reason: str, p: dict, chosen: dict | None) -> bool:
    """True if the reason calls a time the cleanest when another allowed time is cleaner."""
    if not chosen or not _SUPERLATIVE.search(reason):
        return False
    return any(o["avg_pm2_5"] < chosen["avg_pm2_5"] - NEAR_TIE for o in p.get("all_options", []) + p["options"])


def resolve_overlaps(planned: dict, final: list[dict]) -> list[dict]:
    """Nobody can be in two places: if moving a plan made it overlap another one for the same person,
    give it the next cleanest safe time that is free."""
    by_id = {p["id"]: p for p in planned["plans"] if "error" not in p}

    def span(f):
        return to_minutes(f["suggested_start"]), to_minutes(f["suggested_end"])

    def hits(a, b, others):
        return next((o for o in others if a < span(o)[1] and span(o)[0] < b), None)

    out = list(final)
    placed: list[dict] = []
    # Plans that stayed put keep their time; moved plans fit around them.
    order = sorted((i for i, f in enumerate(final) if "error" not in f and f["status"] != "indoor_swap"),
                   key=lambda i: final[i]["status"] == "moved")
    for i in order:
        f, p = final[i], by_id[final[i]["id"]]
        others = [o for o in placed if set(o["people"]) & set(f["people"])]
        other = hits(*span(f), others)
        if other and f["status"] == "moved":
            free = [o for o in p.get("all_options", p["options"]) if o["verdict"] != "unsafe"
                    and not hits(to_minutes(o["start"]), to_minutes(o["end"]), others)]
            if free:
                best = cleanest(free)
                status = "kept" if p.get("usual") and best["start"] == p["usual"]["start"] else "moved"
                who = " and ".join("you" if n.lower() == "me" else n for n in f["people"])
                reason = (f"{p['activity']} at {best['start']} for {who}, so it doesn't clash with "
                          f"{other['activity'].lower()}: PM2.5 about {whole(best['avg_pm2_5'])} µg/m³."
                          + mask_tail(p, status, best["start"]))
                f = _finalise(p, status, best["start"], reason, False)
            else:
                f = {**f, "reason": f"{f['reason']} This overlaps with {other['activity'].lower()}, so only one of them fits."}
            out[i] = f
        elif other:  # both at the family's own usual times: say so, don't pick for them
            f = {**f, "reason": f"{f['reason']} This overlaps with {other['activity'].lower()}, so only one of them fits."}
            out[i] = f
        placed.append(f)
    return out


def _status_is_consistent(p: dict, status: str, start: str) -> bool:
    """The status must match the chosen time, and only commutes may use a mask."""
    usual_start = p["usual"]["start"] if p.get("usual") else None
    if status == "kept":
        return start == usual_start
    if status == "moved":
        return start != usual_start
    if status == "mask":
        # Only when the rules ask for a mask too, so the same day always gets the same status.
        return p["default"]["status"] == "mask" and start in {usual_start, p["default"]["start"]}
    if p["kind"] in NON_SWAPPABLE_KINDS and p["default"]["status"] == "mask":
        return False  # a commute in air above the mask level always gets the mask advice
    return p["default"]["status"] == "indoor_swap"  # only when the rules found no safe time


def log_rejected(plan_id: str, why: str, text: str = "") -> None:
    """One JSON line per rejected AI output, so CloudWatch can show why the rules took over."""
    print(json.dumps({"event": "ai_rejected", "plan": plan_id, "why": why, "text": (text or "")[:300]},
                     ensure_ascii=False))


INDOOR_WORDS = re.compile(r"\b(indoors?|inside|at home)\b", re.I)
MASK_WORDS = re.compile(r"\b(n95|mask)\b", re.I)


def _indoor_reason_problem(reason: str, p: dict) -> str | None:
    """An indoor reason must say indoors, and may only mention the usual time or the least-bad time."""
    if not INDOOR_WORDS.search(reason):
        return "indoor reason doesn't say indoors"
    allowed = set(_times_in(p.get("note") or ""))
    if p.get("usual"):
        allowed.add(to_minutes(p["usual"]["start"]))
    must = if_must(p, p["default"]["start"])
    if must:
        allowed.add(to_minutes(must["start"]))
    if not _times_in(reason) <= allowed:
        return "time not in the plan"
    if re.search(r"\bindoors?\W+(?:at|to|by|around|from)\s+\d", reason, re.I):
        return "gives a time for going indoors"
    usual = to_minutes(p["usual"]["start"]) if p.get("usual") else None
    for sentence in re.split(r"[.;!]\s+", reason):  # "15:00 is the least bad time" alone reads like the plan
        if _times_in(sentence) - {usual} and not re.search(r"\bif\b", sentence, re.I):
            return "gives an outdoor time without saying it's only if they must"
    if must is None and re.search(r"\bif (?:he|she|they|you) (?:really )?must\b", reason, re.I):
        return "suggests going out when no time is good enough"
    return None


_CLEANER_CLAIM = re.compile(r"\b(clean(?:er|est)|drops?|falls?|lower|less|better|improv\w*)\b|%", re.I)


def plan_with_agent(planned: dict, date: str, location_name: str) -> tuple[list[dict], bool]:
    """Returns (final plans, whether the agent was used)."""
    from strands import Agent

    view = _agent_view(planned)
    if not view:
        return fallback_decisions(planned), False

    prompt = (f"Location: {location_name}. Date: {date}.\n"
              f"Air-quality timeline (3-hour blocks): {json.dumps(planned['timeline'])}\n"
              f"Plans: {json.dumps(view, ensure_ascii=False)}\n"
              "Return one decision per plan id.")
    # Now and then the model rambles until its token limit and the answer is lost. A tight limit ends
    # that sooner, and a second try usually works; both together stay inside the deadline.
    limit = 400 + 180 * len(view)

    def decide(attempt: int):
        agent = Agent(model=bedrock.model(0.2, force_tool=True, max_tokens=limit), system_prompt=PLAN_SYSTEM_PROMPT,
                      callback_handler=None, retry_strategy=bedrock.retries())
        return agent(prompt, structured_output_model=DayDecisions)

    result = bedrock.within_deadline(lambda: bedrock.twice(decide))
    decisions = {d.id: d for d in result.structured_output.decisions}

    out = []
    for p in planned["plans"]:
        if "error" in p:
            out.append(p)
            continue
        d = decisions.get(p["id"])
        valid_starts = {o["start"] for o in p["options"]}
        if p.get("usual") and not p.get("usual_passed"):
            valid_starts.add(p["usual"]["start"])
        default = p["default"]
        # Busy times: what the agent read from the note, plus what the fixed rules read.
        rule_spans = [(to_minutes(a), to_minutes(z)) for a, z in p.get("busy", [])]
        spans = _agent_spans(p, d) + rule_spans
        if spans and not any(_open(o, p, spans) for o in p.get("all_options", p["options"])) \
                and any(_open(o, p, rule_spans) for o in p.get("all_options", p["options"])):
            log_rejected(p["id"], "read the note as busy all day")
            spans = rule_spans
        if spans and p.get("note"):
            # The code, not the agent, makes sure no activity lands in a busy period.
            free = [o for o in p.get("all_options", p["options"]) if _open(o, p, spans) and o["verdict"] != "unsafe"]
            if d and d.start in valid_starts and _clashes(d.start, p["duration_min"], spans):
                log_rejected(p["id"], f"{d.start} clashes with the note", d.reason)
                if free:
                    best = cleanest(free)
                    out.append(_finalise(p, "moved", best["start"], template_reason(p, "moved", best["start"], mention_note=True), False))
                else:
                    out.append(_finalise(p, "indoor_swap", default["start"],
                                         template_reason(p, "indoor_swap", default["start"]), False))
                continue
        if not d or d.start not in valid_starts or not _status_is_consistent(p, d.status, d.start):
            log_rejected(p["id"], "no decision" if not d else ("start not a candidate" if d.start not in valid_starts
                                                                else f"status {d.status} doesn't fit {d.start}"),
                         d.reason if d else "")
            out.append(_finalise(p, default["status"], default["start"],
                                 template_reason(p, default["status"], default["start"]), False))
            continue
        chosen = next((o for o in p["options"] if o["start"] == d.start), p.get("usual"))
        status = d.status
        # Safety net: never send someone outdoors into air the rules call unsafe.
        if status in ("kept", "moved") and chosen and chosen["verdict"] == "unsafe":
            log_rejected(p["id"], f"chose {d.start}, unsafe for this group", d.reason)
            status, start = default["status"], default["start"]
            out.append(_finalise(p, status, start, template_reason(p, status, start), False))
            continue
        # A commute only shifts for a real gain (see COMMUTE_MIN_GAIN). The rules decide that, so the same trip gets the same answer.
        if p["kind"] in NON_SWAPPABLE_KINDS and d.start != default["start"]:
            log_rejected(p["id"], f"moved a commute to {d.start} for a small gain", d.reason)
            out.append(_finalise(p, default["status"], default["start"], template_reason(p, default["status"], default["start"]), False))
            continue
        # The promise is the cleanest time that fits, so a clearly dirtier pick is replaced.
        fits = [o for o in p.get("all_options", p["options"]) if _open(o, p, spans) and o["verdict"] != "unsafe"]
        if status == "moved" and chosen and fits and chosen["avg_pm2_5"] > cleanest(fits)["avg_pm2_5"] + MUCH_CLEANER:
            best = cleanest(fits)
            log_rejected(p["id"], f"chose {d.start}, but {best['start']} is much cleaner", d.reason)
            status = "kept" if usual_start(p) == best["start"] else "moved"
            out.append(_finalise(p, status, best["start"], template_reason(p, status, best["start"]), False))
            continue
        if status == "indoor_swap" and default["status"] == "indoor_swap":
            chosen, d.start = default, default["start"]  # the cleanest time, whichever one the model named
        reason, from_agent = _drop_half_claim(_no_labels(clean_text(d.reason), p)), True
        reason = _drop_false_after(reason, spans, d.start, p["duration_min"], indoor=status == "indoor_swap")
        usual = p.get("usual")
        why = (_indoor_reason_problem(reason, p) if status == "indoor_swap"
               else "mask reason doesn't mention the N95" if status == "mask" and not MASK_WORDS.search(reason)
               else "calls a time cleanest when another is cleaner" if _false_cleanest(reason, p, chosen)
               else "says cleaner, but the new time isn't" if (status == "moved" and usual and chosen
                                                                and chosen["avg_pm2_5"] >= usual["avg_pm2_5"]
                                                                and _CLEANER_CLAIM.search(reason))
               else "number not in the forecast" if not _reason_is_grounded(reason, p)
               else "says after or before something that isn't" if _order_claims(reason, spans, d.start, p["duration_min"])
               else "awkward wording" if _AWKWARD.search(reason)
               else "too vague (no name, number or under 10 words)" if not _reason_is_good(reason, p)
               else "time not in the plan" if status != "indoor_swap" and not _times_match(reason, p, d.start, spans)
               else None)
        if not why and status in ("mask", "indoor_swap") and not _reason_is_grounded(reason, p):
            why = "number not in the forecast"
        if not why and status in ("mask", "indoor_swap") and not _reason_is_good(reason, p):
            why = "too vague (no name, number or under 10 words)"
        if not why and status in ("mask", "indoor_swap") and _AWKWARD.search(reason):
            why = "awkward wording"
        if why:
            log_rejected(p["id"], why, reason)
            reason, from_agent = template_reason(p, status, d.start), False
        elif chosen and "n95" not in reason.lower() and mask_tail(p, status, d.start):
            reason += mask_tail(p, status, d.start)
        out.append(_finalise(p, status, d.start, reason, from_agent, decided=True))
    return resolve_overlaps(planned, out), True


def answer_question(question: str, planned: dict, hourly: dict[int, float], final_plans: list[dict]) -> str:
    """Follow-up chat, e.g. 'Can Papa still go at 8?'. The agent looks up times with a tool."""
    from strands import Agent, tool

    plans_by_id = {p["id"]: p for p in planned["plans"] if "error" not in p}

    @tool
    def check_time(plan_id: str, start: str) -> dict:
        """Look up average PM2.5, CPCB category and safety verdict if a plan started at a given time.

        Args:
            plan_id: id of the plan, for example "a2"
            start: start time as HH:MM in 24-hour format, for example "08:00"
        """
        p = plans_by_id.get(plan_id)
        if not p:
            return {"error": f"Unknown plan id {plan_id}"}
        try:
            start_min = to_minutes(start)
        except Exception:
            return {"error": "Use HH:MM"}
        pm = avg_exposure(hourly, start_min, p["duration_min"])
        if pm is None:
            return {"error": "No forecast for that time"}
        return {"plan": p["activity"], "start": to_hhmm(start_min), "avg_pm2_5": pm,
                **category(pm), "verdict_for_most_sensitive_person": verdict(pm, p["limits"])}

    # A plan whose time has passed comes back with only an id and an error: leave it out, and answer about the rest.
    summary = [{"id": p["id"], "activity": plans_by_id[p["id"]]["activity"], "people": [m["name"] for m in plans_by_id[p["id"]]["people"]],
                "suggested_start": p.get("suggested_start"), "status": p.get("status")} for p in final_plans if p["id"] in plans_by_id]
    agent = Agent(model=bedrock.model(0.2), system_prompt=ASK_SYSTEM_PROMPT, tools=[check_time], callback_handler=None, retry_strategy=bedrock.retries())
    result = bedrock.within_deadline(lambda: agent(f"Today's plan: {json.dumps(summary, ensure_ascii=False)}\n"
                   f"Timeline: {json.dumps(planned['timeline'])}\nQuestion: {question}"))
    return clean_text(str(result)) or "Sorry, I couldn't work that out. The plan above is still valid."

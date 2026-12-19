"""Deterministic planner: scores every possible start time with fixed rules.

The AI agent later chooses among the options produced here and explains the
choice. It can never pick a time or a number that isn't in this output.
"""

import math
import re

from rules import COMMUTE_MASK_ABOVE, MASK_ABOVE, NON_SWAPPABLE_KINDS, PERSON_TYPES, category, strictest, verdict

DEFAULT_EARLIEST = "05:00"
DEFAULT_LATEST = "21:00"


# ---- Busy times written in a plan's note, read with fixed rules ----
# "School from 8 AM to 2 PM", "school 8 to 2", "tuition 5 to 7 PM", "office 9:30-6".
# The AI also reads notes, but safety must not depend on it: if Bedrock is busy,
# these rules still keep activities out of school or office hours.
_T = r"(\d{1,2})(?:[:.](\d{2}))?\s*([ap])?\.?\s*(?:m\b\.?)?"
_RANGE = re.compile(rf"(?<![\d:]){_T}\s*(?:to|till|until|upto|up to|-|–|—)\s*{_T}", re.I)
_UNTIL = re.compile(rf"\b(?:until|till|upto|up to)\s+{_T}", re.I)
DAY_START_MIN = 6 * 60  # "school until 2" means busy from the morning, not from midnight
TRAVEL_BUFFER_MIN = 30
COMMUTE_SHIFT_MIN = 60


def _clock(h: int, m: int, mer: str | None) -> int | None:
    if m > 59:
        return None
    if mer:
        if not 1 <= h <= 12:
            return None
        return (h % 12 + (12 if mer.lower() == "p" else 0)) * 60 + m
    return h * 60 + m if 0 <= h <= 24 else None


def note_busy(note: str | None, usual: int | None = None, duration: int = 0, kind: str = "") -> list[tuple[int, int]]:
    """Busy periods (minutes after midnight) written in a note, like 'school 8 to 2'.

    usual, duration and kind describe the plan the note belongs to.
    """
    spans = []
    for h1, m1, mer1, h2, m2, mer2 in _RANGE.findall(note or ""):
        h1, h2, m1, m2 = int(h1), int(h2), int(m1 or 0), int(m2 or 0)
        if not mer1 and not mer2 and h1 <= 12 and h2 <= 12:
            # No AM/PM: 6-11 starts are mornings ("6:30 to 8", "school 8 to 2"),
            # 1-5 starts are afternoons ("tuition 5 to 7").
            start = _clock(h1, m1, "a" if 6 <= h1 <= 11 else ("p" if 1 <= h1 <= 5 else None))
            end = _clock(h2, m2, None) if h2 > 12 else None
            if end is None:
                end = _clock(h2, m2, "a")
                while end is not None and start is not None and end <= start:
                    end += 12 * 60
        else:
            start = _clock(h1, m1, mer1 or mer2) if h1 <= 12 else _clock(h1, m1, None)
            end = _clock(h2, m2, mer2 or mer1) if h2 <= 12 else _clock(h2, m2, None)
            if start is not None and end is not None and end <= start and not mer1:
                start = _clock(h1, m1, "a" if (mer2 or "").lower() == "p" else "p")
            elif start is not None and end is not None and end <= start and not mer2 and h2 <= 12:
                end += 12 * 60  # "school 8 AM to 2", "7:30am-1:30": the end is in the afternoon
        if start is None or end is None or not 0 <= start < end <= 24 * 60:
            continue
        if usual is not None:
            # A note like "practice 6:30 to 8" describes the activity itself, not a clash:
            # it starts at about the usual time (in either half of the day if no AM/PM was written).
            starts = {start} if (mer1 or mer2) else {start, (start + 720) % 1440}
            if any(abs(x - usual) <= 30 for x in starts):
                continue
        spans.append((start, end))
    # "until 2 PM", "till 1:30": busy from the start of the day until then.
    school_like = bool(re.search(r"\b(school|college|class(?:es)?|office|work|tuition|coaching)\b", note or "", re.I))
    for h, m, mer in _UNTIL.findall(_RANGE.sub(" ", note or "")):
        h, m = int(h), int(m or 0)
        if not mer and not school_like:
            continue  # "busy till 2" alone could be 2 AM or 2 PM
        end = _clock(h, m, mer) if mer else _clock(h, m, "p" if 1 <= h <= 6 else ("a" if 7 <= h <= 11 else None))
        if end is None or not DAY_START_MIN < end <= 24 * 60:
            continue
        begin = DAY_START_MIN
        if usual is not None and usual < end:
            done = usual + duration
            if not school_like and abs(end - done) <= 15:
                continue  # "practice until 8" is the activity's own end, not a clash
            if usual < 12 * 60 or kind in NON_SWAPPABLE_KINDS:
                # No start is written, and the plan usually happens first: cricket before school,
                # or the ride to the office. So the busy time begins after it.
                begin = done
        if begin < end:
            spans.append((begin, end))
    return spans


def clashes(start: int, duration: int, spans: list[tuple[int, int]]) -> bool:
    """True if the activity overlaps a busy period or starts less than 30 minutes after it."""
    end = start + duration
    return any(start < z + TRAVEL_BUFFER_MIN and a < end for a, z in spans)


def whole(x: float) -> int:
    """Round halves up, like the app does, so 42.5 is 43 in the text and on the chart."""
    return int(x + 0.5)


def to_minutes(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def to_hhmm(minutes: int) -> str:
    minutes = max(0, min(minutes, 24 * 60))
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def avg_exposure(hourly: dict[int, float], start_min: int, duration_min: int) -> float | None:
    """Time-weighted average PM2.5 over the activity."""
    end_min = start_min + duration_min
    total, weight, t = 0.0, 0, start_min
    while t < end_min:
        hour = t // 60
        if hour not in hourly:
            return None
        step = min(end_min, (hour + 1) * 60) - t
        total += hourly[hour] * step
        weight += step
        t += step
    return round(total / weight, 1) if weight else None


def timeline(hourly: dict[int, float]) -> list[dict]:
    """3-hour blocks for the day, matching the model's real time steps."""
    blocks = []
    for start in range(0, 24, 3):
        values = [hourly[h] for h in range(start, start + 3) if h in hourly]
        if not values:
            continue
        pm = round(sum(values) / len(values), 1)
        blocks.append({"start": to_hhmm(start * 60), "end": to_hhmm((start + 3) * 60), "pm2_5": pm, **category(pm)})
    return blocks


def _spaced_best(candidates: list[dict], n: int = 3, gap_min: int = 120) -> list[dict]:
    """Best n options, at least gap_min apart so the choices really differ."""
    chosen = []
    for c in sorted(candidates, key=lambda c: (c["avg_pm2_5"], c["_start"])):
        if all(abs(c["_start"] - o["_start"]) >= gap_min for o in chosen):
            chosen.append(c)
        if len(chosen) == n:
            break
    return chosen


def plan_one(plan: dict, people_by_id: dict, hourly: dict[int, float], not_before: int = 0) -> dict:
    members = [people_by_id[p] for p in plan.get("people", []) if p in people_by_id]
    limits = strictest([m["type"] for m in members])
    duration = int(plan.get("duration_min", 60))
    usual = to_minutes(plan["usual_start"])
    window = plan.get("window") or {}
    earliest = to_minutes(window.get("earliest", DEFAULT_EARLIEST))
    latest_end = to_minutes(window.get("latest", DEFAULT_LATEST))

    def option(start: int) -> dict | None:
        pm = avg_exposure(hourly, start, duration)
        if pm is None:
            return None
        return {"_start": start, "start": to_hhmm(start), "end": to_hhmm(start + duration),
                "avg_pm2_5": pm, **category(pm), "verdict": verdict(pm, limits)}

    # When planning for today, times that have already passed are not options.
    window_start = max(earliest, not_before)
    busy = note_busy(plan.get("note"), usual, duration, plan.get("kind", "other"))
    usual_passed = usual < not_before or clashes(usual, duration, busy)

    # Candidates: every whole hour in the window, plus the usual time,
    # minus anything that clashes with busy times in the note.
    starts = set(range(math.ceil(window_start / 60) * 60, latest_end - duration + 1, 60))
    if window_start <= usual <= latest_end - duration:
        starts.add(usual)
    first_left = math.ceil(window_start / 15) * 15  # the first start time still left today
    if not_before and first_left <= latest_end - duration:
        starts.add(first_left)
    every = [o for o in (option(s) for s in sorted(starts)) if o]
    candidates = [o for o in every if not clashes(o["_start"], duration, busy)]
    if plan.get("kind") in NON_SWAPPABLE_KINDS:
        # A commute is tied to work or school hours: shift it a little, never to the afternoon.
        candidates = [o for o in candidates if abs(o["_start"] - usual) <= COMMUTE_SHIFT_MIN]
    usual_opt = option(usual)

    if not candidates:
        if not_before and (latest_end - duration < not_before or not every):
            return {"id": plan["id"], "error": "This plan's time window has already passed today. Try planning for tomorrow."}
        if every:
            return {"id": plan["id"], "error": f"Every time in this plan's window clashes with the note \"{plan.get('note', '')}\". Widen the window or change the note."}
        return {"id": plan["id"], "error": "No forecast data inside this plan's time window."}
    # Did the note change the answer? Then the reason should say so.
    cleanest_any = min(every, key=lambda o: o["avg_pm2_5"])
    note_shaped = bool(busy) and clashes(cleanest_any["_start"], duration, busy)

    options = _spaced_best(candidates)
    best = options[0]

    # Decide the default status with fixed rules.
    if usual_opt and not usual_passed and usual_opt["verdict"] != "unsafe" and (
            usual_opt["verdict"] == "good" or usual_opt["avg_pm2_5"] <= best["avg_pm2_5"] * 1.15):
        status, choice = "kept", usual_opt
    elif best["verdict"] == "unsafe":
        status = "mask" if plan.get("kind") in NON_SWAPPABLE_KINDS else "indoor_swap"
        # A commute with no safe time still goes at the cleanest time it can shift to,
        # unless the usual time is about as clean.
        keep_usual = (usual_opt and not usual_passed and usual_opt["avg_pm2_5"] <= best["avg_pm2_5"] * 1.15)
        choice = usual_opt if status == "mask" and keep_usual else best
    else:
        status, choice = "moved", best
    if plan.get("kind") in NON_SWAPPABLE_KINDS and choice["avg_pm2_5"] > MASK_ABOVE:
        status = "mask"  # a trip in "Poor" air or worse: go, but with an N95

    drop_pct = None
    if usual_opt and usual_opt["avg_pm2_5"] > 0 and choice["avg_pm2_5"] < usual_opt["avg_pm2_5"]:
        drop_pct = round(100 * (usual_opt["avg_pm2_5"] - choice["avg_pm2_5"]) / usual_opt["avg_pm2_5"])

    clean = lambda o: {k: v for k, v in o.items() if not k.startswith("_")} if o else None
    return {
        "id": plan["id"],
        "activity": plan.get("activity", "Activity"),
        "kind": plan.get("kind", "other"),
        "note": plan.get("note", ""),
        "people": [{"name": m["name"], "type": m["type"], "label": PERSON_TYPES.get(m["type"], {}).get("label", m["type"])} for m in members],
        "limits": limits,
        "duration_min": duration,
        "window": {"earliest": to_hhmm(earliest), "latest": to_hhmm(latest_end)},
        "usual": clean(usual_opt),
        "options": [clean(o) for o in options],
        "all_options": [clean(o) for o in candidates],
        "usual_passed": usual_passed,
        "usual_time_gone": usual < not_before,
        "busy": [[to_hhmm(a), to_hhmm(z)] for a, z in busy],
        "note_shaped": note_shaped,
        "default": {"status": status, "start": choice["start"], "end": choice["end"],
                    "avg_pm2_5": choice["avg_pm2_5"], "drop_pct": drop_pct},
        "usual_clashes": bool(usual_opt) and clashes(usual, duration, busy),
    }


def plan_day(people: list[dict], plans: list[dict], hourly: dict[int, float], not_before: int = 0) -> dict:
    """not_before: minutes after midnight; earlier start times are skipped (used for today)."""
    people_by_id = {p["id"]: p for p in people}
    return {
        "timeline": timeline(hourly),
        "plans": [plan_one(p, people_by_id, hourly, not_before) for p in plans],
    }


def template_reason(p: dict, status: str, start: str, mention_note: bool | None = None) -> str:
    """Plain reason used when the AI agent is unavailable (or wrote something we couldn't verify)."""
    if mention_note is None:
        mention_note = bool(p.get("note_shaped")) and status == "moved" and start == p["default"]["start"]
    tail = f" This fits around: {p['note'][:80]}." if mention_note and p.get("note") else ""
    return _template_reason(p, status, start) + tail + mask_tail(p, status, start)


def chosen_pm(p: dict, start: str) -> float | None:
    opts = {o["start"]: o for o in p.get("all_options", []) + p.get("options", [])}
    if p.get("usual"):
        opts.setdefault(p["usual"]["start"], p["usual"])
    return opts[start]["avg_pm2_5"] if start in opts else None


def mask_tail(p: dict, status: str, start: str) -> str:
    """Everyone outdoors in air above 90 is told to wear an N95, even within their own limit."""
    pm = chosen_pm(p, start)
    if status in ("kept", "moved") and pm is not None and pm > MASK_ABOVE:
        return f" PM2.5 is above {MASK_ABOVE}, so wear an N95."
    if status in ("kept", "moved") and pm is not None and pm > COMMUTE_MASK_ABOVE and p.get("kind") in NON_SWAPPABLE_KINDS:
        return " The air is Moderate on the way, so an N95 is a good idea."
    return ""


def _whose(names: list[str]) -> str:
    """Possessive for a reason: "Papa's", "Papa and Aarav's", or "your" when the writer said "I"."""
    if not names:
        return "this"
    if [n.lower() for n in names] == ["me"]:
        return "your"
    return " and ".join("you" if n.lower() == "me" else n for n in names) + "'s"


def _template_reason(p: dict, status: str, start: str) -> str:
    who = _whose([m["name"] for m in p["people"]])
    usual = p.get("usual")
    opts = {o["start"]: o for o in p.get("all_options", []) + p["options"]}
    chosen = opts.get(start) or (usual if usual and usual["start"] == start else p["options"][0])
    if status == "kept":
        best = min(p["options"], key=lambda o: o["avg_pm2_5"]) if p.get("options") else chosen
        if best["start"] == start or whole(best["avg_pm2_5"]) >= whole(chosen["avg_pm2_5"]):
            return (f"Keep {who} {p['activity'].lower()} at {start}: PM2.5 about {whole(chosen['avg_pm2_5'])} µg/m³, "
                    f"the cleanest time in its window.")
        return (f"Keep {who} {p['activity'].lower()} at {start}: PM2.5 about {whole(chosen['avg_pm2_5'])} µg/m³, "
                f"close to the cleanest ({whole(best['avg_pm2_5'])} at {best['start']}) and within the safe level.")
    if status == "moved" and p.get("usual_time_gone"):
        return (f"{who[0].upper() + who[1:]} usual time for {p['activity'].lower()} ({usual['start'] if usual else 'earlier'}) has already passed. "
                f"Go at {start}: PM2.5 about {whole(chosen['avg_pm2_5'])} µg/m³, the cleanest time left in its window.")
    if status == "moved" and usual and p.get("usual_clashes"):
        return (f"{who[0].upper() + who[1:]} usual time ({usual['start']}) clashes with the note, so go at {start}: "
                f"PM2.5 about {whole(chosen['avg_pm2_5'])} µg/m³, the cleanest time that fits.")
    if status == "moved" and usual and chosen["avg_pm2_5"] >= usual["avg_pm2_5"]:
        return (f"Go at {start} for {who} {p['activity'].lower()}: PM2.5 about {whole(chosen['avg_pm2_5'])} µg/m³, "
                f"the cleanest time that fits.")
    if status == "moved" and usual:
        drop = round(100 * (usual["avg_pm2_5"] - chosen["avg_pm2_5"]) / usual["avg_pm2_5"])
        return (f"Move {who} {p['activity'].lower()} from {usual['start']} to {start}: "
                f"PM2.5 drops from about {whole(usual['avg_pm2_5'])} to {whole(chosen['avg_pm2_5'])} µg/m³ ({drop}% cleaner).")
    if status == "mask" and usual and start != usual["start"]:
        return (f"No time for {who} {p['activity'].lower()} is within the safe level, so go at {start} instead of "
                f"{usual['start']}: PM2.5 about {whole(chosen['avg_pm2_5'])} µg/m³ instead of {whole(usual['avg_pm2_5'])}. "
                f"Wear an N95 mask.")
    if status == "mask":
        pm = whole(chosen["avg_pm2_5"])
        if verdict(chosen["avg_pm2_5"], p["limits"]) == "unsafe":
            return f"The air around {start} is above the safe level (about {pm} µg/m³) and this trip can't move much. Wear an N95 mask for {p['activity'].lower()}."
        return f"PM2.5 is about {pm} µg/m³ at {start} and this trip can't move much. Wear an N95 mask for {p['activity'].lower()}."
    return f"No safe outdoor time in this plan's window (best is about {whole(chosen['avg_pm2_5'])} µg/m³). Do {p['activity'].lower()} indoors instead."

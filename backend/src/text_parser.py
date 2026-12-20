"""Plain words -> the /plan request form.

"Papa walks at 7. Aarav has cricket at 6:30 till 8, school 8 to 2. I ride to office at 9."
Nova Lite turns this into people and plans. The code then checks every field, fills safe
defaults and gives ids, so the planner always gets a valid request. The family reviews the
filled form before planning, so nothing is decided from the text alone.
"""

import os
import re
from typing import Literal

from pydantic import BaseModel, Field

from planner import to_hhmm, to_minutes

MAX_TEXT = 1000
MAX_ITEMS = 10
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
DEFAULT_EARLIEST = "06:00"
DEFAULT_LATEST = "20:00"
LAST_MIN = 23 * 60 + 59  # a form time field can't hold 24:00

PARSE_SYSTEM_PROMPT = """You turn a family's description of their day into structured data for Saaf Saans,
an app that moves outdoor activities to cleaner-air times. Indian families write or speak in English,
Hinglish or Hindi (sometimes in Devanagari script, from voice input). Whatever the input language, write
names in Latin letters (पापा -> Papa, आरव -> Aarav), activities in short English ("Morning walk"), and
notes in English.

People: one entry per person who has an outdoor activity. Use the name or relation the text uses
(Papa, Mummy, Dadi, Aarav). If the writer says "I" or "me", use the name "Me".
type is one of:
- "pregnant" if the text says she is pregnant
- "asthma_heart" if the text mentions asthma, breathing trouble, COPD, a heart condition or BP
- "child" for children (son, daughter, school-age, "my kid", an age under 18)
- "elder" for grandparents and parents of the writer (Papa, Mummy, Dadi, Nani, Dada, Nana, an age 60+),
  unless they have asthma or a heart condition
- "healthy_adult" otherwise. Papa, Mummy, Dadi and the like are never "healthy_adult"

Plans: one entry per OUTDOOR activity (walk, run, cricket, football, cycling, commute, yoga in the park,
playing outside). Skip indoor things (school, office work, tuition) as plans, but put them in the
note of the plan of the person they affect, for example note "School from 8 AM to 2 PM".
A trip to or from school or office is a commute plan of its own ("walks home at 2" starts at 14:00).
If the text describes no outdoor activity, return empty lists.
- usual_start: 24-hour HH:MM. "7" or "7 baje" in the morning means 07:00; "evening 5" means 17:00;
  football or play at "4" or "4 baje" means 16:00 unless the text says morning.
- duration_min: from the text ("6:30 till 8" is 90). If not given: walk 45, run 40, sport 90,
  commute 40, other 60.
- kind: "sport", "exercise", "commute" or "other".
- people: names exactly as in your people list.
- earliest / latest: only if the text says when it must happen (for example "before office" or
  "after school"); 24-hour HH:MM; latest is when it must END. Otherwise leave empty.
Never invent people or activities that the text does not mention."""


class ParsedPerson(BaseModel):
    name: str
    type: Literal["healthy_adult", "child", "elder", "asthma_heart", "pregnant"]


class ParsedPlan(BaseModel):
    activity: str
    kind: Literal["sport", "exercise", "commute", "other"] = "other"
    usual_start: str = Field(description="HH:MM, 24-hour")
    duration_min: int = 60
    people: list[str]
    earliest: str | None = Field(default=None, description="HH:MM or empty")
    latest: str | None = Field(default=None, description="HH:MM or empty; when it must end")
    note: str | None = None


class ParsedDay(BaseModel):
    people: list[ParsedPerson]
    plans: list[ParsedPlan]


def _model():
    from strands.models import BedrockModel
    model_id = os.environ.get("MODEL_ID", "amazon.nova-lite-v1:0")
    region = os.environ.get("BEDROCK_REGION") or os.environ.get("AWS_REGION", "us-east-1")
    return BedrockModel(model_id=model_id, region_name=region, temperature=0.0, max_tokens=1500)


def _clean_time(value) -> str | None:
    if not isinstance(value, str):
        return None
    value = value.strip()
    if re.fullmatch(r"\d:\d\d", value):
        value = "0" + value
    return value if TIME_RE.match(value) else None


def _ampm(hhmm: str) -> str:
    h, m = divmod(to_minutes(hhmm), 60)
    return f"{h % 12 or 12}{f':{m:02d}' if m else ''} {'AM' if h < 12 else 'PM'}"


def _title(activity: str) -> str:
    """'walk' -> 'Walk', keeping the rest as written ('Cricket practice', 'Walk in the park')."""
    text = " ".join(activity.split())[:60]
    return (text[:1].upper() + text[1:]) if text else "Activity"


_MORNING = re.compile(r"\b(morning|subah|savere|early|dawn)\b|सुबह|सवेरे", re.I)
_NIGHT = re.compile(r"\b(midnight|night|raat)\b|\b12\s*a\.?m|रात", re.I)
_INDOOR_PLAN = re.compile(r"^(?:at |in |goes? to )?(?:the )?(school|college|office|work|office work|tuition|class(?:es)?|coaching|homework)(?: time| hours)?$", re.I)
_ELDERS = {"papa", "mummy", "mumma", "dadi", "nani", "dada", "nana", "dadaji", "nanaji", "grandma", "grandpa", "grandmother", "grandfather"}
_PREGNANT = re.compile(r"\bpregnan\w*|गर्भवती|\bgarbhvati\b", re.I)


def _person_id(name: str, ids: dict[str, str], people: list[dict]) -> str | None:
    """The id for a name in a plan. "our baby" is "Baby"; someone the model forgot to list is added."""
    words = re.findall(r"[^\W\d_]+", name.lower())
    key = " ".join(words)
    if name.lower().strip() in ids:
        return ids[name.lower().strip()]
    for known, pid in ids.items():
        if known in words or (key and key in known.split()):
            return pid
    plain = " ".join(w for w in words if w not in {"my", "our", "the", "a", "his", "her"})
    kind = "child" if set(plain.split()) & _CHILDREN else "elder" if plain in _ELDERS else None
    if not kind or len(people) >= MAX_ITEMS:  # a name nobody described: the family is told it was skipped
        return None
    pid = f"p{max((int(p['id'][1:]) for p in people), default=0) + 1}"
    people.append({"id": pid, "name": plain[:1].upper() + plain[1:30], "type": kind})
    ids[plain] = pid
    return pid


_CHILDREN = {"baby", "son", "daughter", "kid", "kids", "child", "children", "beta", "beti", "boy", "girl", "toddler", "bachcha", "bachche"}


def _split(text: str) -> list[str]:
    return re.split(r"[,;।\n]|\.(?!\d)|\b(?:and|aur|then|but)\b|और", text)


def _settle_time(start: str, activity: str, text: str) -> str | None:
    """"4 baje football" read as 04:00 means 4 PM unless the family said morning. A start at
    midnight that nobody wrote means the model found no time at all (None)."""
    s = to_minutes(start)
    if not text or s >= 5 * 60:
        return start
    if s < 60:
        return start if _NIGHT.search(text) else None
    h = s // 60
    said = [c for c in _split(text) if re.search(rf"(?<![\d:]){h}(?![\d])", c)]
    if any(_MORNING.search(c) or _NIGHT.search(c) or re.search(rf"(?<!\d){h}(?:[:.]\d\d)?\s*a\.?m", c, re.I) for c in said):
        return start
    return to_hhmm(s + 12 * 60)


def to_request(day: ParsedDay, text: str = "") -> tuple[list[dict], list[dict], list[str]]:
    """Validate the model's output and build people and plans for /plan. Returns warnings too.

    text: what the family wrote, used to catch times and health tags the model got wrong."""
    warnings: list[str] = []
    people, ids = [], {}
    for person in day.people[:MAX_ITEMS]:
        name = " ".join(person.name.split())[:40]
        if not name or name.lower() in ids:
            continue
        pid = f"p{len(people) + 1}"
        ids[name.lower()] = pid
        kind = person.type
        if kind == "healthy_adult":  # the stricter limit when in doubt; the family can change it in the form
            said = [c for c in _split(text) if _PREGNANT.search(c)]
            if any(re.search(rf"\b{re.escape(name.lower())}\b", c.lower()) or (name.lower() == "me" and re.search(r"\b(i|i'm|main)\b", c, re.I)) for c in said):
                kind = "pregnant"
            elif name.lower() in _ELDERS:
                kind = "elder"
        people.append({"id": pid, "name": name, "type": kind})

    plans = []
    indoor: dict[str, str] = {}  # person id -> "School from 8 AM to 2 PM": not a plan, but hours to keep free
    for plan in day.plans[:MAX_ITEMS]:
        start = _clean_time(plan.usual_start)
        if plan.kind != "commute" and _INDOOR_PLAN.match(plan.activity.strip()):
            for n in plan.people:
                if n.lower().strip() in ids and plan.note and re.search(r"\d", plan.note):
                    indoor[ids[n.lower().strip()]] = " ".join(plan.note.split())[:120]
            continue
        was, start = start, _settle_time(start, plan.activity, text) if start else start
        if start and start != was:
            warnings.append(f"Took {_title(plan.activity)} as {_ampm(start)}. Change it below if you meant the morning.")
        if not start:
            warnings.append(f"Skipped \"{plan.activity}\": no clear start time.")
            continue
        members = [pid for pid in (_person_id(n, ids, people) for n in plan.people) if pid]
        if not members:
            warnings.append(f"Skipped \"{plan.activity}\": couldn't tell who is going.")
            continue
        duration = plan.duration_min if isinstance(plan.duration_min, int) and 5 <= plan.duration_min <= 720 else 60
        s = to_minutes(start)
        if start != was:  # the window came from the same misread time
            plan.earliest = plan.latest = None
        earliest = _clean_time(plan.earliest) or DEFAULT_EARLIEST
        latest = _clean_time(plan.latest) or DEFAULT_LATEST
        # The window must contain the usual time and fit the activity.
        if plan.kind == "commute" and not _clean_time(plan.earliest) and not _clean_time(plan.latest):
            # A commute only shifts a little around its usual time.
            earliest, latest = to_hhmm(max(0, s - 60)), to_hhmm(min(LAST_MIN, s + duration + 60))
        e_min = min(to_minutes(earliest), s)
        l_min = max(to_minutes(latest), s + duration)
        if l_min > LAST_MIN:  # "ride home at 11 pm": the window must still end by 23:59
            l_min = LAST_MIN
            duration = max(5, min(duration, l_min - s))
            if s + duration > l_min:
                s = l_min - duration
                start = to_hhmm(s)
                e_min = min(e_min, s)
        item = {
            "id": f"a{len(plans) + 1}",
            "activity": _title(plan.activity),
            "kind": plan.kind,
            "usual_start": start,
            "duration_min": duration,
            "people": sorted(set(members)),
            "window": {"earliest": to_hhmm(e_min), "latest": to_hhmm(l_min)},
        }
        if plan.note and plan.note.strip():
            item["note"] = " ".join(plan.note.split())[:120]
        plans.append(item)

    for item in plans:
        if not item.get("note"):
            hours = next((indoor[pid] for pid in item["people"] if pid in indoor), None)
            if hours:
                item["note"] = hours

    # Keep only people who are in at least one plan.
    used = {pid for p in plans for pid in p["people"]}
    people = [p for p in people if p["id"] in used]
    if not plans:
        warnings.append("No outdoor plans found. Try: \"Papa walks at 7 AM, Aarav has cricket at 6:30\".")
    return people, plans, warnings


def parse_text(text: str) -> dict:
    from strands import Agent

    agent = Agent(model=_model(), system_prompt=PARSE_SYSTEM_PROMPT, callback_handler=None)
    result = agent(f"Family's description:\n{text}", structured_output_model=ParsedDay)
    people, plans, warnings = to_request(result.structured_output, text)
    return {"people": people, "plans": plans, "warnings": warnings}

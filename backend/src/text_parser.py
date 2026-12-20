"""Plain words -> the /plan request form.

"Papa walks at 7. Aarav has cricket at 6:30 till 8, school 8 to 2. I ride to office at 9."
Nova Pro turns this into people and plans. The code then checks every field, fills safe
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
names in Latin letters (पापा -> Papa, आरव -> Aarav), activities as short English nouns ("Morning walk",
"Cricket practice", "Temple visit") that keep the family's own vehicle and destination (a bike to office
stays a bike to office; never swap the vehicle, and never turn "to office" into "home"), and
notes in English.

People: one entry per person who has an outdoor activity. Use the name or relation the text uses
(Papa, Mummy, Dadi, Aarav). If the writer says "I", "me" or "main", use the name "Me". For "beta" or "my son" with no name, use "Son";
for "beti" or "my daughter", "Daughter". Never use a name from these instructions that the text doesn't have.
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
A trip to or from school or office is a commute plan of its own ("walks home at 2" starts at 14:00),
but only when the text mentions the trip: "school from 8 to 2" is a note, not a trip.
If the text describes no outdoor activity, return empty lists.
- usual_start: 24-hour HH:MM. "7" or "7 baje" in the morning means 07:00; "evening 5" means 17:00;
  football or play at "4" or "4 baje" means 16:00 unless the text says morning. A time that ends
  before school, college or office in the same sentence is morning: "cricket 6:30 till 8, then school
  from 8" starts at 06:30.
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
    """'walk' -> 'Walk', keeping the rest as written ('Cricket practice', 'Walk in the park').
    Verbs become nouns, because the plan says "Move Papa's ...": 'Walks home' -> 'Walk home'."""
    text = " ".join(activity.split())[:60]
    for pattern, noun in _NOUNS:
        text = re.sub(pattern, noun, text, flags=re.I)
    return (text[:1].upper() + text[1:]) if text else "Activity"


_NOUNS = [(r"^(bike|scooter|scooty|cycle|bicycle|motorbike) (to|home|back|from)\b", r"\1 ride \2"), (r"^(?:ride|rides|riding) (?:my |his |her |the )?(scooter|bike|cycle|bicycle)\b", r"\1 ride"), (r"^walk(?:s|ing)? (?:the |my )?dog$", "dog walk"),
          (r"^walks\b", "walk"), (r"^cycles\b", "cycling"), (r"^rides\b", "ride"), (r"^runs\b", "run"), (r"^(?:plays?|playing) (?=\w)", ""),
          (r"^go(?:es|ing)? to (?:the )?", "trip to "), (r"^visit to (?:the )?(\w+)$", r"\1 visit"), (r"^does ", ""), (r"^drives\b", "drive"), (r"^sits\b", "sitting"), (r"^jogs\b", "jog"), (r"^pick(?:s|ing)? up (?:the |my )?(?:kids?|children|son|daughter)\b.*school.*$", "school pick-up"),
          (r"^drop(?:s|ping)?(?: off)? (?:the |my )?(?:kids?|children|son|daughter)\b.*school.*$", "school drop-off")]

_MORNING = re.compile(r"\b(morning|subah|savere|early|dawn)\b|सुबह|सवेरे", re.I)
_NIGHT = re.compile(r"\b(midnight|night|raat)\b|\b12\s*a\.?m|रात", re.I)
_INDOOR_PLAN = re.compile(r"^(?:at |in |goes? to )?(?:the )?(school|college|office|work|office work|tuition|class(?:es)?|coaching|homework)(?: time| hours)?$", re.I)
_ELDERS = {"papa", "mummy", "mumma", "dadi", "nani", "dada", "nana", "dadaji", "nanaji", "grandma", "grandpa", "grandmother", "grandfather",
           "dad", "daddy", "father", "mom", "mum", "mother", "maa", "pitaji", "granny"}
_PREGNANT = re.compile(r"\bpregnan\w*|गर्भवती|\bgarbhvati\b", re.I)


# Names in the instructions above that the model sometimes borrows, with every way a family may write them.
_BORROWED = {"papa": r"papa\w*|dad(?:dy)?|father|pitaji|abbu|baba|पापा|पिता", "mummy": r"mumm\w*|mom(?:my)?|mum|mother|maa|ammi|मम्मी|माँ|मां",
             "dadi": r"dadi|grandm\w*|granny|दादी", "aarav": r"aa?rav|आरव", "nani": r"nani|grandm\w*|granny|नानी"}
_I = re.compile(r"\b(i|i'm|i'll|me|myself|main|mai|mujhe)\b|मैं|मुझे", re.I)
_KID = [("Son", r"\b(?:beta|bete|son)\b|बेटा|बेटे"), ("Daughter", r"\b(?:beti|daughter)\b|बेटी"), ("Baby", r"\bbaby\b"), ("Kid", r"\b(?:kids?|child|children|bachch\w+)\b|बच्च")]


def _real_names(day: ParsedDay, text: str) -> None:
    """"main 6 baje daudunga aur beta football khelega" once came back as Papa and Aarav, the names in
    the instructions. Put back who the family wrote about."""
    taken = {p.name.lower().strip() for p in day.people}
    for person in day.people:
        old = person.name.lower().strip()
        if old not in _BORROWED or re.search(rf"(?<!\w)(?:{_BORROWED[old]})(?!\w)", text, re.I):
            continue
        kid = next((name for name, words in _KID if re.search(words, text, re.I) and name.lower() not in taken), None)
        me = "Me" if _I.search(text) and "me" not in taken else None
        new = (kid or me) if person.type == "child" else (me or kid)
        if not new:
            continue
        person.name = new
        taken.add(new.lower())
        if new == "Me" and person.type in ("elder", "child"):
            person.type = "healthy_adult"
        for plan in day.plans:
            plan.people = [new if n.lower().strip() == old else n for n in plan.people]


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


_EVENING = re.compile(r"\b(evening|shaam|sham|night|raat|dinner|sunset|after (?:work|office|school|tuition|lunch))\b|शाम|रात", re.I)


def _guessed_evening(start: str, text: str) -> bool:
    """A bare "cricket at 6:30" read as 6:30 PM: a fair guess, but the family should know it was one."""
    h, m = divmod(to_minutes(start) - 12 * 60, 60)
    if not 5 <= h <= 8 or _EVENING.search(text):
        return False
    clock = rf"(?<![\d:.]){h}(?:[:.]{m:02d})" if m else rf"(?<![\d:.]){h}(?![\d:.]\d)"
    return bool(re.search(clock, text)) and not re.search(rf"{clock}[^,;।]{{0,25}}?p\.?\s?m\b", text, re.I)


_BUSY_START = re.compile(r"\b(?:school|college|office|class(?:es)?|work|duty)\b[^.;।]{0,12}?\b(?:from|at|starts? at|begins? at)\s*(\d{1,2})(?:[:.](\d\d))?(?!\s*(?:p\.?m|pm))", re.I)


def _before_school(start: str, duration: int | None, text: str) -> str | None:
    """"Cricket from 6:30 till 8, then school from 8" came back as 18:30. If an evening start (5 to 9 PM)
    fits in the morning right before school or office starting in that same sentence, return the morning time."""
    if not text or not start:
        return None
    s = to_minutes(start)
    if not 17 * 60 <= s < 21 * 60:
        return None
    am = s - 12 * 60
    h, m = divmod(am, 60)
    clock = rf"(?<![\d:.]){h}(?:[:.]{m:02d})" if m else rf"(?<![\d:.]){h}(?![\d:.]\d)"
    for sentence in re.split(r"(?<=[.!?।])\s+|\n", text):
        said = re.search(clock, sentence)
        if not said or re.search(rf"{clock}\s*p\.?\s?m\b", sentence, re.I) or _EVENING.search(sentence):
            continue
        for busy in _BUSY_START.finditer(sentence):
            t = int(busy.group(1)) * 60 + int(busy.group(2) or 0)
            # Said before the busy time, and ends right as it starts ("6:30 till 8, then school from 8").
            if said.start() < busy.start() and 6 * 60 <= t <= 11 * 60 and am < t and t - 30 <= am + (duration or 0) <= t + 30:
                return to_hhmm(am)
    return None


def _then_school(start: str, text: str) -> bool:
    """"cricket from 6:30 till 8, then school" is a morning, though the model may read it as 6:30 PM."""
    h, m = divmod(to_minutes(start) - 12 * 60, 60)
    clock = rf"(?<![\d:.]){h}(?:[:.]{m:02d})" if m else rf"(?<![\d:.]){h}(?![\d:.]\d)"
    return bool(re.search(rf"{clock}(?:[^.;।\n]|\.(?=\d)){{0,40}}?\b(?:(?:then|phir|fir)\b[^.;।\n\d]{{0,20}}?|before (?:\w+ )?)\b(?:school|college|office|work)\b", text, re.I))


_VEHICLES = r"scooty|scooter|motorbike|bike|bicycle|cycle|car|cab|bus|metro|auto|rickshaw|train"


_HOME = re.compile(r"\b(?:home|house|ghar|back|from (?:the |my )?(?:office|work|school|college)|leav\w* (?:the |my )?(?:office|work|school|college)|return\w*|wapas|vapas)\b|घर|वापस", re.I)
_TRAVELS = re.compile(r"\b(?:go|goes|going|walk\w*|rid(?:e|es|ing)|driv\w*|cycl\w*|bik\w*|scoot\w*|bus|van|auto|rickshaw|metro|car|drop\w*|pick\w*|commut\w*|travel\w*|leav\w*|reach\w*|home|ghar|ja\w*|chhod\w*|lene)\b", re.I)


def _invented_school_trip(plan: "ParsedPlan", text: str) -> bool:
    """A school commute when the family only gave school hours."""
    if plan.kind != "commute" or not re.search(r"\bschool\b", plan.activity, re.I):
        return False
    said = [c for c in _split(text) if re.search(r"\bschool\b", c, re.I)]
    return bool(said) and not any(_TRAVELS.search(c) for c in said)


_WHEELS = re.compile(r"scoot|activa|bik|cycl|motor|[\u0900-\u097F]", re.I)


def _own_words(activity: str, text: str) -> str:
    """Nova once turned "I ride my bike to office" into "Scooter ride home". Keep the vehicle and the
    destination the family wrote."""
    if not text:
        return activity
    said = {v.lower() for v in re.findall(rf"\b({_VEHICLES})\b", text, re.I)}
    for v in re.findall(rf"\b({_VEHICLES})\b", activity, re.I):
        if v.lower() not in said and len(said) == 1:
            activity = re.sub(rf"\b{v}\b", next(iter(said)), activity, flags=re.I)
    if not said and not _WHEELS.search(text):  # "I ride to office" names no vehicle, so the plan doesn't either
        activity = re.sub(r"\b(?:scooter|scooty|bike|bicycle|cycle|motorbike) (?=ride\b)", "", activity, flags=re.I)
    if re.search(r"\bhome\b", activity, re.I) and not _HOME.search(text):
        # The place in the sentence about the trip ("I ride my bike to office"), not school two sentences back.
        trip = next((c for c in re.split(r"(?<=[.!?।])\s+|\n", text) if re.search(rf"\b(?:{_VEHICLES}|ride|rides|drive|drives|walks? to|commute)\b", c, re.I)), text)
        place = re.search(r"\bto (?:the )?(office|work|school|college)\b", trip, re.I) or re.search(r"\b(office|work|school|college)\b", trip, re.I)
        if place:
            activity = re.sub(r"\b(?:back )?home\b", f"to {place.group(1).lower()}", activity, flags=re.I)
    to = re.search(r"\bto (?:the )?(office|work|school|college)\b", activity, re.I)
    if to and _comes_back(to.group(1), text):
        activity = activity[:to.start()] + "home" + activity[to.end():]
    return activity


def _comes_back(place: str, text: str) -> bool:
    """"I ride my scooter back from office" came back as "Scooter to office". False when the family also goes there."""
    p = rf"(?:the |my )?{place}\b"
    there = re.search(rf"\b(?:to|for) {p}|\b{place} (?:jaa?\w*|ke liye)\b", text, re.I)
    back = re.search(rf"\b(?:from|leav\w*) {p}|\b{place} se\b", text, re.I)
    return bool(back) and not there


def _no_slack(earliest, latest, start_min: int, duration: int) -> bool:
    """True when the model's window is just the activity's own slot (15 minutes of room or less)."""
    e, l = _clean_time(earliest), _clean_time(latest)
    if not e or not l:
        return False
    e_min, l_min = min(to_minutes(e), start_min), max(to_minutes(l), start_min + duration)
    return l_min - e_min <= duration + 15


def to_request(day: ParsedDay, text: str = "") -> tuple[list[dict], list[dict], list[str]]:
    """Validate the model's output and build people and plans for /plan. Returns warnings too.

    text: what the family wrote, used to catch times and health tags the model got wrong."""
    warnings: list[str] = []
    people, ids = [], {}
    for person in day.people[:MAX_ITEMS]:
        name = " ".join(person.name.split())[:40]
        name = name[:1].upper() + name[1:]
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
        elif kind == "elder" and name.lower() in ("husband", "wife", "brother", "sister", "me") and not re.search(r"\b(?:[6-9]\d|senior|elderly|retired|old)\b", text, re.I):
            kind = "healthy_adult"  # "my husband drives to work" came back as an elder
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
        if plan.kind != "commute" and re.fullmatch(r"(?:the |in the |goes? to (?:the )?)?(?:gym|gym workout|gym session)", plan.activity.strip(), re.I):
            warnings.append("Skipped the gym: it's indoors, so the smog plan doesn't change it.")
            continue
        if text and _invented_school_trip(plan, text):
            continue
        plan.activity = _own_words(plan.activity, text)
        morning = _before_school(start, plan.duration_min if isinstance(plan.duration_min, int) else None, text)
        if not morning and start and _guessed_evening(start, text) and _then_school(start, text):
            morning = to_hhmm(to_minutes(start) - 12 * 60)  # "cricket at 6:30 before school", with no school time given
        if morning:
            start, plan.earliest, plan.latest = morning, None, None
        was, start = start, _settle_time(start, plan.activity, text) if start else start
        if start and start != was:
            warnings.append(f"Took {_title(plan.activity)} as {_ampm(start)}. Change it below if you meant the morning.")
        elif start and text and _guessed_evening(start, text):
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
        if _no_slack(plan.earliest, plan.latest, s, duration):
            # "Papa walks at 7 every morning" came back with a 7:00 to 7:45 window: the activity's own slot,
            # copied in as a limit. A window with no room to move isn't a constraint the family gave.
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

    import bedrock
    agent = Agent(model=bedrock.model(0.0, force_tool=True), system_prompt=PARSE_SYSTEM_PROMPT, callback_handler=None, retry_strategy=bedrock.retries())
    result = bedrock.within_deadline(lambda: agent(f"Family's description:\n{text}", structured_output_model=ParsedDay))
    _real_names(result.structured_output, text)
    people, plans, warnings = to_request(result.structured_output, text)
    return {"people": people, "plans": plans, "warnings": warnings}

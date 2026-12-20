"""Deterministic planner: scores every possible start time with fixed rules.

The AI agent later chooses among the options produced here and explains the
choice. It can never pick a time or a number that isn't in this output.
"""

import math
import re

# Move a commute only if the new time is at least this much cleaner (25%).
COMMUTE_MIN_GAIN = 0.25

from rules import COMMUTE_MASK_ABOVE, IF_MUST_BELOW, MASK_ABOVE, NON_SWAPPABLE_KINDS, PERSON_TYPES, category, strictest, verdict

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


# ---- Plain-language variants, rewritten to the simple forms the patterns below read ----
_WORDS = {w: str(i) for i, w in enumerate("one two three four five six seven eight nine ten eleven twelve".split(), 1)}
_WORD = "|".join(_WORDS)
_DEVA_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")
_OCLOCK = r"(?:\s*(?:baje|बजे))?"
_HM = r"(\d{1,2}(?:[:.]\d{2})?)"


def _normal_note(note: str | None) -> str:
    """'school from eight to two', '0800-1400', '8 baje se 2 baje tak', 'स्कूल 8 से 2' -> 'school 8 to 2'."""
    t = (note or "").translate(_DEVA_DIGITS)
    t = re.sub(r"\b([ap])\.\s?m\b\.?", r"\1m", t, flags=re.I)
    t = re.sub(r"(\d\s*[ap])\.\s?m\b\.?", r"\1m", t, flags=re.I)
    t = re.sub(rf"\b({_WORD})\b(?=\s*(?:to|till|until|-|am\b|pm\b))", lambda m: _WORDS[m.group(1).lower()], t, flags=re.I)
    t = re.sub(rf"\b(to|till|until|from|at|after|before|by)\s+({_WORD})\b", lambda m: f"{m.group(1)} {_WORDS[m.group(2).lower()]}", t, flags=re.I)
    t = re.sub(r"\b([01]\d|2[0-3])([0-5]\d)\s*(-|–|to)\s*([01]\d|2[0-4])([0-5]\d)\b", r"\1:\2 to \4:\5", t)
    t = re.sub(rf"{_HM}{_OCLOCK}\s*(?:ke baad|के बाद)", r"after \1", t, flags=re.I)
    t = re.sub(rf"{_HM}{_OCLOCK}\s*(?:se pehle|se pahle|से पहले)", r"before \1", t, flags=re.I)
    t = re.sub(rf"{_HM}{_OCLOCK}\s*(?:se|से)\s*{_HM}{_OCLOCK}(?:\s*(?:tak|तक))?", r"\1 to \2", t, flags=re.I)
    t = re.sub(rf"{_HM}{_OCLOCK}\s*(?:tak|तक)", r"until \1", t, flags=re.I)
    for hindi, english in (("स्कूल", "school"), ("कॉलेज", "college"), ("ऑफ़िस", "office"), ("ऑफिस", "office"), ("ट्यूशन", "tuition")):
        t = t.replace(hindi, english)
    return t


_BUSY_WORD = re.compile(r"\b(school|college|class(?:es)?|office|work|tuition|coaching|busy|exam|meeting)\b", re.I)
_FREE = re.compile(r"(?<!not )(?<!n't )(?<!never )\b(free|available|only|just)\b", re.I)
_DAY_OFF = re.compile(r"\bno (school|college|class(?:es)?|office|work|tuition|coaching)\b|\b(school|office|college) (?:is )?(?:off|closed|holiday)\b", re.I)
_AFTER = re.compile(rf"\b(?:after|not before|no earlier than)\s+{_T}", re.I)
_BEFORE = re.compile(rf"\b(?:before|done by|finish(?:ed)? by|over by|end by|home by|back by|not after|no later than)\s+{_T}", re.I)
_PART_ONLY = re.compile(r"\bonly (?:in the |the )?(morning|afternoon|evening)s?\b|\b(morning|afternoon|evening)s? only\b", re.I)
_PARTS = {"morning": (5 * 60, 12 * 60), "afternoon": (12 * 60, 17 * 60), "evening": (16 * 60, 21 * 60)}
_SCHOOL_STARTS = re.compile(rf"\bschool (?:starts|begins|is|opens)?\s*(?:at|from)\s+{_T}(?!\s*(?:to|till|until|-))", re.I)
_ENDS_AT = re.compile(rf"\b(school|college|tuition|class|coaching|office|work|exam|meeting|appointment|physio)\b[^,;.\d]*?\b(?:ends?|over|finish(?:es)?|done|gets? off|lets? out)\b\s*(?:at|by|around)?\s*{_T}(?!\s*(?:to|till|until|-|–))", re.I)
_KIDS_HOURS = re.compile(r"\b(?:kids?(?:'|’)?s?|child(?:ren)?(?:'|’)?s?|son(?:'|’)?s?|daughter(?:'|’)?s?|beta|beti|bachch\w+)\b", re.I)
_EVENT_AT = re.compile(rf"\b(?:appointment|physio|physiotherapy|tuition|class|coaching|dentist|meeting|exam|doctor)\b[^,;.\d]*?\bat\s+{_T}(?!\s*(?:to|till|until|-|–))", re.I)
GOING_HOME = re.compile(r"(?<!from )(?<!leave )(?<!leaves )\b(?:home|ghar|wapas|return|back)\b|\bfrom (?:the |my |his |her )?(?:office|work|school|college|tuition|class)\b|घर|वापस", re.I)
SCHOOL_ENDS = 14 * 60  # when a note only says when school starts


def _clauses(note: str) -> list[str]:
    return [c for c in re.split(r"[,;।\n]|\.(?!\d)|\b(?:and|but|aur)\b", note) if c.strip()]


def _one_time(h, m, mer, default_pm) -> int | None:
    h, m = int(h), int(m or 0)
    if not mer and 1 <= h <= 12:
        mer = "p" if h == 12 or default_pm(h) else "a"
    return _clock(h, m, mer or None)


def _is_free_clause(clause: str) -> bool:
    return bool(_FREE.search(clause)) and not _BUSY_WORD.search(clause)


def note_window(note: str | None) -> tuple[int, int] | None:
    """When a note says the activity CAN happen: 'free 3 to 5 pm', 'after 5pm only', 'must be before 9 am',
    'only evenings'. Minutes after midnight, or None if the note doesn't say."""
    start, end = 0, 24 * 60
    for clause in _clauses(_normal_note(note)):
        if _BUSY_WORD.search(clause):
            continue  # "school after 10": that's when they're busy
        part = _PART_ONLY.search(clause)
        if part:
            a, z = _PARTS[(part.group(1) or part.group(2)).lower()]
            start, end = max(start, a), min(end, z)
        if _is_free_clause(clause):
            for a, z in note_busy_ranges(clause):
                start, end = max(start, a), min(end, z)
        for found in _AFTER.findall(clause):
            t = _one_time(*found, default_pm=lambda h: h <= 7)
            start = max(start, t or 0)
        for found in _BEFORE.findall(clause):
            t = _one_time(*found, default_pm=lambda h: h <= 4)
            end = min(end, t or 24 * 60)
    return (start, end) if (start, end) != (0, 24 * 60) and start < end else None


def note_busy_ranges(text: str) -> list[tuple[int, int]]:
    """Every "8 to 2" in a text, as minutes after midnight."""
    out = []
    for h1, m1, mer1, h2, m2, mer2 in _RANGE.findall(text):
        span = _range_minutes(h1, m1, mer1, h2, m2, mer2)
        if span:
            out.append(span)
    return out


def _range_minutes(h1, m1, mer1, h2, m2, mer2) -> tuple[int, int] | None:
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
        return None
    return start, end


def note_busy(note: str | None, usual: int | None = None, duration: int = 0, kind: str = "") -> list[tuple[int, int]]:
    """Busy periods (minutes after midnight) written in a note, like 'school 8 to 2'.

    usual, duration and kind describe the plan the note belongs to.
    """
    # "free 3 to 5" says when it can happen (see note_window); "no school today" is no clash at all.
    note = ", ".join(c for c in _clauses(_normal_note(note)) if not _is_free_clause(c) and not _DAY_OFF.search(c))
    spans = []
    for found in _RANGE.findall(note):
        span = _range_minutes(*found)
        if not span:
            continue
        (start, end), mer1, mer2 = span, found[2], found[5]
        if usual is not None and kind not in NON_SWAPPABLE_KINDS:  # trips: see trip_spans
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
    for word, *found in _ENDS_AT.findall(note):  # "tuition ends at 3": busy until then, not from then
        end = _one_time(*found, default_pm=lambda h: h <= 8)
        if end and not spans:
            spans.append((min(8 * 60, end - 60) if word.lower() in ("school", "college", "office", "work") else max(0, end - 60), end))
    if not spans:
        for found in _SCHOOL_STARTS.findall(note):
            start = _one_time(*found, default_pm=lambda h: h <= 4)
            if start is not None and start < SCHOOL_ENDS:
                spans.append((start, SCHOOL_ENDS))
        for found in _EVENT_AT.findall(note):
            start = _one_time(*found, default_pm=lambda h: h <= 7)
            if start is not None and not (usual is not None and abs(start - usual) <= 30):
                spans.append((start, min(start + 60, 24 * 60)))
    return trip_spans(spans, usual, duration) if kind in NON_SWAPPABLE_KINDS and usual is not None else spans


def trip_spans(spans: list[tuple[int, int]], usual: int, duration: int) -> list[tuple[int, int]]:
    """Busy periods as a trip sees them. The ride home starts when work ends, so there's no 30-minute
    gap after it; the ride there may take until its usual arrival, but not make anyone later than that."""
    out = []
    for a, z in spans:
        if usual >= z - 15:  # going home: any time from the end of work (or the usual time, if a little earlier)
            z = min(z, usual) - TRAVEL_BUFFER_MIN
        elif usual <= a + 30:  # going there
            a = max(a, usual + duration)
        if a < z:
            out.append((a, z))
    return out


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
    """Time-weighted average PM2.5 over the activity.

    Each hourly value is the air at that moment, so the air between two hours is blended between them,
    the same way the opening screen draws it. Holding one value for the whole hour would make a
    4:30 PM start look cleaner than it is while the smog is rising.
    """
    if duration_min <= 0:
        return None
    end_min = start_min + duration_min
    total, t = 0.0, start_min
    while t < end_min:
        hour = t // 60
        if hour not in hourly:
            return None
        here, after = hourly[hour], hourly.get(hour + 1, hourly[hour])
        step = min(end_min, (hour + 1) * 60) - t
        middle = (t - hour * 60 + step / 2) / 60
        total += (here + (after - here) * middle) * step
        t += step
    return round(total / duration_min, 1)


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


# The model isn't accurate to 2 µg/m³, so times this close count as equally clean.
NEAR_TIE = 2.0


def cleanest(options: list[dict]) -> dict:
    """The cleanest option. Among near ties, the one that starts in the cleanest air."""
    low = min(o["avg_pm2_5"] for o in options)
    ties = [o for o in options if o["avg_pm2_5"] <= low + NEAR_TIE]
    return min(ties, key=lambda o: (o.get("pm_at_start", o["avg_pm2_5"]), o["start"]))


def _spaced_best(candidates: list[dict], n: int = 3, gap_min: int = 120) -> list[dict]:
    """Best n options, at least gap_min apart so the choices really differ."""
    chosen, left = [], list(candidates)
    while left and len(chosen) < n:
        best = cleanest(left)
        chosen.append(best)
        left = [o for o in left if abs(o["_start"] - best["_start"]) >= gap_min]
    return chosen


def someone_elses_hours(note: str | None, members: list[dict]) -> bool:
    """"Kids are in school 8 to 2" on a parent's plan doesn't keep the parent busy."""
    return bool(_KIDS_HOURS.search(note or "")) and not any(m["type"] == "child" or _KIDS_HOURS.search(m["name"]) for m in members)


def plan_one(plan: dict, people_by_id: dict, hourly: dict[int, float], not_before: int = 0,
             also_busy: list[tuple[int, int]] | None = None) -> dict:
    """also_busy: busy times written in the same people's other plans."""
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
        return {"_start": start, "pm_at_start": hourly[start // 60] + (hourly.get(start // 60 + 1, hourly[start // 60]) - hourly[start // 60]) * (start % 60) / 60,
                "start": to_hhmm(start), "end": to_hhmm(start + duration),
                "avg_pm2_5": pm, **category(pm), "verdict": verdict(pm, limits)}

    # When planning for today, times that have already passed are not options.
    busy = [] if someone_elses_hours(plan.get("note"), members) else note_busy(plan.get("note"), usual, duration, plan.get("kind", "other"))
    if also_busy:
        extra = trip_spans(also_busy, usual, duration) if plan.get("kind") in NON_SWAPPABLE_KINDS else also_busy
        busy += [b for b in extra if b not in busy]
    # "after 5pm only", "must be before 9 am": the note narrows the window from the form.
    allowed = note_window(plan.get("note"))
    if allowed:
        earliest, latest_end = max(earliest, allowed[0]), min(latest_end, allowed[1])
    # "Ride home at 6": leaving at 5 is cleaner, but nobody can leave work early for it.
    if plan.get("kind") in NON_SWAPPABLE_KINDS and GOING_HOME.search(f"{plan.get('activity', '')}. {plan.get('note') or ''}"):
        earliest = max(earliest, min(usual, latest_end - duration))
    window_start = max(earliest, not_before)
    outside_note = bool(allowed) and not (allowed[0] <= usual and usual + duration <= allowed[1])
    usual_passed = usual < not_before or outside_note or clashes(usual, duration, busy)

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
    if not candidates:  # a short window, like 3:10 to 3:55, can miss every whole hour
        quarters = range(first_left, latest_end - duration + 1, 15)
        every = [o for o in (option(s) for s in sorted({*quarters, *([window_start] if window_start <= latest_end - duration else [])})) if o]
        candidates = [o for o in every if not clashes(o["_start"], duration, busy)]
    if plan.get("kind") in NON_SWAPPABLE_KINDS:
        # A commute is tied to work or school hours: shift it a little, never to the afternoon.
        candidates = [o for o in candidates if abs(o["_start"] - usual) <= COMMUTE_SHIFT_MIN]
    usual_opt = option(usual)

    if not candidates:
        if allowed and latest_end - duration < earliest:
            return {"id": plan["id"], "error": f"The note \"{plan.get('note', '')}\" leaves no room in this plan's time window. Change the window or the note."}
        if not_before and (latest_end - duration < not_before or not every):
            return {"id": plan["id"], "error": "This plan's time window has already passed today. Try planning for tomorrow."}
        if every and not busy:
            return {"id": plan["id"], "error": "This trip's window is more than an hour from its usual time. Change the window or the usual time."}
        if every:
            return {"id": plan["id"], "error": f"Every time in this plan's window clashes with {_note_name(plan)}. Widen the window or change the note."}
        return {"id": plan["id"], "error": "No forecast data inside this plan's time window."}
    # Did the note change the answer? Then the reason should say so.
    cleanest_any = min(every, key=lambda o: o["avg_pm2_5"])
    note_shaped = bool(plan.get("note")) and (bool(allowed) or (bool(busy) and clashes(cleanest_any["_start"], duration, busy)))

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
    # A commute is tied to office or school: shifting it is a real cost, so only do it for a real gain.
    if (plan.get("kind") in NON_SWAPPABLE_KINDS and usual_opt and not usual_passed and choice is not usual_opt
            and usual_opt["avg_pm2_5"] > 0
            and (usual_opt["avg_pm2_5"] - choice["avg_pm2_5"]) / usual_opt["avg_pm2_5"] < COMMUTE_MIN_GAIN):
        choice = usual_opt
        status = "mask" if usual_opt["verdict"] == "unsafe" else "kept"
    if plan.get("kind") in NON_SWAPPABLE_KINDS and choice["avg_pm2_5"] > MASK_ABOVE:
        status = "mask"  # a trip in "Poor" air or worse: go, but with an N95

    drop_pct = None
    if usual_opt and usual_opt["avg_pm2_5"] > 0 and choice["avg_pm2_5"] < usual_opt["avg_pm2_5"]:
        drop_pct = round(100 * (usual_opt["avg_pm2_5"] - choice["avg_pm2_5"]) / usual_opt["avg_pm2_5"])

    clean = lambda o: {k: v for k, v in o.items() if not k.startswith("_") and k != "pm_at_start"} if o else None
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
        "usual_clashes": bool(usual_opt) and (outside_note or clashes(usual, duration, busy)),
    }


def plan_day(people: list[dict], plans: list[dict], hourly: dict[int, float], not_before: int = 0) -> dict:
    """not_before: minutes after midnight; earlier start times are skipped (used for today)."""
    people_by_id = {p["id"]: p for p in people}
    return {
        "timeline": timeline(hourly),
        "plans": [plan_one(p, people_by_id, hourly, not_before, _busy_elsewhere(p, plans, people_by_id)) for p in plans],
    }


def _busy_elsewhere(plan: dict, plans: list[dict], people_by_id: dict) -> list[tuple[int, int]]:
    """School hours in the note on Aarav's cricket keep his cycling out of school too."""
    out: list[tuple[int, int]] = []
    for other in plans:
        shared = set(other.get("people", [])) & set(plan.get("people", []))
        if other is plan or not shared or not other.get("note"):
            continue
        if len(other["people"]) > 1:  # whose school is it? Only use the note for someone it names
            note = other["note"].lower()
            shared = {i for i in shared if i in people_by_id and re.search(rf"\b{re.escape(people_by_id[i]['name'].lower())}\b", note)}
        if shared and not someone_elses_hours(other["note"], [people_by_id[i] for i in shared if i in people_by_id]):
            spans = note_busy(other["note"], to_minutes(other["usual_start"]), int(other.get("duration_min", 60)),
                              "" if other.get("kind") in NON_SWAPPABLE_KINDS else other.get("kind", "other"))
            out += [b for b in spans if b not in out]
    return out


def _note_name(plan: dict) -> str:
    return f"the note \"{plan['note']}\"" if plan.get("note") else "busy hours in this person's other plan"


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
    others = [n for n in names if n.lower() != "me"]
    said = " and ".join(others) + ("'" if others[-1].lower() in ("kids", "children's", "grandparents", "parents") else "'s")
    return ("your and " if len(others) < len(names) else "") + said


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
        return (f"{who[0].upper() + who[1:]} usual time ({usual['start']}) clashes with {'the note' if p.get('note') else 'their busy hours'}, so go at {start}: "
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
    gone = (f"{usual['start']} has already passed. " if usual and p.get("usual_time_gone") else "")
    return (f"{gone}No outdoor time in this plan's window is within {who} limit of {p['limits']['limit']}: even the cleanest is about "
            f"{whole(chosen['avg_pm2_5'])} µg/m³. Do {p['activity'].lower()} indoors instead.")


def if_must(p: dict, start: str) -> dict | None:
    """start: the time the card calls the cleanest.

    The least bad time for a plan that should be indoors, for a family that can't skip it.

    None when even that time is in "Poor" air or worse: then the only advice is to stay in."""
    best = next((o for o in p.get("all_options", []) if o["start"] == start), None)
    if not best or best["verdict"] != "unsafe" or best["avg_pm2_5"] > IF_MUST_BELOW:
        return None
    usual = p.get("usual")
    better = usual and usual["start"] != best["start"] and usual["avg_pm2_5"] > best["avg_pm2_5"]
    return {"start": best["start"], "end": best["end"], "avg_pm2_5": best["avg_pm2_5"],
            "instead_of": usual["avg_pm2_5"] if better else None, "usual_start": usual["start"] if better else None}

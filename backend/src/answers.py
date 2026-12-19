"""Rule-based answers to common follow-up questions, used when the AI agent is unavailable.

Covers "Can Papa still go at 8?" (a plan at a given time) and "What's the cleanest hour?".
Every number comes from the forecast, like the rest of the app.
"""
import re

from planner import avg_exposure, clashes, to_hhmm, to_minutes, whole
from rules import category, verdict

_TIME = re.compile(r"\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?(?![\d%])", re.I)
HHMM = re.compile(r"\b(?:[01]\d|2[0-3]):[0-5]\d\b")
_CLEANEST = re.compile(r"\b(clean|cleaner|cleanest|best|least|lowest|safest|good time)\b", re.I)


def clock(hhmm: str) -> str:
    h, m = map(int, hhmm.split(":"))
    suffix = "AM" if h < 12 else "PM"
    h12 = h % 12 or 12
    return f"{h12} {suffix}" if m == 0 else f"{h12}:{m:02d} {suffix}"


# Numbers that aren't clock times: "for 2 hours", "3 of us", "19 December".
_NOT_A_TIME = re.compile(r"\s*(?:hours?|hrs?|h\b|min|of\b|people|kids|km|years?|percent|µg|dec)", re.I)
_LATE = re.compile(r"\b(evening|tonight|night|afternoon)\b|शाम|रात|दोपहर|\b(shaam|raat|dopahar)\b", re.I)
_EARLY = re.compile(r"\b(morning|subah)\b|सुबह", re.I)
_MEDICAL = re.compile(r"\b(inhaler|medicines?|medication|tablets?|dose|doctor|symptoms?|breathless|chest pain|trouble breathing)\b", re.I)
_ABOUT_PLAN = re.compile(r"\b(why|reason|mov(?:e|ed|ing)|chang(?:e|ed)|when|what about|what time|how about|kept|indoors?)\b", re.I)
_MASK = re.compile(r"\b(masks?|n95)\b", re.I)
MEDICAL_ANSWER = ("That's a question for a doctor. Saaf Saans only plans outdoor time around air quality. "
                  "If someone is struggling to breathe, get medical help now.")


def _find_time(question: str) -> int | None:
    late = bool(_LATE.search(question)) and not _EARLY.search(question)
    early = bool(_EARLY.search(question)) and not _LATE.search(question)
    found = [m for m in _TIME.finditer(question) if m.group(3) or not _NOT_A_TIME.match(question, m.end())]
    # "at 4" or "4 PM" is a time for sure; take those before a bare number.
    found.sort(key=lambda m: not (m.group(3) or re.search(r"\b(?:at|by|around|from)\s*$", question[:m.start()], re.I)))
    for m in found:
        h, mins, mer = int(m.group(1)), int(m.group(2) or 0), (m.group(3) or "").lower().replace(".", "")
        if h > 23 or mins > 59:
            continue
        if mer == "pm" and h < 12:
            h += 12
        elif mer == "am" and h == 12:
            h = 0
        elif not mer and late and 1 <= h < 12:
            h += 12  # "8 in the evening"
        elif not mer and not early and 1 <= h <= 5:
            h += 12  # "at 3" in a daytime plan means 3 PM
        return h * 60 + mins
    return None


def _find_plan(question: str, plans: list[dict]) -> dict | None:
    q = question.lower()
    for p in plans:
        names = [m["name"].lower() for m in p["people"]]
        if any(re.search(rf"\b{re.escape(n)}\b", q) for n in names if n and n != "me"):
            return p
    for p in plans:
        words = [w for w in re.findall(r"[a-z]+", p["activity"].lower()) if len(w) > 3]
        if any(w in q for w in words):
            return p
    if re.search(r"\b(i|me|my)\b", q):
        for p in plans:
            if any(m["name"].lower() == "me" for m in p["people"]):
                return p
    return plans[0] if len(plans) == 1 else None


def numbers_are_real(answer: str, planned: dict, hourly: dict) -> bool:
    """Every number in an AI answer (clock times aside) must come from this day's forecast or limits."""
    real = {0, 1, 2, 5, 95, 2.5}
    values = [v for v in hourly.values() if v is not None] + [b["pm2_5"] for b in planned["timeline"]]
    for p in planned["plans"]:
        if "error" in p:
            continue
        values += [o["avg_pm2_5"] for o in p.get("all_options", []) + p["options"] + ([p["usual"]] if p.get("usual") else [])]
        real |= {p["limits"]["ideal"], p["limits"]["limit"], p["duration_min"]}
        real |= {float(n) for n in re.findall(r"\d+", p.get("note") or "")}
    for v in values:
        real |= {v, round(v), whole(v)}
    text = re.sub(r"\b\d{1,2}:\d{2}\b|\b\d{1,2}\s*[ap]\.?\s*m\b|\d{1,2}\s*बजे", " ", answer, flags=re.I)
    return all(float(n) in real for n in re.findall(r"\d+(?:\.\d+)?", text))


def hindi_times_are_real(answer: str, question: str, allowed: set[int]) -> bool:
    """Hindi answers write times as "3 बजे". Each must be a planned time or one the family asked about."""
    hours = {m // 60 % 12 for m in allowed} | {int(h) % 12 for h in re.findall(r"(\d{1,2})(?::\d{2})?\s*बजे", question)}
    return all(int(h) % 12 in hours for h in re.findall(r"(\d{1,2})(?::\d{2})?\s*बजे", answer))


def plan_in_question(question: str, planned: dict) -> dict | None:
    return _find_plan(question, [p for p in planned["plans"] if "error" not in p])


def _who(p: dict) -> str:
    names = [m["name"] for m in p["people"]]
    if [n.lower() for n in names] == ["me"]:
        return "your"
    return " and ".join(names) + "'s"


def rules_answer(question: str, planned: dict, hourly: dict, final_plans: list[dict], not_before: int = 0) -> str | None:
    """not_before: minutes after midnight when planning for today (earlier times have passed)."""
    if _MEDICAL.search(question):
        return MEDICAL_ANSWER
    plans = [p for p in planned["plans"] if "error" not in p]
    final = {p.get("id"): p for p in final_plans if isinstance(p, dict)}
    when = _find_time(question)
    plan = _find_plan(question, plans)

    if when is not None and plan:
        chosen = final.get(plan["id"], {})
        best_start = chosen.get("suggested_start") or plan["default"]["start"]
        best_pm = chosen.get("avg_pm2_5") or plan["default"]["avg_pm2_5"]
        if not_before and when < not_before:
            return (f"{clock(to_hhmm(when))} has already passed today. The best time left for "
                    f"{_who(plan)} {plan['activity'].lower()} is {clock(best_start)}, at about {whole(best_pm)} µg/m³.")
        busy = [(to_minutes(a), to_minutes(z)) for a, z in plan.get("busy", [])]
        if clashes(when, plan["duration_min"], busy):
            return (f"Not at {clock(to_hhmm(when))}: it clashes with the note \"{plan['note']}\". "
                    f"{clock(best_start)} fits, at about {whole(best_pm)} µg/m³.")
        pm = avg_exposure(hourly, when, plan["duration_min"])
        if pm is None:
            return f"There's no forecast for {clock(to_hhmm(when))}. Try a time during the day."
        cat = category(pm)["category"]
        v = verdict(pm, plan["limits"])
        at = clock(to_hhmm(when))
        limit = plan["limits"]["limit"]
        if v == "unsafe":
            return (f"Better not. At {at} PM2.5 is forecast at about {whole(pm)} µg/m³, which is {cat} and above "
                    f"{_who(plan)} limit of {limit}. {clock(best_start)} is the better time, at about {whole(best_pm)}.")
        tail = "" if abs(pm - best_pm) < 3 else f" {clock(best_start)} is still cleaner, at about {whole(best_pm)}."
        return (f"Yes. At {at} PM2.5 is forecast at about {whole(pm)} µg/m³ ({cat}), within {_who(plan)} limit of {limit}."
                + tail)

    chosen = final.get(plan["id"], {}) if plan else {}
    if plan and when is None and _MASK.search(question) and chosen.get("suggested_start") and chosen.get("avg_pm2_5"):
        at, pm, limit = clock(chosen["suggested_start"]), chosen["avg_pm2_5"], plan["limits"]["limit"]
        air = f"At {at} PM2.5 is forecast at about {whole(pm)} µg/m³ ({category(pm)['category']})"
        if chosen.get("status") == "indoor_swap":
            return f"The plan is to do {plan['activity'].lower()} indoors, because no outdoor time in its window is within {_who(plan)} limit of {limit}."
        if chosen.get("status") == "mask" or pm > limit:
            return f"Wear an N95. {air}."
        return (f"{air}, within {_who(plan)} limit of {limit}, so the plan doesn't need a mask. "
                "An N95 still cuts exposure, and if a doctor has advised one, follow that.")

    if plan and when is None and _ABOUT_PLAN.search(question) and not _CLEANEST.search(question) and final.get(plan["id"], {}).get("reason"):
        # "Why was cricket moved?", "What about Papa?": the plan's own checked reason answers it.
        return HHMM.sub(lambda m: clock(m.group(0)), final[plan["id"]]["reason"])

    if _CLEANEST.search(question):
        day = {h: v for h, v in hourly.items() if 5 <= h <= 21 and v is not None and h * 60 >= not_before}
        if not day:
            return None
        h = min(day, key=day.get)
        left = " left today" if not_before else ""
        answer = (f"The cleanest hour{left} is around {clock(to_hhmm(h * 60))}, with PM2.5 about {whole(day[h])} µg/m³ "
                  f"({category(day[h])['category']}).")
        if plan and plan["id"] in final and final[plan["id"]].get("suggested_start"):
            answer += f" For {plan['activity'].lower()}, the plan suggests {clock(final[plan['id']]['suggested_start'])}."
        return answer
    return None

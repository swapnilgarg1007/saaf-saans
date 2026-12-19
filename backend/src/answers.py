"""Rule-based answers to common follow-up questions, used when the AI agent is unavailable.

Covers "Can Papa still go at 8?" (a plan at a given time) and "What's the cleanest hour?".
Every number comes from the forecast, like the rest of the app.
"""
import re

from planner import avg_exposure, to_hhmm
from rules import category, verdict

_TIME = re.compile(r"\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?(?![\d%])", re.I)
HHMM = re.compile(r"\b(?:[01]\d|2[0-3]):[0-5]\d\b")
_CLEANEST = re.compile(r"\b(clean|cleaner|cleanest|best|least|lowest|safest|good time)\b", re.I)


def clock(hhmm: str) -> str:
    h, m = map(int, hhmm.split(":"))
    suffix = "AM" if h < 12 else "PM"
    h12 = h % 12 or 12
    return f"{h12} {suffix}" if m == 0 else f"{h12}:{m:02d} {suffix}"


def _find_time(question: str) -> int | None:
    for m in _TIME.finditer(question):
        h, mins, mer = int(m.group(1)), int(m.group(2) or 0), (m.group(3) or "").lower().replace(".", "")
        if h > 23 or mins > 59:
            continue
        if mer == "pm" and h < 12:
            h += 12
        elif mer == "am" and h == 12:
            h = 0
        elif not mer and 1 <= h <= 5:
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


def _who(p: dict) -> str:
    names = [m["name"] for m in p["people"]]
    if [n.lower() for n in names] == ["me"]:
        return "your"
    return " and ".join(names) + "'s"


def rules_answer(question: str, planned: dict, hourly: dict, final_plans: list[dict], not_before: int = 0) -> str | None:
    """not_before: minutes after midnight when planning for today (earlier times have passed)."""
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
                    f"{_who(plan)} {plan['activity'].lower()} is {clock(best_start)}, at about {best_pm:.0f} µg/m³.")
        pm = avg_exposure(hourly, when, plan["duration_min"])
        if pm is None:
            return f"There's no forecast for {clock(to_hhmm(when))}. Try a time during the day."
        cat = category(pm)["category"]
        v = verdict(pm, plan["limits"])
        at = clock(to_hhmm(when))
        limit = plan["limits"]["limit"]
        if v == "unsafe":
            return (f"Better not. At {at} PM2.5 is forecast at about {pm:.0f} µg/m³, which is {cat} and above "
                    f"{_who(plan)} limit of {limit}. {clock(best_start)} is the better time, at about {best_pm:.0f}.")
        tail = "" if abs(pm - best_pm) < 3 else f" {clock(best_start)} is still cleaner, at about {best_pm:.0f}."
        return (f"Yes. At {at} PM2.5 is forecast at about {pm:.0f} µg/m³ ({cat}), within {_who(plan)} limit of {limit}."
                + tail)

    if plan and when is None and not _CLEANEST.search(question) and final.get(plan["id"], {}).get("reason"):
        # "Why was cricket moved?", "What about Papa?": the plan's own checked reason answers it.
        return HHMM.sub(lambda m: clock(m.group(0)), final[plan["id"]]["reason"])

    if _CLEANEST.search(question):
        day = {h: v for h, v in hourly.items() if 5 <= h <= 21 and v is not None and h * 60 >= not_before}
        if not day:
            return None
        h = min(day, key=day.get)
        left = " left today" if not_before else ""
        answer = (f"The cleanest hour{left} is around {clock(to_hhmm(h * 60))}, with PM2.5 about {day[h]:.0f} µg/m³ "
                  f"({category(day[h])['category']}).")
        if plan and plan["id"] in final and final[plan["id"]].get("suggested_start"):
            answer += f" For {plan['activity'].lower()}, the plan suggests {clock(final[plan['id']]['suggested_start'])}."
        return answer
    return None

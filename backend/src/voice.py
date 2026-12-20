"""Hindi (or English) voice briefing for elders, spoken by Amazon Polly.

The script is built from the final plan with fixed templates, not by the AI, so every time
and number that is spoken comes straight from the plan. Polly turns it into an MP3.
"""

import base64
from datetime import datetime
import os
import re

TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
STATUSES = {"kept", "moved", "indoor_swap", "mask"}
MAX_PLANS = 10
MAX_ACTIVITY, MAX_NAME, MAX_PEOPLE = 80, 40, 10  # same limits as /plan

# Neural Kajal speaks Hindi and Indian English. Standard voices are the fallback.
VOICES = {
    "hi": [("Kajal", "neural", "hi-IN"), ("Aditi", "standard", "hi-IN")],
    "en": [("Kajal", "neural", "en-IN"), ("Raveena", "standard", "en-IN")],
}


def _period_hi(h: int) -> str:
    if 4 <= h <= 11:
        return "सुबह"
    if 12 <= h <= 15:
        return "दोपहर"
    if 16 <= h <= 18:
        return "शाम"
    return "रात"


def time_hi(hhmm: str) -> str:
    """'06:30' -> 'सुबह साढ़े 6 बजे', '15:00' -> 'दोपहर 3 बजे'."""
    h, m = (int(x) for x in hhmm.split(":"))
    h12 = h % 12 or 12
    period = _period_hi(h)
    if m == 0:
        return f"{period} {h12} बजे"
    if m == 30:
        if h12 == 1:
            return f"{period} डेढ़ बजे"
        if h12 == 2:
            return f"{period} ढाई बजे"
        return f"{period} साढ़े {h12} बजे"
    if m == 15:
        return f"{period} सवा {h12} बजे"
    if m == 45:
        return f"{period} पौने {h12 % 12 + 1} बजे"
    return f"{period} {h12} बजकर {m} मिनट पर"


def time_en(hhmm: str) -> str:
    h, m = (int(x) for x in hhmm.split(":"))
    suffix = "AM" if h < 12 else "PM"
    h12 = h % 12 or 12
    return f"{h12} {suffix}" if m == 0 else f"{h12}:{m:02d} {suffix}"


def _names(people: list[str], lang: str) -> str:
    # "Me" is the person using the app: speak to them as "you".
    you = "आप" if lang == "hi" else "You"
    people = [you if n.lower() == "me" else n for n in people]
    joiner = " और " if lang == "hi" else " and "
    return joiner.join(people) if people else ("आप" if lang == "hi" else "Everyone")


def _pct(plan: dict) -> int | None:
    before, after = plan.get("original_avg_pm2_5"), plan.get("avg_pm2_5")
    if not isinstance(before, (int, float)) or not isinstance(after, (int, float)) or before <= 0:
        return None
    pct = round(100 * (before - after) / before)
    return pct if pct >= 5 else None


DAYS_HI = ["सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार", "रविवार"]
DAYS_EN = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def day_name(date: str | None, lang: str) -> str:
    """Weekday for the plan's date, so a briefing heard the night before doesn't say "today"."""
    try:
        d = datetime.strptime(date or "", "%Y-%m-%d")
    except (TypeError, ValueError):
        return ""
    return (DAYS_HI if lang == "hi" else DAYS_EN)[d.weekday()]


def line_for(plan: dict, lang: str = "hi", day: str = "") -> str:
    who = _names(plan.get("people") or [], lang)
    act = plan.get("activity", "")
    status = plan["status"]
    new = plan["suggested_start"]
    old = plan.get("original_start") or new
    pct = _pct(plan)
    if lang == "hi":
        t_new, t_old = time_hi(new), time_hi(old)
        if status == "moved":
            when = f"{day} को " if day else ""
            line = f"{who}, {when}{act} {t_old} की जगह {t_new} कीजिए।"
            if pct:
                line += f" तब हवा लगभग {pct} प्रतिशत साफ़ होगी।"
            if plan.get("mask_advised"):
                line += " N95 मास्क भी पहनिए।"
            return line
        if status == "kept":
            if plan.get("mask_advised"):
                return f"{who}, {act} {t_new} ही रखिए, लेकिन हवा ख़राब है, इसलिए N95 मास्क पहनिए।"
            return f"{who}, {act} {t_new} ही रखिए। इसे बदलने की ज़रूरत नहीं है।"
        if status == "mask" and new != old:
            return f"{who}, {act} {t_old} की जगह {t_new} कीजिए, और N95 मास्क ज़रूर पहनिए।"
        if status == "mask":
            return f"{who}, {act} {t_new} ही होगा, लेकिन N95 मास्क ज़रूर पहनिए।"
        line = f"{who}, आपके समय में बाहर की हवा सुरक्षित नहीं रहेगी। {act} घर के अंदर कीजिए।"
        must = _if_must(plan)
        return line + (f" अगर जाना बहुत ज़रूरी हो, तो {time_hi(must)} जाइए, थोड़ी देर के लिए, और N95 मास्क पहनकर।" if must else "")
    t_new, t_old = time_en(new), time_en(old)
    if status == "moved":
        when = f"on {day}, " if day else ""
        line = f"{who}, {when}please do your {act.lower()} at {t_new} instead of {t_old}."
        if pct:
            line += f" The air will be about {pct} percent cleaner."
        if plan.get("mask_advised"):
            line += " Please wear an N95 mask too."
        return line
    if status == "kept":
        if plan.get("mask_advised"):
            return f"{who}, keep your {act.lower()} at {t_new}, but the air is poor, so please wear an N95 mask."
        return f"{who}, keep your {act.lower()} at {t_new}. There's no need to move it."
    if status == "mask" and new != old:
        return f"{who}, please do your {act.lower()} at {t_new} instead of {t_old}, and wear an N95 mask."
    if status == "mask":
        return f"{who}, your {act.lower()} stays at {t_new}, but please wear an N95 mask."
    line = f"{who}, the air outside won't be safe for you during your usual hours. Please do your {act.lower()} indoors."
    must = _if_must(plan)
    return line + (f" If you really must go out, go at {time_en(must)}, keep it short, and wear an N95 mask." if must else "")


def _if_must(plan: dict) -> str | None:
    must = plan.get("if_must")
    start = must.get("start") if isinstance(must, dict) else None
    return start if isinstance(start, str) and TIME_RE.match(start) else None


def validate(plans) -> str | None:
    if not isinstance(plans, list) or not plans:
        return "Send the plans from the /plan response."
    if len(plans) > MAX_PLANS:
        return f"At most {MAX_PLANS} plans."
    for p in plans:
        if not isinstance(p, dict) or p.get("status") not in STATUSES:
            return "Each plan needs a status from the /plan response."
        for key in ("suggested_start",):
            if not (isinstance(p.get(key), str) and TIME_RE.match(p[key])):
                return "Each plan needs a suggested_start like 15:00."
        if p.get("original_start") is not None and not (
                isinstance(p["original_start"], str) and TIME_RE.match(p["original_start"])):
            return "original_start must look like 07:00."
        if not isinstance(p.get("people", []), list) or len(p.get("people", [])) > MAX_PEOPLE \
                or not all(isinstance(n, str) and 0 < len(n) <= MAX_NAME for n in p.get("people", [])):
            return f"people must be a list of up to {MAX_PEOPLE} names, each under {MAX_NAME} characters."
        if not isinstance(p.get("activity", ""), str) or len(p.get("activity", "")) > MAX_ACTIVITY:
            return f"Keep activity names under {MAX_ACTIVITY} characters."
    return None


def script(plans: list[dict], person: str | None = None, lang: str = "hi", date: str | None = None) -> str:
    """The full briefing. With a person, only that person's plans."""
    if person:
        plans = [p for p in plans if person.lower() in [n.lower() for n in p.get("people") or []]]
    if not plans:
        return ""
    day = day_name(date, lang)
    if lang == "hi":
        intro = f"नमस्ते! {day} की साफ़ साँस योजना।" if day else "नमस्ते! यह रही साफ़ साँस योजना।"
        outro = "अपना ध्यान रखिए।"
    else:
        intro = f"Hello! Here is the Saaf Saans plan for {day}." if day else "Hello! Here is your Saaf Saans plan."
        outro = "Take care."
    return " ".join([intro] + [line_for(p, lang) for p in plans] + [outro])


def synthesize(text: str, lang: str = "hi") -> tuple[str, str]:
    """Returns (base64 MP3, voice used). Tries the neural voice first, then a standard one."""
    import boto3
    region = os.environ.get("AWS_REGION") or os.environ.get("BEDROCK_REGION") or None
    polly = boto3.client("polly", region_name=region)
    last_error = None
    for voice, engine, code in VOICES[lang]:
        try:
            resp = polly.synthesize_speech(Text=text, VoiceId=voice, Engine=engine,
                                           LanguageCode=code, OutputFormat="mp3")
            audio = resp["AudioStream"].read()
            return base64.b64encode(audio).decode("ascii"), f"{voice} ({engine})"
        except Exception as e:  # try the next voice
            last_error = e
    raise RuntimeError(f"Polly failed: {last_error}")

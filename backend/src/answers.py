"""Rule-based answers to common follow-up questions, used when the AI agent is unavailable.

Covers "Can Papa still go at 8?" (a plan at a given time) and "What's the cleanest hour?".
Every number comes from the forecast, like the rest of the app.
"""
import re

from planner import avg_exposure, clashes, to_hhmm, to_minutes, whole
from rules import MASK_ABOVE, category, verdict

_TIME = re.compile(r"\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?(?![\d%])", re.I)
HHMM = re.compile(r"\b(?:[01]\d|2[0-3]):[0-5]\d\b")
_CLEANEST = re.compile(r"\b(clean|cleaner|cleanest|best|least|lowest|safest|good time)\b|साफ़|साफ|सबसे अच्छा|सबसे कम|कम प्रदूषण", re.I)


def clock(hhmm: str) -> str:
    h, m = map(int, hhmm.split(":"))
    suffix = "AM" if h % 24 < 12 else "PM"  # 24:00 is 12 AM
    h12 = h % 12 or 12
    return f"{h12} {suffix}" if m == 0 else f"{h12}:{m:02d} {suffix}"


# Numbers that aren't clock times: "for 2 hours", "3 of us", "19 December".
_NOT_A_TIME = re.compile(r"\s*(?:hours?|hrs?|h\b|min|of\b|people|kids|km|years?|percent|µg|dec)", re.I)
_LATE = re.compile(r"\b(evening|tonight|night|afternoon|after (?:school|office|work|tuition|college|class))\b|शाम|रात|दोपहर|\b(shaam|raat|dopahar)\b", re.I)
_EARLY = re.compile(r"\b(morning|subah)\b|सुबह", re.I)
_MEDICAL = re.compile(r"\b(inhaler|medicines?|medication|tablets?|dose|doctor|symptoms?|breathless|chest pain|trouble breathing"
                      r"|cough\w*|wheez\w*|fever|sick|unwell|ill|dizzy|headache|tight chest|short of breath|out of breath"
                      r"|chest|tightness|breathing (?:problems?|trouble|difficult\w*)|difficulty (?:in )?breathing|can(?:'|’)?t breathe|cannot breathe"
                      r"|asthma attack|attack|vomit\w*|sore throat|burning eyes|nausea)\b", re.I)
# Trouble breathing in other words, Hinglish included. Missing one of these is the worst mistake the chat can make.
_BREATHING = re.compile(
    r"\b(?:struggl\w*|hard|hurts?|trouble|unable|can ?not|can(?:'|’)?t|not able|difficult\w*|problem)\b.{0,25}\bbreath(?:e|ing)?\b|\bnot breathing\b|\bbreath\w*.{0,20}\b(?:problem|trouble|difficult\w*|fast|heav\w*)\b"
    r"|\b(?:faint\w*|unconscious|collapsed|blue lips|lips (?:are )?blue|panting|gasping|choking|oxygen|nebuli[sz]er|chest is)\b"
    r"|\bsaa?ns\b.{0,30}\b(?:dikk?at|takl[ie]+f|taklee?f|problem|pareshani|phool\w*|ful\w*|nahi|nahin|ruk\w*|atak\w*)\b|\bd[au]m ghut\w*|\bseene\b|\bchh?aa?ti\b|\bkhaa?n?si\b|\bdawa(?:i|ai)?\b|\btabiy?at\b|\bbehosh\b"
    r"|(?:साँस|सांस).{0,30}(?:दिक्कत|दिक़्क़त|तकलीफ|तकलीफ़|परेशानी|नहीं|रुक|अटक|फूल)|दम घुट|बेहोश|दौरा", re.I)
_ABOUT_PLAN = re.compile(r"\b(how much (?:cleaner|less|better)|why|reason|mov(?:e|ed|ing)|chang(?:e|ed)|when|what about|what time|how about|kept|indoors?)\b|क्यों|बदल|कब|किस समय|के बारे में", re.I)
_MASK = re.compile(r"\b(masks?|n95|wear)\b|मास्क", re.I)
_MEDICAL_HI = re.compile(r"दवा|दवाई|इनहेलर|डॉक्टर|साँस फूल|सांस फूल|सीने|सीना|छाती|खाँसी|खांसी|खाँस|खांस|बुखार|बीमार|तबीयत|चक्कर|सिर दर्द|सिरदर्द"
                         r"|\b(khansi|bukhar|beemar|bimar|tabiyat)\b", re.I)
# "Will Aarav be okay in the evening?": a part of the day instead of a clock time.
PERIODS = [  # (pattern, first start hour, last end hour, English, Hindi)
    (re.compile(r"\b(tonight|night)\b|रात|\braat\b", re.I), 19, 23, "tonight", "रात में"),
    (re.compile(r"\b(evening)\b|शाम|\bshaam\b", re.I), 16, 20, "in the evening", "शाम को"),
    (re.compile(r"\b(afternoon)\b|दोपहर|\bdopahar\b", re.I), 12, 16, "in the afternoon", "दोपहर में"),
    (re.compile(r"\b(morning)\b|सुबह|\bsubah\b", re.I), 5, 12, "in the morning", "सुबह"),
]
# Any answer from the AI that says whether going out is safe is rejected: only the rules may say that.
SAFETY_CLAIM = re.compile(r"\b(safe|unsafe|safer|okay|ok|fine|alright|all right|satisfactory|good|great|healthy|harmless"
                          r"|no problem|go ahead|yes|should be|better|recommended|can go|can still)\b"
                          r"|सुरक्षित|ठीक|अच्छा|हाँ|बेहतर", re.I)
_SAFETY_Q = re.compile(r"\b(ok|okay|safe|fine|alright|all right|can|should|could|go out|step out|allowed)\b"
                       r"|ठीक|सुरक्षित|सकत|चाहिए|जा सक", re.I)
MEDICAL_ANSWER_HI = ("यह डॉक्टर से पूछने वाला सवाल है। साफ़ साँस सिर्फ़ हवा के हिसाब से बाहर का समय तय करता है। "
                     "अगर किसी को साँस लेने में तकलीफ़ है, तो तुरंत डॉक्टरी मदद लीजिए।")
CATEGORY_HI = {"Good": "अच्छा", "Satisfactory": "संतोषजनक", "Moderate": "मध्यम", "Poor": "ख़राब",
               "Very Poor": "बहुत ख़राब", "Severe": "गंभीर"}
_DEVANAGARI = re.compile(r"[\u0900-\u097F]")


def _who_hi(p: dict) -> str:
    names = [m["name"] for m in p["people"]]
    return "आपकी" if [n.lower() for n in names] == ["me"] else " और ".join(names) + " की"


MEDICAL_ANSWER = ("That's a question for a doctor. Saaf Saans only plans outdoor time around air quality. "
                  "If someone is struggling to breathe, get medical help now.")


NOW = re.compile(r"\b(now|rn|immediately|straight away|at the moment|abhi)\b|अभी", re.I)
_NAMED_TIMES = [(re.compile(r"\b(noon|midday)\b", re.I), 12 * 60), (re.compile(r"\bmidnight\b|आधी रात", re.I), 24 * 60)]


def _spoken_times(question: str) -> str:
    """'half past 3' -> '3:30', 'quarter to 4' -> '3:45', 'साढ़े 3' -> '3:30'."""
    q = re.sub(r"\bhalf past (\d{1,2})\b", r"\1:30", question, flags=re.I)
    q = re.sub(r"\bquarter past (\d{1,2})\b", r"\1:15", q, flags=re.I)
    q = re.sub(r"\bquarter to (\d{1,2})\b", lambda m: f"{(int(m.group(1)) - 1) or 12}:45", q, flags=re.I)
    return re.sub(r"साढ़े\s*(\d{1,2})", r"\1:30", q)


# The "2.5" and "PM" in "PM2.5" aren't a clock time.
_PM25 = re.compile(r"\bpm\s?2[.,]?5\b|पीएम\s?2[.,]?5", re.I)


def _find_time(question: str) -> int | None:
    question = _spoken_times(_PM25.sub("smog", question))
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
    return next((minutes for pattern, minutes in _NAMED_TIMES if pattern.search(question)), None)


_T2 = r"(\d{1,2}(?:[:.]\d{2})?)\s*(?:बजे\s*)?([ap]\.?m\b\.?)?"
_TWO_TIMES = re.compile(rf"(?:\b(between|from)\s+)?(?<![\d:]){_T2}\s*(to|till|until|-|–|and|or|instead of|rather than|या|और|से|की जगह)\s*(?:at\s+)?{_T2}(?![\d:%])", re.I)


def _two_times(question: str) -> tuple[int, int, bool] | None:
    """'at 3 pm or 6 pm' -> (900, 1080, False); 'between 4 and 6' -> (960, 1080, True). The flag means a range."""
    q = _spoken_times(question)
    for m in _TWO_TIMES.finditer(q):
        if _NOT_A_TIME.match(q, m.end()):
            continue  # "2 or 3 people"
        lead, t1, mer1, word, t2, mer2 = m.groups()
        is_range = bool(lead) or word.lower() in ("to", "till", "until", "-", "–", "से")
        around = " evening" if _LATE.search(q) and not _EARLY.search(q) else " morning" if _EARLY.search(q) else ""
        first = _find_time(f"at {t1} {mer1 or (mer2 if is_range else '') or ''}{around}")
        second = _find_time(f"at {t2} {mer2 or ''}{around}")
        if first is None or second is None:
            continue
        if is_range and second <= first:
            # "4 to 6": both are in the afternoon. "11 am to 1": the end is after noon.
            if not mer2 and second + 720 > first and second + 720 <= 1440:
                second += 720
            else:
                continue
        if word.lower() in ("or", "and", "या", "और") and not mer1 and not mer2 and second < first and second + 720 < 1440:
            second += 720  # "3 or 6" is 3 PM or 6 PM
        if first != second:
            return first, second, is_range
    return None


# Questions in Hindi name people in Devanagari (आरव) while the plan has them in Latin letters (Aarav).
# Both are reduced to their consonants (r-v) so they can be compared.
_DEVA_CONSONANTS = {
    "क": "k", "ख": "k", "ग": "g", "घ": "g", "ङ": "n", "च": "c", "छ": "c", "ज": "j", "झ": "j", "ञ": "n",
    "ट": "t", "ठ": "t", "ड": "d", "ढ": "d", "ण": "n", "त": "t", "थ": "t", "द": "d", "ध": "d", "न": "n",
    "प": "p", "फ": "p", "ब": "b", "भ": "b", "म": "m", "य": "y", "र": "r", "ल": "l", "व": "v",
    "श": "s", "ष": "s", "स": "s", "ह": "h", "क़": "k", "ख़": "k", "ग़": "g", "ज़": "j", "फ़": "p",
    "ड़": "r", "ढ़": "r", "\u093c": "",
}
_DEVA_FINAL_VOWEL = {"ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "े": "e", "ै": "e", "ो": "o", "ौ": "o"}
_LATIN_DIGRAPHS = [("kh", "k"), ("gh", "g"), ("ch", "c"), ("jh", "j"), ("th", "t"), ("dh", "d"), ("ph", "p"),
                   ("bh", "b"), ("sh", "s"), ("f", "p"), ("z", "j"), ("w", "v"), ("q", "k")]
_HI_ME = re.compile(r"मैं|मेरा|मेरी|मेरे|मुझे|हम\b")
_HI_KINDS = {"sport": re.compile(r"खेल|क्रिकेट|फ़?ुटबॉल|मैच|प्रैक्टिस"),
             "exercise": re.compile(r"टहल|सैर|घूम|वॉक|योग|दौड़"),
             "commute": re.compile(r"ऑफ़िस|ऑफिस|दफ़्तर|दफ्तर|बाइक|स्कूटर|काम पर")}


def _latin_key(name: str) -> tuple[str, str]:
    n = name.lower()
    for a, b in _LATIN_DIGRAPHS:
        n = n.replace(a, b)
    n = re.sub(r"y$", "i", n)
    letters = re.sub(r"[^a-z]", "", n)
    last = letters[-1] if letters and letters[-1] in "aeiou" else ""
    return re.sub(r"[aeiou]", "", letters), {"a": "a", "e": "e", "i": "i", "o": "o", "u": "u"}.get(last, "")


def _deva_key(word: str) -> tuple[str, str]:
    skeleton = "".join(_DEVA_CONSONANTS.get(ch, "") for ch in word)
    last = _DEVA_FINAL_VOWEL.get(word[-1], "") if word else ""
    return skeleton, last


def _hindi_name_match(question: str, plans: list[dict]) -> dict | None:
    words = re.findall(r"[\u0900-\u097F]+", question)
    if not words:
        return None
    keys = [_deva_key(w) for w in words]
    hits = []
    for p in plans:
        for m in p["people"]:
            sk, last = _latin_key(m["name"])
            if len(sk) < 2:
                continue
            for wsk, wlast in keys:
                if wsk == sk:
                    hits.append((p, last == wlast))
    if not hits:
        return None
    exact = [p for p, same_ending in hits if same_ending]
    unique = {id(p): p for p in (exact or [p for p, _ in hits])}
    return next(iter(unique.values())) if len(unique) == 1 else None


def _activity_hit(p: dict, question: str) -> bool:
    q = question.lower()
    words = [w for w in re.findall(r"[a-z]+", p["activity"].lower()) if len(w) > 3]
    if any(w in q for w in words):
        return True
    pattern = _HI_KINDS.get(p.get("kind"))
    return bool(pattern and pattern.search(question))


def _find_plan(question: str, plans: list[dict]) -> dict | None:
    q = question.lower()
    named = [p for p in plans
             if any(re.search(rf"\b{re.escape(n)}\b", q) for n in (m["name"].lower() for m in p["people"]) if n and n != "me")]
    if not named:
        found = _hindi_name_match(question, plans)
        if not found:
            found_all = [p for p in plans if _hindi_name_match(question, [p])]
            named = found_all
        else:
            named = [found]
            # The Hindi match picks one plan; keep the person's other plans too.
            ids = {m["name"] for m in found["people"]}
            named += [p for p in plans if p is not found and ids & {m["name"] for m in p["people"]}]
    if named:
        # Someone with two plans ("football" and "cricket"): the activity in the question decides.
        by_activity = [p for p in named if _activity_hit(p, question)]
        if len(by_activity) == 1:
            return by_activity[0]
        if len(named) == 1:
            return named[0]
        return None
    for p in plans:
        words = [w for w in re.findall(r"[a-z]+", p["activity"].lower()) if len(w) > 3]
        if any(w in q for w in words):
            return p
    for kind, pattern in _HI_KINDS.items():
        of_kind = [p for p in plans if p.get("kind") == kind]
        if pattern.search(question) and len(of_kind) == 1:
            return of_kind[0]
    if re.search(r"\b(i|me|my)\b", q) or _HI_ME.search(question):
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


_WHAT_IS_PM = re.compile(r"^\W*(?:what(?:'s|’s| is| does)|explain|define|meaning of)\s+(?:a |the )?pm\s?2[.,]?5(?:\s+mean)?\W*$"
                         r"|^\W*(?:pm|पीएम)\s?2[.,]?5\s*(?:क्या|kya\b)", re.I)
PM25_ANSWER = ("PM2.5 is dust and smoke so fine that it gets deep into the lungs: particles 2.5 microns wide or smaller. "
               "The numbers here are micrograms of it in each cubic metre of air (µg/m³), so lower is cleaner.")
PM25_ANSWER_HI = ("PM2.5 धूल और धुएँ के बहुत बारीक कण हैं, जो साँस के साथ फेफड़ों में गहराई तक जाते हैं। "
                  "यहाँ के अंक बताते हैं कि एक घन मीटर हवा में ये कितने माइक्रोग्राम हैं, इसलिए कम अंक यानी साफ़ हवा।")
_HOW_MUCH = re.compile(r"\bhow much (?:cleaner|less|better)\b", re.I)
_OPEN_QUESTION = re.compile(r"\b(?:eat|drink|food|diet|clothes)\b|\bwhat (?:else )?(?:can|could|should) (?:\w+ ){1,3}do\b|\bhow far\b|\bwhich (?:mask|n95)\b", re.I)
_INSIDE_AIR = re.compile(r"\b(windows?|purifiers?|ventilat\w*|air out|khidki)\b|खिड़की|खिड़कियाँ|खिड़कियां|प्यूरीफायर", re.I)
_WHY_AIR = re.compile(r"\bwhy\b.*\b(air|smog|morning|pollution)\b.*\b(bad|worse|worst|dirty|dirtier|high|higher|poor|polluted)\b", re.I)
WHY_AIR = ("On cold, still winter nights, smoke and dust stay trapped close to the ground, so the early morning is usually bad. "
           "Once the sun warms the ground, the air mixes and the smog thins out, usually in the afternoon.")
WHY_AIR_HI = "ठंडी, शांत रातों में धुआँ और धूल ज़मीन के पास फँस जाते हैं, इसलिए सुबह की हवा अक्सर ख़राब होती है। धूप निकलने पर हवा घुलती है और दोपहर तक धुंध कम हो जाती है।"

# Relations people ask about. A question about Mummy must not be answered with Papa's limit.
_KIN = [("Mummy", r"mummy|mumma|mom|mum|mother|maa|ammi|amma|मम्मी|माँ|मां"), ("Papa", r"papa|dad|daddy|father|pitaji|abbu|पापा|पिताजी"),
        ("Dadi", r"dadi|दादी"), ("Nani", r"nani|नानी"), ("Dada", r"dada|dadaji|दादा|दादाजी"), ("Nana", r"nana|nanaji|नाना|नानाजी"),
        ("Grandma", r"grandma|grandmother|granny"), ("Grandpa", r"grandpa|grandfather")]
_GRAND = {"Grandma": {"Dadi", "Nani"}, "Grandpa": {"Dada", "Nana"}}
_ASKED_NAME = re.compile(r"\b(?:[Cc]an|[Ww]ill|[Ss]hould|[Cc]ould|[Mm]ay)\s+([A-Z][a-z]{2,})\b")
_NOT_NAMES = {"the", "this", "that", "they", "she", "her", "his", "you", "our", "everyone", "everybody", "anyone", "someone", "all",
              "both", "kids", "children", "pollution", "smog", "air", "going", "walking", "playing", "saaf", "nova"}


def _kin_in(text: str) -> set[str]:
    return {name for name, pattern in _KIN if re.search(rf"(?<![\w\u0900-\u097F])(?:{pattern})(?![\w\u0900-\u097F])", text, re.I)}


def _not_in_plan(question: str, plans: list[dict]) -> str | None:
    """Someone the question names who isn't in the plan, when nobody who is in it is named."""
    names = [m["name"] for p in plans for m in p["people"]]
    if any(re.search(rf"\b{re.escape(n.lower())}\b", question.lower()) for n in names if n.lower() != "me") \
            or any(_hindi_name_match(question, [p]) for p in plans):
        return None
    here = set().union(*(_kin_in(n) for n in names)) if names else set()
    for who in sorted(_kin_in(question)):
        same = _GRAND.get(who, set()) | {who} | {g for g, members in _GRAND.items() if who in members}
        if not same & here:
            return who
        return None
    asked = _ASKED_NAME.search(question)
    if asked and asked.group(1).lower() not in _NOT_NAMES and not any(
            asked.group(1).lower() in p["activity"].lower() for p in plans):
        return asked.group(1)
    return None


_DURATION = re.compile(r"(?<!in )(?<!within )\b(\d+(?:\.\d+)?|an?|one|two|three|half an)\s*[- ]?(hours?|hrs?|minutes?|mins?)\b|(\d+(?:\.\d+)?)\s*(घंटे|घंटा|मिनट)", re.I)


def _asked_duration(question: str) -> int | None:
    m = _DURATION.search(question)
    if not m:
        return None
    number, unit = (m.group(1) or m.group(3)).lower(), (m.group(2) or m.group(4)).lower()
    value = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "half an": 0.5}.get(number)
    value = float(number) if value is None else value
    minutes = round(value * (60 if unit.startswith("h") or unit.startswith("घ") else 1))
    return minutes if 5 <= minutes <= 720 else None


def _length_en(minutes: int) -> str:
    h, m = divmod(minutes, 60)
    return " ".join(([f"{h} hour{'s' if h > 1 else ''}"] if h else []) + ([f"{m} minutes"] if m else []))


def _length_hi(minutes: int) -> str:
    h, m = divmod(minutes, 60)
    return " ".join(([f"{h} घंटे"] if h else []) + ([f"{m} मिनट"] if m else []))


def _inside_air(hourly: dict, not_before: int, hi: bool) -> str:
    from voice import time_hi
    day = {h: v for h, v in hourly.items() if 5 <= h <= 21 and v is not None and h * 60 >= not_before}
    if hi:
        out = "साफ़ साँस सिर्फ़ बाहर जाने का समय तय करता है, घर के अंदर की हवा नहीं।"
        return out + (f" बाहर की हवा सबसे साफ़ {time_hi(to_hhmm(min(day, key=day.get) * 60))} रहेगी, PM2.5 लगभग {whole(min(day.values()))}।" if day else "")
    out = "This plan only covers time outdoors, so it can't judge windows or purifiers."
    return out + (f" The outdoor air is cleanest around {clock(to_hhmm(min(day, key=day.get) * 60))}, with PM2.5 about {whole(min(day.values()))} µg/m³." if day else "")


_THANKS = re.compile(r"^\W*(?:thanks?(?: you)?|thank u|thx|ok(?:ay)?|great|nice|dhanyava+d|shukriya|धन्यवाद|शुक्रिया)\b[^\W\d]*(?: [^\W\d]+){0,2}[^\w?]*$", re.I)
_OTHER_DAY = re.compile(r"\b(tomorrow|day after|next week|weekend|yesterday)\b|परसों", re.I)
_WHICH_MASK = re.compile(r"\b(?:which|what (?:kind|type|sort)(?: of)?|what|cloth|surgical|best)\b.{0,15}\bmasks?\b|\bmasks?\b.{0,12}\b(?:buy|enough|work)\b|कौन सा मास्क|कौनसा मास्क", re.I)
_INDOOR_IDEAS = re.compile(r"\bwhat\b.{0,30}\b(?:do|play|try)\b.{0,20}\b(?:indoors?|inside|at home)\b|\bindoor (?:ideas?|activit\w+|exercises?|games?)\b|घर के अंदर क्या|घर में क्या", re.I)
_AQI = re.compile(r"\baqi\b", re.I)
_RAIN = re.compile(r"\b(rain\w*|wind\w*|temperature|cold|fog|weather)\b|बारिश|कोहरा|मौसम", re.I)
_UNTIL_WHEN = re.compile(r"\b(?:until|till) when\b|\bhow (?:long|late)\b|कब तक|\bkab tak\b", re.I)


_SUMMARY = re.compile(r"\b(?:summar\w+|overview|whole plan|full plan|what(?:'s|’s| is) the plan)\b", re.I)
_SHORT_PLAN = re.compile(r"\b(?:(?:give|tell|show|read|repeat)(?: \w+){0,2} (?:the |our |today's )?(?:whole |full )?(?:plan|schedule)|(?:plan|it) in short|short version|recap)\b", re.I)
_WHO_MADE = re.compile(r"\bwho (?:made|built|created|are) (?:you|this|saaf saans)\b|\bare you (?:an? )?(?:ai|bot|robot|human|real)\b|\bwhat are you\b|\bwhich (?:ai|model)\b|तुम कौन हो|आप कौन हैं|किसने बनाया", re.I)
_HOW_BAD = re.compile(r"\b(?:how (?:bad|good|safe|high) is|is|what does|what is)\s+(?:a |an |smog |level |of |at )*(\d{2,3})(?!\s*(?:[ap]\.?\s?m|baje|o'?clock|min|hour|h\b|:|%))\b(?:\s*(?:µg/m³|ug))?(?:\s*(?:bad|good|safe|high|ok|okay|mean|poor))?\s*\??\s*$", re.I)


def _and(names: list[str]) -> str:
    """"Aarav, Papa and Meera"."""
    names = list(dict.fromkeys(names))
    return "".join(names) if len(names) < 2 else ", ".join(names[:-1]) + " and " + names[-1]


def _level(n: int) -> str:
    """What a PM2.5 number means, for "How bad is 91?"."""
    name = category(n)["category"]
    who = ("within the limit for everyone" if n <= 60 else "above our limit of 60 for children, elders and anyone with asthma or a heart condition, or who is pregnant"
           if n <= 120 else "above the limit for everyone")
    mask = " Anyone going out should wear an N95." if n > 90 else ""
    return f"PM2.5 of {n} is {name} on India's CPCB scale, and {who}.{mask}"


_TOGETHER = re.compile(r"\btogether\b|\bsaath\b|एक साथ|साथ में", re.I)


def _together(plans: list[dict], hi: bool) -> str | None:
    """"Can Papa and Aarav go together?": the cleanest start that is within everyone's limit."""
    from voice import time_hi
    shared = None
    for p in plans:
        fits = {o["start"]: o["avg_pm2_5"] for o in p.get("all_options", []) if o["verdict"] != "unsafe"}
        shared = fits if shared is None else {t: max(pm, fits[t]) for t, pm in shared.items() if t in fits}
    names = list(dict.fromkeys("you" if m["name"].lower() == "me" else m["name"] for p in plans for m in p["people"]))
    if not shared:
        return "ऐसा कोई समय नहीं है जो सबकी सीमा के अंदर हो।" if hi else f"No start time is within the limit for {' and '.join(names)} at once."
    best = min(shared, key=shared.get)
    if hi:
        return f"हाँ, {time_hi(best)}। PM2.5 लगभग {whole(shared[best])} रहने का अनुमान है, जो सबकी सीमा के अंदर है।"
    return f"Yes, at {clock(best)}. PM2.5 is forecast at about {whole(shared[best])} µg/m³, within the limit for {' and '.join(names)}."


def _common_question(question: str, planned: dict, plans: list[dict], final: dict, hourly: dict, hi: bool) -> str | None:
    """Everyday questions the AI used to be asked and mostly had its answer rejected for."""
    from voice import time_hi
    if _THANKS.search(question):
        return "ख़ुशी हुई! किसी भी समय के बारे में पूछिए।" if hi else "You're welcome. Ask me about any time in this plan."
    if _WHICH_MASK.search(question):
        return ("N95 या FFP2 मास्क पहनिए, जो चेहरे पर ठीक से बैठे। कपड़े और सर्जिकल मास्क PM2.5 को ठीक से नहीं रोकते।" if hi else
                "An N95 or FFP2 that sits tight on the face. Cloth and surgical masks let most fine smoke through. "
                "Adult N95s often don't seal on a child, so for children a cleaner time matters more than a mask.")
    if _INDOOR_IDEAS.search(question):
        return ("हल्का योग, स्ट्रेचिंग या घर में ही टहलना। खिड़कियाँ बंद रखिए।" if hi else
                "Walking laps at home, gentle yoga or stretching all work, or catching practice for a child. "
                "Keep the windows shut while the smog is high.")
    if _WHO_MADE.search(question):
        return ("मैं साफ़ साँस हूँ। मुझे Winter Hacks 2026 के लिए टीम Frostbyte ने बनाया है। नियम और पूर्वानुमान जवाब तय करते हैं, और बाक़ी सवालों में Amazon Nova Pro मदद करता है।" if hi else
                "I'm Saaf Saans, built by team Frostbyte for Winter Hacks 2026. Fixed rules and the forecast answer questions about times, and Amazon Nova Pro on Bedrock helps with the rest.")
    level = _HOW_BAD.search(question)
    if level and int(level.group(1)) >= 25 and not hi:
        return _level(int(level.group(1)))
    if _SUMMARY.search(question) or _SHORT_PLAN.search(question):
        parts = []
        for p in plans:
            f = final.get(p["id"], {})
            if not f.get("suggested_start"):
                continue
            who = " and ".join("you" if m["name"].lower() == "me" else m["name"] for m in p["people"])
            how = {"indoor_swap": "indoors", "mask": f"{clock(f['suggested_start'])}, with an N95"}.get(f.get("status"), clock(f["suggested_start"]))
            parts.append(f"{p['activity']} ({who}): {how}" + (", as usual" if f.get("status") == "kept" else "") + ".")
        if parts:
            return " ".join(parts)
    if _TOGETHER.search(question):
        named = [p for p in plans if any(re.search(rf"\b{re.escape(m['name'].lower())}\b", question.lower()) for m in p["people"])]
        named = named or plans
        if len(named) > 1 and _find_time(question) is None:
            return _together(named, hi)
    if _UNTIL_WHEN.search(question):
        plan = _find_plan(question, plans)
        start = final.get(plan["id"], {}).get("suggested_start") if plan else None
        if start and final[plan["id"]].get("status") != "indoor_swap":
            limit, t, last = plan["limits"]["limit"], to_minutes(start), None
            while t + 15 <= 22 * 60:
                pm = avg_exposure(hourly, t, 15)
                if pm is None or pm > limit:
                    break
                t, last = t + 15, t + 15
            if last:
                who = " and ".join("you" if m["name"].lower() == "me" else m["name"] for m in plan["people"])
                return (f"{time_hi(start)} से {time_hi(to_hhmm(last))} तक PM2.5 सीमा ({limit}) के अंदर रहने का अनुमान है।" if hi else
                        f"Starting at {clock(start)}, PM2.5 is forecast to stay within the limit of {limit} for {who} until about {clock(to_hhmm(last))}.")
    if _find_time(question) is None and _OTHER_DAY.search(question):
        return "यह योजना सिर्फ़ एक दिन की है। दूसरे दिन के लिए \"योजना बदलिए\" से दिन चुनिए।" if hi else \
            "This plan covers one day. To check another, tap Edit plans and choose the day."
    if _AQI.search(question) and _find_time(question) is None:
        day = {h: v for h, v in hourly.items() if 5 <= h <= 21}
        low, high = min(day, key=day.get), max(day, key=day.get)
        return (f"Saaf Saans uses PM2.5, the main part of India's AQI in winter, rather than the AQI number. Between 5 AM and 9 PM it goes from about "
                f"{whole(day[low])} µg/m³ ({category(day[low])['category']}) around {clock(to_hhmm(low * 60))} to {whole(day[high])} ({category(day[high])['category']}) around {clock(to_hhmm(high * 60))}.")
    if _RAIN.search(question) and _find_time(question) is None and not _SAFETY_Q.search(question):
        return "साफ़ साँस सिर्फ़ PM2.5 देखता है, मौसम नहीं।" if hi else \
            "This plan only looks at PM2.5, not the weather. Rain and wind often clear the smog, so plan again if the day changes."
    if _HOW_MUCH.search(question) and not _find_plan(question, plans):
        parts = []
        for p in plans:
            f, usual = final.get(p["id"], {}), p.get("usual")
            if usual and f.get("status") in ("moved", "mask") and f.get("avg_pm2_5") and f["avg_pm2_5"] < usual["avg_pm2_5"]:
                parts.append(f"{p['activity']}: about {round(100 * (usual['avg_pm2_5'] - f['avg_pm2_5']) / usual['avg_pm2_5'])}% cleaner "
                             f"({whole(usual['avg_pm2_5'])} to {whole(f['avg_pm2_5'])} µg/m³).")
        return " ".join(parts) or None
    return None


_THE_AIR = re.compile(r"\b(air|smog|pollution|aqi|hawa)\b|\bpm\s?2[.,]?5\b|हवा|धुंध|प्रदूषण", re.I)


def _air_at(question: str, hourly: dict) -> str | None:
    """"What is PM2.5 at 5 PM?" with several plans: no one's limit was asked about, so just the forecast."""
    at = _find_time(question)
    pm = avg_exposure(hourly, at, 60) if at is not None and at < 24 * 60 else None
    if pm is None or not _THE_AIR.search(question):
        return None
    if _DEVANAGARI.search(question):
        from voice import time_hi
        return f"{time_hi(to_hhmm(at))} के बाद के एक घंटे में PM2.5 लगभग {whole(pm)} रहने का अनुमान है ({CATEGORY_HI[category(pm)['category']]})।"
    return f"In the hour from {clock(to_hhmm(at))}, PM2.5 is forecast at about {whole(pm)} µg/m³ ({category(pm)['category']})."


def _also_asked(question: str, plans: list[dict]) -> str:
    """"Should Dadi come with Papa at 3?": the answer is Papa's, so say it isn't Dadi's."""
    here = set().union(*(_kin_in(m["name"]) for p in plans for m in p["people"])) if plans else set()
    missing = sorted(w for w in _kin_in(question) if w not in here and not (_GRAND.get(w, set()) & here) and not any(w in g and n in here for n, g in _GRAND.items()))
    if not missing:
        return ""
    if _DEVANAGARI.search(question):
        return f" {missing[0]} इस योजना में नहीं हैं, इसलिए यह जवाब उनके लिए नहीं है।"
    return f" {missing[0]} isn't in this plan, so this doesn't cover {missing[0]}."


def _who(p: dict) -> str:
    names = [m["name"] for m in p["people"]]
    if [n.lower() for n in names] == ["me"]:
        return "your"
    return " and ".join(names) + "'s"


def rules_answer(question: str, planned: dict, hourly: dict, final_plans: list[dict], not_before: int = 0) -> str | None:
    """not_before: minutes after midnight when planning for today (earlier times have passed)."""
    answer = _rules_answer(question, planned, hourly, final_plans, not_before) or _air_at(question, hourly)
    if answer and answer not in (MEDICAL_ANSWER, MEDICAL_ANSWER_HI) and "isn't in this plan" not in answer and "में नहीं हैं" not in answer:
        answer += _also_asked(question, [p for p in planned["plans"] if "error" not in p])
    return answer


def _rules_answer(question: str, planned: dict, hourly: dict, final_plans: list[dict], not_before: int = 0) -> str | None:
    if _WHAT_IS_PM.search(question):
        return PM25_ANSWER_HI if _DEVANAGARI.search(question) else PM25_ANSWER
    question = _PM25.sub("smog", question)
    hi = bool(_DEVANAGARI.search(question))  # a question in Hindi gets its answer in Hindi
    if _MEDICAL.search(question) or _MEDICAL_HI.search(question) or _BREATHING.search(question):
        return MEDICAL_ANSWER_HI if hi else MEDICAL_ANSWER
    from voice import time_hi
    plans = [p for p in planned["plans"] if "error" not in p]
    final = {p.get("id"): p for p in final_plans if isinstance(p, dict)}
    if _INSIDE_AIR.search(question):
        return _inside_air(hourly, not_before, hi)
    if _WHY_AIR.search(question):
        return WHY_AIR_HI if hi else WHY_AIR
    common = _common_question(question, planned, plans, final, hourly, hi)
    if common:
        return common
    stranger = _not_in_plan(question, plans) if plans else None
    if stranger:
        names = " और ".join(dict.fromkeys(m["name"] for p in plans for m in p["people"])) if hi else \
            _and(["you" if m["name"].lower() == "me" else m["name"] for p in plans for m in p["people"]])
        if hi:
            return f"{stranger} इस योजना में नहीं हैं। यह योजना इनके लिए है: {names}। \"योजना बदलिए\" से उन्हें जोड़िए, क्योंकि हर किसी की सीमा अलग होती है।"
        return f"{stranger} isn't in this plan, which covers {names}. Add them with Edit plans first, because each person's limit is different."
    if _OPEN_QUESTION.search(question):
        return None  # "What can Papa do indoors?": not about a time, so the AI may answer (and is checked)
    when = _find_time(question)
    plan = _find_plan(question, plans)
    asked = _asked_duration(question)
    if plan and asked:
        # "for 2 hours": check the whole time asked about, not the plan's usual length.
        plan = {**plan, "duration_min": asked}
        if when is None and not any(x[0].search(question) for x in PERIODS) and not NOW.search(question):
            start = final.get(plan["id"], {}).get("suggested_start")
            when = to_minutes(start) if start else None

    if _OTHER_TIMES.search(question) and plan:
        return _other_times(plan, final.get(plan["id"], {}), when, hi)

    two = _two_times(question)
    if two and plan:
        first, second, is_range = two
        if is_range:
            span = (None, first / 60, max(second, first + plan["duration_min"]) / 60,
                    f"between {clock(to_hhmm(first))} and {clock(to_hhmm(second))}",
                    f"{time_hi(to_hhmm(first))} से {time_hi(to_hhmm(second))} के बीच")
            return _period_answer(plan, span, hourly, final.get(plan["id"], {}), not_before, hi)
        return _each_time(plan, (first, second), hourly, not_before, hi)

    if not plan and _SAFETY_Q.search(question) and not _CLEANEST.search(question):
        group = _group_answer(question, plans, when, hourly, not_before, hi)
        if group:
            return group

    if plan and when is None and NOW.search(question):
        if not_before:
            when = not_before  # planning for today: "now" is the next quarter hour
        else:
            f = final.get(plan["id"], {})
            line = _plan_line(plan, f, f.get("suggested_start") or plan["default"]["start"],
                              f.get("avg_pm2_5") or plan["default"]["avg_pm2_5"], hi, lead=True)
            first = "यह योजना आज की नहीं है, इसलिए मैं अभी की हवा नहीं बता सकता। " if hi else \
                "This plan is for another day, so it can't say what the air is like right now. "
            return first + line

    if when is not None and plan:
        chosen = final.get(plan["id"], {})
        best_start = chosen.get("suggested_start") or plan["default"]["start"]
        best_pm = chosen.get("avg_pm2_5") or plan["default"]["avg_pm2_5"]
        if not_before and when < not_before:
            if hi:
                return (f"{time_hi(to_hhmm(when))} का समय निकल चुका है। {_who_hi(plan)} {plan['activity']} के लिए "
                        f"अब सबसे अच्छा समय {time_hi(best_start)} है, PM2.5 लगभग {whole(best_pm)}।")
            return (f"{clock(to_hhmm(when))} has already passed today. The best time left for "
                    f"{_who(plan)} {plan['activity'].lower()} is {clock(best_start)}, at about {whole(best_pm)} µg/m³.")
        busy = [(to_minutes(a), to_minutes(z)) for a, z in plan.get("busy", [])]
        if clashes(when, plan["duration_min"], busy):
            if hi:
                return (f"{time_hi(to_hhmm(when))} नहीं, यह नोट से टकराता है: \"{plan['note']}\"। "
                        f"{time_hi(best_start)} ठीक रहेगा, PM2.5 लगभग {whole(best_pm)}।")
            return (f"Not at {clock(to_hhmm(when))}: it clashes with the note \"{plan['note']}\". "
                    f"{clock(best_start)} fits, at about {whole(best_pm)} µg/m³.")
        pm = avg_exposure(hourly, when, plan["duration_min"])
        if pm is None:
            if hi:
                return f"{time_hi(to_hhmm(when))} का पूर्वानुमान नहीं है। दिन का कोई समय पूछिए।"
            return f"There's no forecast for {clock(to_hhmm(when))}. Try a time during the day."
        cat = category(pm)["category"]
        v = verdict(pm, plan["limits"])
        at = clock(to_hhmm(when)) + (f" for {_length_en(asked)}" if asked else "")
        limit = plan["limits"]["limit"]
        if hi:
            at_hi, best_hi, cat_hi = time_hi(to_hhmm(when)) + (f" से {_length_hi(asked)} तक" if asked else ""), time_hi(best_start), CATEGORY_HI.get(cat, cat)
            if v == "unsafe":
                return (f"बेहतर है नहीं। {at_hi} PM2.5 {_over_hi(pm, limit)} रहने का अनुमान है ({cat_hi}), जो "
                        f"{_who_hi(plan)} सीमा {limit} से ज़्यादा है। " + _plan_line(plan, chosen, best_start, best_pm, True))
            tail_hi = "" if abs(pm - best_pm) < 3 or best_pm > limit else f" {best_hi} हवा और साफ़ है, लगभग {whole(best_pm)}।"
            return (f"हाँ। {at_hi} PM2.5 लगभग {whole(pm)} रहने का अनुमान है ({cat_hi}), जो {_who_hi(plan)} "
                    f"सीमा {limit} के अंदर है।" + tail_hi + _mask_hi(pm) + _outside_window(plan, chosen, when, True))
        if v == "unsafe":
            return (f"Better not. At {at} PM2.5 is forecast at {_over_en(pm, limit)} µg/m³, which is {cat} and above "
                    f"{_who(plan)} limit of {limit}. " + _plan_line(plan, chosen, best_start, best_pm, False))
        tail = "" if abs(pm - best_pm) < 3 or best_pm > limit else f" {clock(best_start)} is still cleaner, at about {whole(best_pm)}."
        return (f"Yes. At {at} PM2.5 is forecast at about {whole(pm)} µg/m³ ({cat}), within {_who(plan)} limit of {limit}."
                + tail + _mask_en(pm) + _outside_window(plan, chosen, when, False))

    if plan and when is None:
        period = next((x for x in PERIODS if x[0].search(question)), None)
        if period:
            return _period_answer(plan, period, hourly, final.get(plan["id"], {}), not_before, hi)

    chosen = final.get(plan["id"], {}) if plan else {}
    if plan and when is None and _MASK.search(question) and chosen.get("suggested_start") and chosen.get("avg_pm2_5"):
        at, pm, limit = clock(chosen["suggested_start"]), chosen["avg_pm2_5"], plan["limits"]["limit"]
        air = f"At {at} PM2.5 is forecast at about {whole(pm)} µg/m³ ({category(pm)['category']})"
        if hi:
            air_hi = f"{time_hi(chosen['suggested_start'])} PM2.5 लगभग {whole(pm)} रहने का अनुमान है ({CATEGORY_HI.get(category(pm)['category'])})"
            if chosen.get("status") == "indoor_swap":
                return f"योजना {plan['activity']} घर के अंदर करने की है, क्योंकि बाहर कोई समय {_who_hi(plan)} सीमा {limit} के अंदर नहीं है।"
            if chosen.get("status") == "mask" or pm > limit:
                return f"N95 मास्क पहनिए। {air_hi}।"
            return (f"{air_hi}, जो {_who_hi(plan)} सीमा {limit} के अंदर है, इसलिए मास्क ज़रूरी नहीं। "
                    "फिर भी N95 से धुआँ कम पहुँचता है, और डॉक्टर ने कहा हो तो वही मानिए।")
        if chosen.get("status") == "indoor_swap":
            return f"The plan is to do {plan['activity'].lower()} indoors, because no outdoor time in its window is within {_who(plan)} limit of {limit}."
        if chosen.get("status") == "mask" or pm > limit:
            return f"Wear an N95. {air}."
        return (f"{air}, within {_who(plan)} limit of {limit}, so the plan doesn't need a mask. "
                "An N95 still cuts exposure, and if a doctor has advised one, follow that.")

    if plan and when is None and _ABOUT_PLAN.search(question) and (_HOW_MUCH.search(question) or not _CLEANEST.search(question)) and final.get(plan["id"], {}).get("reason"):
        # "Why was cricket moved?", "What about Papa?": the plan's own checked reason answers it.
        reason = HHMM.sub(lambda m: clock(m.group(0)), final[plan["id"]]["reason"])
        usual, now = plan.get("usual"), final[plan["id"]].get("avg_pm2_5")
        if _HOW_MUCH.search(question) and usual and now and now < usual["avg_pm2_5"]:
            drop = round(100 * (usual["avg_pm2_5"] - now) / usual["avg_pm2_5"])
            return f"About {drop}% cleaner: PM2.5 goes from about {whole(usual['avg_pm2_5'])} to {whole(now)} µg/m³."
        return reason

    if plan and when is None and _SAFETY_Q.search(question) and not _CLEANEST.search(question) and final.get(plan["id"]):
        # "Will Aarav be okay?", "Can Papa go out today?": answer from the checked plan, not the AI.
        f = final[plan["id"]]
        if f.get("suggested_start") and isinstance(f.get("avg_pm2_5"), (int, float)):
            return _plan_line(plan, f, f["suggested_start"], f["avg_pm2_5"], hi, lead=True)

    if _CLEANEST.search(question):
        day = {h: v for h, v in hourly.items() if 5 <= h <= 21 and v is not None and h * 60 >= not_before}
        if not day:
            return None
        h = min(day, key=day.get)
        if hi:
            left_hi = "आज बाकी दिन में " if not_before else "दिन में "
            answer = (f"{left_hi}सबसे साफ़ हवा लगभग {time_hi(to_hhmm(h * 60))} रहेगी, PM2.5 लगभग {whole(day[h])} "
                      f"({CATEGORY_HI.get(category(day[h])['category'])})।")
            if plan and final.get(plan["id"], {}).get("status") == "indoor_swap":
                answer += f" {plan['activity']} के लिए योजना घर के अंदर की है।"
            elif plan and final.get(plan["id"], {}).get("suggested_start"):
                answer += f" {plan['activity']} के लिए योजना {time_hi(final[plan['id']]['suggested_start'])} की है।"
            return answer
        left = " left today" if not_before else ""
        answer = (f"The cleanest hour{left} is around {clock(to_hhmm(h * 60))}, with PM2.5 about {whole(day[h])} µg/m³ "
                  f"({category(day[h])['category']}).")
        if plan and final.get(plan["id"], {}).get("status") == "indoor_swap":
            answer += f" The plan is still to do {plan['activity'].lower()} indoors."
        elif plan and final.get(plan["id"], {}).get("suggested_start"):
            answer += f" For {plan['activity'].lower()}, the plan suggests {clock(final[plan['id']]['suggested_start'])}."
        return answer
    return None


_OTHER_TIMES = re.compile(r"\bwhat else\b|\b(?:another|other|different|alternative) (?:time|slot|option)s?\b"
                          r"|^(?!.*\bwhy\b).*\b(?:can(?:'|’)?t|cannot|won(?:'|’)?t) (?:go|walk|play|run|make|do)\b|कोई और समय|दूसरा समय", re.I)


def _other_times(plan: dict, chosen: dict, when: int | None, hi: bool) -> str:
    """'Papa can't go at 3, what else?': the next cleanest safe times from the plan's own list."""
    from voice import time_hi
    # Told which time doesn't work, offer the rest, the planned one included.
    skip = {when if when is not None else to_minutes(chosen["suggested_start"]) if chosen.get("suggested_start") else None}
    picked: list[dict] = []
    for o in sorted(plan.get("all_options", []), key=lambda o: o["avg_pm2_5"]):
        if o["verdict"] != "unsafe" and to_minutes(o["start"]) not in skip and len(picked) < 3:
            picked.append(o)
    limit = plan["limits"]["limit"]
    if not picked:
        if hi:
            return f"{plan['activity']} के लिए {_who_hi(plan)} सीमा {limit} के अंदर कोई और समय नहीं है।"
        return f"No other time that fits this plan is within {_who(plan)} limit of {limit}. If the planned time doesn't work, do {plan['activity'].lower()} indoors."
    if hi:
        return (f"{plan['activity']} के लिए और समय, {_who_hi(plan)} सीमा {limit} के अंदर: "
                + ", ".join(f"{time_hi(o['start'])} (PM2.5 लगभग {whole(o['avg_pm2_5'])})" for o in picked) + "।")
    return (f"Other times within {_who(plan)} limit of {limit}: "
            + ", ".join(f"{clock(o['start'])} (about {whole(o['avg_pm2_5'])} µg/m³)" for o in picked) + ".")


def _each_time(plan: dict, times, hourly: dict, not_before: int, hi: bool) -> str:
    """'At 3 PM or 6 PM?': a verdict for each, so a "yes" to one can't be read as a yes to both."""
    from voice import time_hi
    busy = [(to_minutes(a), to_minutes(z)) for a, z in plan.get("busy", [])]
    limit, parts = plan["limits"]["limit"], []
    for t in times:
        at = time_hi(to_hhmm(t)) if hi else clock(to_hhmm(t))
        pm = avg_exposure(hourly, t, plan["duration_min"])
        if not_before and t < not_before:
            parts.append(f"{at}: समय निकल चुका है।" if hi else f"{at}: already passed.")
        elif clashes(t, plan["duration_min"], busy):
            parts.append(f"{at}: नोट से टकराता है।" if hi else f"{at}: clashes with the note.")
        elif pm is None:
            parts.append(f"{at}: पूर्वानुमान नहीं है।" if hi else f"{at}: no forecast.")
        elif hi:
            parts.append(f"{at}: PM2.5 {_over_hi(pm, limit)}, {_who_hi(plan)} सीमा {limit} " + ("के अंदर।" + _mask_hi(pm) if pm <= limit else "से ज़्यादा, बेहतर है नहीं।"))
        else:
            parts.append(f"{at}: {_over_en(pm, limit)} µg/m³, " + (f"within {_who(plan)} limit of {limit}." + _mask_en(pm) if pm <= limit
                                                                        else f"above {_who(plan)} limit of {limit}, so better not."))
    return " ".join(parts)


def _group_answer(question: str, plans: list[dict], when: int | None, hourly: dict, not_before: int, hi: bool) -> str | None:
    """Several people, or nobody named ("Is it safe to go out now?"): one hour's air against each person's limit."""
    from rules import PERSON_TYPES
    from voice import time_hi
    q = question.lower()
    people = {m["name"]: m for p in plans for m in p["people"]}
    named = {n: m for n, m in people.items() if n.lower() != "me" and re.search(rf"\b{re.escape(n.lower())}\b", q)}
    people = named or people
    if not people:
        return None
    period = next((x for x in PERIODS if x[0].search(question)), None)
    if when is not None:
        starts = [when]
    elif NOW.search(question):
        if not not_before:
            return ("यह योजना आज की नहीं है, इसलिए मैं अभी की हवा नहीं बता सकता।" if hi else
                    "This plan is for another day, so it can't say what the air is like right now.")
        starts = [not_before]
    elif period:
        starts = list(range(period[1] * 60, (period[2] - 1) * 60 + 1, 60))
    else:
        return None
    scored = [(avg_exposure(hourly, t, 60), t) for t in starts if t >= not_before]
    scored = [x for x in scored if x[0] is not None]
    if not scored:
        return "इस समय का पूर्वानुमान नहीं है, या यह निकल चुका है।" if hi else "That time has passed, or there's no forecast for it."
    pm, at = max(scored)  # judge a whole evening by its worst hour
    inside, above = [], []
    for name, m in people.items():
        limit = PERSON_TYPES[m["type"]]["limit"]
        shown = ("आप" if hi else "you") if name.lower() == "me" else name
        (inside if pm <= limit else above).append(f"{shown} ({limit})")
    cat = category(pm)["category"]
    clash = [p for p in plans if p.get("busy") and any(m["name"] in people for m in p["people"])
             and clashes(at, 60, [(to_minutes(a), to_minutes(z)) for a, z in p["busy"]])]
    if hi:
        out = f"{time_hi(to_hhmm(at))} PM2.5 लगभग {whole(pm)} ({CATEGORY_HI.get(cat, cat)}) " + ("तक पहुँचता है।" if len(scored) > 1 else "रहने का अनुमान है।")
        out += f" सीमा से ज़्यादा: {', '.join(above)}।" if above else ""
        out += f" सीमा के अंदर: {', '.join(inside)}।" if inside else ""
        out += "".join(f" नोट का ध्यान रखिए: \"{p['note']}\"।" for p in clash)
        return out + (_mask_hi(pm) if inside else "")
    out = (f"At its worst, around {clock(to_hhmm(at))}, PM2.5 is" if len(scored) > 1 else f"At {clock(to_hhmm(at))} PM2.5 is") \
        + f" forecast at about {whole(pm)} µg/m³ ({cat})."
    out += f" Above the limit for {', '.join(above)}." if above else ""
    out += f" Within the limit for {', '.join(inside)}." if inside else ""
    out += "".join(f" It also clashes with the note \"{p['note']}\"." for p in clash)
    return out + (f" PM2.5 is above {MASK_ABOVE}, so anyone within their limit should wear an N95." if inside and pm > MASK_ABOVE else "")


def _over_en(pm: float, limit: int) -> str:
    """60.3 against a limit of 60 is "just over 60", not "about 60, above the limit of 60"."""
    return f"just over {limit}" if pm > limit >= whole(pm) else f"about {whole(pm)}"


def _over_hi(pm: float, limit: int) -> str:
    return f"{limit} से थोड़ा ज़्यादा" if pm > limit >= whole(pm) else f"लगभग {whole(pm)}"


def _mask_en(pm: float) -> str:
    return f" PM2.5 is above {MASK_ABOVE}, so wear an N95." if pm > MASK_ABOVE else ""


def _mask_hi(pm: float) -> str:
    return f" PM2.5 {MASK_ABOVE} से ऊपर है, इसलिए N95 मास्क पहनिए।" if pm > MASK_ABOVE else ""


def _window(plan: dict) -> tuple[str, str]:
    w = plan.get("window") or {}
    return w.get("earliest", "05:00"), w.get("latest", "21:00")


def _outside_window(plan: dict, chosen: dict, when: int, hi: bool) -> str:
    """The plan says indoors but the asked time is fine: that can only be a time the plan wasn't allowed to use."""
    a, z = _window(plan)
    if chosen.get("status") != "indoor_swap" or to_minutes(a) <= when <= to_minutes(z) - plan["duration_min"]:
        return ""
    if hi:
        return " यह समय योजना की तय सीमा से बाहर है, इसलिए योजना में समय बदलकर फिर से बनाइए।"
    return f" That's outside the {clock(a)} to {clock(z)} window you set, so widen it and plan again."


def _plan_line(plan: dict, chosen: dict, start: str, pm: float, hi: bool, lead: bool = False) -> str:
    """What the checked plan says, so the chat never contradicts it on a bad day."""
    from voice import time_hi
    status = chosen.get("status") or plan["default"]["status"]
    limit = plan["limits"]["limit"]
    act = plan["activity"]
    if status == "indoor_swap" or (status != "mask" and pm > limit):
        if hi:
            return (f"इस योजना के समय में {_who_hi(plan)} सीमा {limit} के अंदर बाहर का कोई समय नहीं है, सबसे साफ़ समय भी लगभग {whole(pm)} है। "
                    f"{act} घर के अंदर कीजिए।")
        a, z = _window(plan)
        return (f"No time that fits this plan ({clock(a)} to {clock(z)}) is within {_who(plan)} limit of {limit}: even the cleanest is about {whole(pm)} µg/m³. "
                f"The plan is to do {act.lower()} indoors.")
    if status == "mask":
        if hi:
            return f"योजना {act} {time_hi(start)} की है, PM2.5 लगभग {whole(pm)}। N95 मास्क ज़रूर पहनिए।"
        return f"The plan is {act.lower()} at {clock(start)}, at about {whole(pm)} µg/m³, with an N95 mask."
    cat = category(pm)["category"]
    if hi:
        first = f"योजना {act} {time_hi(start)} की है। " if lead else ""
        return (f"{first}{time_hi(start)} PM2.5 लगभग {whole(pm)} रहने का अनुमान है ({CATEGORY_HI.get(cat, cat)}), "
                f"जो {_who_hi(plan)} सीमा {limit} के अंदर है।" + _mask_hi(pm))
    if lead:
        # No "Yes" here: the question may be about something the rules didn't recognise.
        return (f"The plan is {act.lower()} at {clock(start)}. PM2.5 is forecast at about {whole(pm)} µg/m³ then ({cat}), "
                f"within {_who(plan)} limit of {limit}." + _mask_en(pm))
    return f"{clock(start)} is the better time, at about {whole(pm)} µg/m³." + _mask_en(pm)


def _period_answer(plan: dict, period, hourly: dict, chosen: dict, not_before: int, hi: bool) -> str:
    """'Will Aarav be okay in the evening?': check every start in that part of the day with the rules."""
    from voice import time_hi
    _, first, last, en_name, hi_name = period
    dur = plan["duration_min"]
    busy = [(to_minutes(a), to_minutes(z)) for a, z in plan.get("busy", [])]
    scored = []
    for start in range(round(first * 60), round(last * 60) - dur + 1, 30):
        if start < not_before or clashes(start, dur, busy):
            continue
        pm = avg_exposure(hourly, start, dur)
        if pm is not None:
            scored.append((pm, start))
    limit = plan["limits"]["limit"]
    if not scored and busy and any(clashes(t, dur, busy) for t in range(round(first * 60), round(last * 60) - dur + 1, 30)):
        if hi:
            return f"नहीं, {hi_name} का समय नोट से टकराता है: \"{plan['note']}\"।"
        return f"Not {en_name}: it clashes with the note \"{plan['note']}\"."
    if not scored:
        if hi:
            return f"{hi_name} {plan['activity']} के लिए कोई समय नहीं बचा या पूर्वानुमान नहीं है।"
        return f"There's no time left {en_name} for {plan['activity'].lower()}, or no forecast for it."
    low, high = min(scored)[0], max(scored)[0]
    best_pm, best_start = min(scored)
    span_en = f"about {whole(low)}" if whole(low) == whole(high) else f"about {whole(low)} to {whole(high)}"
    span_hi = f"लगभग {whole(low)}" if whole(low) == whole(high) else f"लगभग {whole(low)} से {whole(high)}"
    if best_pm > limit:
        if hi:
            return (f"नहीं। {hi_name} PM2.5 {span_hi} रहने का अनुमान है ({CATEGORY_HI.get(category(low)['category'])} या ज़्यादा), "
                    f"जो {_who_hi(plan)} सीमा {limit} से ज़्यादा है। "
                    + _plan_line(plan, chosen, chosen.get("suggested_start") or plan["default"]["start"],
                                 chosen.get("avg_pm2_5") or plan["default"]["avg_pm2_5"], True))
        return (f"No. {en_name[0].upper() + en_name[1:]} PM2.5 is forecast at {span_en} µg/m³ "
                f"({category(low)['category']} or worse), above {_who(plan)} limit of {limit}. "
                + _plan_line(plan, chosen, chosen.get("suggested_start") or plan["default"]["start"],
                             chosen.get("avg_pm2_5") or plan["default"]["avg_pm2_5"], False))
    cat = category(best_pm)["category"]
    worst_pm, worst_start = max(scored)
    if worst_pm > limit:  # only part of it is fine: say which part, and how bad the rest gets
        safe = sorted(s for pm, s in scored if pm <= limit)
        together = len(safe) > 1 and safe[-1] - safe[0] == 30 * (len(safe) - 1)
        worst_cat = category(worst_pm)["category"]
        if hi:
            part = (f"{time_hi(to_hhmm(safe[0]))} से {time_hi(to_hhmm(safe[-1]))} के बीच शुरू करें तो ही" if together
                    else f"सिर्फ़ {time_hi(to_hhmm(best_start))} के आसपास")
            return (f"{part}। तब PM2.5 लगभग {whole(best_pm)} रहेगा, जो {_who_hi(plan)} सीमा {limit} के अंदर है। "
                    f"{time_hi(to_hhmm(worst_start))} यह लगभग {whole(worst_pm)} ({CATEGORY_HI.get(worst_cat, worst_cat)}) हो जाता है, "
                    f"जो सीमा से ज़्यादा है।" + _mask_hi(best_pm))
        part = (f"Only if it starts between {clock(to_hhmm(safe[0]))} and {clock(to_hhmm(safe[-1]))}" if together
                else f"Only around {clock(to_hhmm(best_start))}")
        return (f"{part}. PM2.5 is about {whole(best_pm)} µg/m³ at {clock(to_hhmm(best_start))}, within {_who(plan)} limit of {limit}, "
                f"but about {whole(worst_pm)} ({worst_cat}) at {clock(to_hhmm(worst_start))}, which is above it." + _mask_en(best_pm))
    if hi:
        return (f"{hi_name} सबसे साफ़ समय {time_hi(to_hhmm(best_start))} है, PM2.5 लगभग {whole(best_pm)} "
                f"({CATEGORY_HI.get(cat, cat)}), जो {_who_hi(plan)} सीमा {limit} के अंदर है।" + _mask_hi(best_pm))
    return (f"{en_name[0].upper() + en_name[1:]} the cleanest start is {clock(to_hhmm(best_start))}, at about "
            f"{whole(best_pm)} µg/m³ ({cat}), within {_who(plan)} limit of {limit}." + _mask_en(best_pm))

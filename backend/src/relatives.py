"""People a question mentions who may not be in the plan: "my grandma", "मेरी माँ", "can Rohan go".

Every answer uses the limit of the person it is about. If the app guessed, an elder could be told
a time is fine because it is within a healthy adult's limit. So a relative is matched to a name in
the plan only when that is certain ("my father" is Papa), and otherwise the app asks who it is.
"""
import re

_GROUPS = {
    "father": "father dad daddy papa baba abbu abba pitaji पापा पिता पिताजी बाबा अब्बू",
    "mother": "mother mom mum mummy mommy maa ma amma ammi मम्मी माँ मां अम्मा अम्मी माता माताजी",
    # Dadi and Nani are two different grandmothers, so one never stands in for the other.
    "grandmother": "grandmother grandma granny grandmom",
    "dadi": "dadi दादी",
    "nani": "nani नानी",
    "grandfather": "grandfather grandpa granddad grandad",
    "dada": "dada दादा",
    "nana": "nana नाना",
    "wife": "wife पत्नी बीवी",
    "husband": "husband पति",
    "son": "son बेटा बेटे",
    "daughter": "daughter बेटी",
    "brother": "brother bhai bhaiya भाई भैया",
    "sister": "sister didi behen बहन दीदी",
    "uncle": "uncle chacha चाचा मामा",
    "aunt": "aunt aunty auntie chachi चाची मामी मौसी बुआ",
    "grandson": "grandson पोता पोते",
    "granddaughter": "granddaughter पोती",
}
_KIN = {word: group for group, words in _GROUPS.items() for word in words.split()}
_EITHER = {"grandmother": {"dadi", "nani"}, "grandfather": {"dada", "nana"}}
# These are only someone in particular after "my" or "our".
_MY = re.compile(r"\b(?:my|our)\s+(friend|neighbou?r|parents?|grandparents?|kid|child|baby|toddler|cousin|husband|partner|maid|driver)\b", re.I)
_WORD = re.compile(r"[a-z]+|[\u0900-\u097F]+", re.I)
_NAME_ASKED = re.compile(r"\b(?:can|could|should|will|may)\s+([a-z]{3,})\s+(?:still\s+|also\s+|safely\s+)?"
                         r"(?:go|walk|play|run|jog|ride|cycle|join|come|step|exercise)\b", re.I)
_NOT_A_NAME = set("you they she him her them everyone everybody anyone anybody someone somebody nobody people kids children the"
                  " this that these those our all both who what when where why how not one adults elders family".split())


def _same(a: str, b: str) -> bool:
    return a == b or b in _EITHER.get(a, ()) or a in _EITHER.get(b, ())


def resolve(question: str, names: list[str]) -> tuple[str, str | None]:
    """Returns (question with relatives replaced by names from the plan, the person we couldn't place)."""
    known = {n.lower(): n for n in names if n.lower() != "me"}
    known_words = {w for n in known for w in _WORD.findall(n)}
    kin_of = {}
    for low, name in known.items():
        for w in _WORD.findall(low):
            if w in _KIN:
                kin_of.setdefault(name, _KIN[w])

    out, last, unknown = [], 0, None
    for m in _WORD.finditer(question):
        word = m.group(0).lower()
        if word in known_words or word not in _KIN:
            continue
        after = _WORD.match(question, m.end() + 1)
        if after and after.group(0).lower() in known_words:
            continue  # "my son Aarav"
        hits = [name for name, group in kin_of.items() if _same(_KIN[word], group)]
        if len(hits) != 1:
            unknown = unknown or m.group(0)
            continue
        start = m.start()
        lead = re.search(r"\b(?:my|our)\s+$", question[:start], re.I)  # "my father" -> "Papa", not "my Papa"
        out.append(question[last:lead.start() if lead else start] + hits[0])
        last = m.end()
    if unknown is None:
        mine = _MY.search(question)
        after = _WORD.match(question, mine.end() + 1) if mine else None
        if mine and not (after and after.group(0).lower() in known_words):
            unknown = mine.group(1)
    if unknown is None:
        asked = _NAME_ASKED.search(question)
        if asked:
            word = asked.group(1).lower()
            if word not in known_words and word not in _NOT_A_NAME and word not in _KIN:
                unknown = asked.group(1)
    return "".join(out) + question[last:], unknown


def not_in_plan(who: str, names: list[str], hi: bool) -> str:
    others = list(dict.fromkeys(n for n in names if n.lower() != "me"))
    me = len(others) < len(set(names))
    if hi:
        listed = ", ".join(others + (["आप"] if me else []))
        return (f"इस योजना में \"{who}\" कौन हैं, यह साफ़ नहीं है, इसलिए मैं उनकी सीमा नहीं बता सकता। योजना में हैं: {listed}। "
                "इनमें से किसी का नाम लिखकर पूछिए, या उन्हें योजना में जोड़िए।")
    listed = others + (["you"] if me else [])
    listed = listed[0] if len(listed) == 1 else ", ".join(listed[:-1]) + " and " + listed[-1]
    return (f"I can't tell who \"{who}\" is from this plan, so I can't check the right limit. The plan has {listed}. "
            "Ask with one of those names, or add them to the plan.")

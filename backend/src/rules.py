"""Fixed air-quality rules. No AI in this file.

PM2.5 values are in µg/m³. Categories follow India's CPCB National AQI
breakpoints for PM2.5. The personal limits below are Saaf Saans's own choice, not
CPCB's: CPCB's table says the "Moderate" band (61-90) can cause breathing discomfort
for people with lung or heart disease, children and older adults, so children and
elders get the same 60 limit as asthma, and so does anyone pregnant. Each person type has two limits:
  ideal  - at or below this, the air is fine for this person
  limit  - above this, the activity should not happen outdoors
"""

CPCB_CATEGORIES = [
    # (upper bound inclusive, name, colour for the timeline)
    (30, "Good", "green"),
    (60, "Satisfactory", "green"),
    (90, "Moderate", "amber"),
    (120, "Poor", "red"),
    (250, "Very Poor", "red"),
    (float("inf"), "Severe", "red"),
]

PERSON_TYPES = {
    "healthy_adult": {"label": "Healthy adult", "ideal": 60, "limit": 120},
    "child": {"label": "Child", "ideal": 30, "limit": 60},
    "elder": {"label": "Elder", "ideal": 30, "limit": 60},
    "asthma_heart": {"label": "Asthma or heart condition", "ideal": 30, "limit": 60},
    "pregnant": {"label": "Pregnant", "ideal": 30, "limit": 60},
}

# Above this, everyone outdoors is told to wear an N95, whatever their limit
# (CPCB's "Poor" band and above).
MASK_ABOVE = 90
# When no time is within the limit, the plan is indoors. If the cleanest time is still at or below
# this, the plan also names it, for a family that can't skip the outing. Above it: just stay in.
IF_MUST_BELOW = 90
# A commute can't move far, so from CPCB's "Moderate" band riders are told an N95 helps.
COMMUTE_MASK_ABOVE = 60

# Activities that can't be swapped for an indoor version get a mask suggestion.
NON_SWAPPABLE_KINDS = {"commute"}


def category(pm25: float) -> dict:
    """Return the CPCB category name and timeline colour for a PM2.5 value."""
    for upper, name, colour in CPCB_CATEGORIES:
        if pm25 <= upper:
            return {"category": name, "color": colour}
    return {"category": "Severe", "color": "red"}


def strictest(person_types: list[str]) -> dict:
    """For a group, use the most sensitive person's limits.

    If nobody known is going, assume someone sensitive: a missing person must never loosen the limit.
    """
    known = [PERSON_TYPES[t] for t in person_types if t in PERSON_TYPES]
    if not known:
        known = [PERSON_TYPES["asthma_heart"]]
    return {
        "ideal": min(p["ideal"] for p in known),
        "limit": min(p["limit"] for p in known),
    }


def verdict(avg_pm25: float, limits: dict) -> str:
    """'good', 'ok' or 'unsafe' for one person or group."""
    if avg_pm25 <= limits["ideal"]:
        return "good"
    if avg_pm25 <= limits["limit"]:
        return "ok"
    return "unsafe"

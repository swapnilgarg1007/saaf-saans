"""A walking or jogging loop near someone, from Amazon Location Service.

Parks nearby come from the Places API. Each candidate loop comes from the Routes API, and fixed rules pick
the best one: the right length, through a park if there is one, and off main roads, where traffic adds its own
smoke. The forecast is about 45 km wide, so this never claims that one street has cleaner air than another.
The person's location is used for this one request. It is not stored or logged.
"""
import math
import os
import re
from concurrent.futures import ThreadPoolExecutor

PARKS = ["park-recreation_area", "garden", "running_track"]
KMH = {"walk": 4.8, "jog": 8.0}
SLOW = 0.8                 # a child, an elder or someone with asthma goes at an easier pace
MINUTES = (10, 90)
STREETS = 1.3              # streets are about this much longer than a straight line
MAIN_ROAD = 3              # functional class 1 (motorway) to 5 (lane): 3 and below carry through traffic
MAX_PARK_M = 3000
_KEY: dict = {}


class NoRoute(Exception):
    """Nothing walkable was found near this place."""


def _region() -> str:
    return os.environ.get("AWS_REGION") or "ap-southeast-2"


def _client(name: str):
    import boto3
    from botocore.config import Config
    return boto3.client(name, region_name=_region(), config=Config(connect_timeout=3, read_timeout=8, retries={"max_attempts": 1}))


def metres(a, b) -> float:
    """Distance between two [lon, lat] points."""
    p1, p2 = math.radians(a[1]), math.radians(b[1])
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b[0] - a[0]) / 2) ** 2
    return 12742000 * math.asin(math.sqrt(h))


def _bearing(a, b) -> float:
    return math.degrees(math.atan2((b[0] - a[0]) * math.cos(math.radians(a[1])), b[1] - a[1])) % 360


def _move(a, bearing: float, dist: float) -> list[float]:
    t = math.radians(bearing)
    lat = a[1] + dist * math.cos(t) / 111320
    return [round(a[0] + dist * math.sin(t) / (111320 * math.cos(math.radians(a[1]))), 6), round(lat, 6)]


def target_metres(mode: str, minutes: int, slow: bool) -> float:
    return KMH[mode] * (SLOW if slow else 1) * 1000 / 60 * minutes


def park_loop(home, park, target: float) -> list | None:
    """Two stops, the park and one more, so the way back differs from the way there. None if the park is too far."""
    line = target / STREETS
    out = metres(home, park)
    if out < 60 or out * 2 > line * 1.15:
        return None
    low, high = 0.0, line / 2
    turn = _bearing(home, park) + 60
    for _ in range(18):  # how far the second stop must be for the triangle to come out the right length
        mid = (low + high) / 2
        stop = _move(home, turn, mid)
        if out + metres(park, stop) + mid < line:
            low = mid
        else:
            high = mid
    return [park, _move(home, turn, low)] if low > 80 else [park]


def street_loop(home, bearing: float, target: float) -> list:
    """Two stops at equal distance, 70 degrees apart: a triangle that is as long as asked."""
    d = target / STREETS / (2 + 2 * math.sin(math.radians(35)))
    return [_move(home, bearing - 35, d), _move(home, bearing + 35, d)]


def _parks(places, home, target: float) -> list[dict]:
    radius = int(min(MAX_PARK_M, max(300, target / 2)))
    try:
        found = places.search_nearby(QueryPosition=home, QueryRadius=radius, MaxResults=10,
                                     Filter={"IncludeCategories": PARKS, "IncludeCountries": ["IND"]}, PoliticalView="IND")
    except Exception as e:  # a street loop still works without parks
        print(f"parks failed: {_why(e)}")
        return []
    return [{"name": p["Title"], "at": [float(v) for v in p["Position"][:2]]} for p in found.get("ResultItems", []) if p.get("Position")]


def _why(e: Exception) -> str:
    """The reason for the log, with every number taken out so nobody's location is in it."""
    said = getattr(e, "response", {}) or {}
    fields = [str(f.get("Name")) for f in said.get("FieldList") or [] if isinstance(f, dict)]
    return re.sub(r"[-\d.]*\d", "#", f"{type(e).__name__}: {(said.get('Error') or {}).get('Message', '')[:200]} {' '.join(fields)}").strip()


FAILED = {"distance_m": 0}  # the call itself failed, which isn't the same as finding no route


def _trace(client, home, stops: list) -> dict | None:
    """One loop from Amazon Location, reduced to what the app needs."""
    ask = dict(Origin=home, Destination=home, Waypoints=[{"Position": s} for s in stops], TravelMode="Pedestrian", LegGeometryFormat="Simple")
    found = None
    # Walking routes only come as the fastest one, so there is no OptimizeRoutingFor: "ShortestRoute" is refused on foot.
    # If the road classes are refused too, a plain route is still a good route.
    for extra in ({"SpanAdditionalFeatures": ["FunctionalClassification", "Distance"]}, {}):
        try:
            found = client.calculate_routes(**ask, **extra)
            break
        except Exception as e:
            print(f"route failed: {_why(e)}")
    if found is None:
        return FAILED
    if not found.get("Routes"):
        return None
    line, length, main, known = [], 0.0, 0.0, 0.0
    for leg in found["Routes"][0]["Legs"]:
        points = [[round(x, 6) for x in p[:2]] for p in (leg.get("Geometry") or {}).get("LineString") or []]
        line += points[1:] if line and points and line[-1] == points[0] else points
        for span in (leg.get("PedestrianLegDetails") or {}).get("Spans") or []:
            if span.get("FunctionalClassification") and span.get("Distance"):
                known += span["Distance"]
                main += span["Distance"] if span["FunctionalClassification"] <= MAIN_ROAD else 0
    if len(line) < 3:
        return None
    length = sum(metres(a, b) for a, b in zip(line, line[1:]))
    edges = [tuple(sorted((tuple(a), tuple(b)))) for a, b in zip(line, line[1:]) if a != b]
    twice = sum(metres(*e) for e in edges) - sum(metres(*e) for e in set(edges))
    return {"line": line, "distance_m": round(length), "main_road_pct": round(100 * main / known) if known > length * 0.5 else None,
            "repeat": twice / length if length else 1}


def score(route: dict, target: float) -> float:
    """Lower is better."""
    off = abs(route["distance_m"] - target) / target
    main = (route["main_road_pct"] if route["main_road_pct"] is not None else 30) / 100
    return 1.5 * off + 2 * main + 0.6 * route["repeat"] - (0.5 if route.get("park") else 0)


def suggest(lat: float, lon: float, mode: str, minutes: int, slow: bool, places=None, client=None) -> list[dict]:
    """Up to three loops, best first."""
    home = [round(lon, 6), round(lat, 6)]
    target = target_metres(mode, minutes, slow)
    places, client = places or _client("geo-places"), client or _client("geo-routes")
    tries = []
    for park in _parks(places, home, target):
        stops = park_loop(home, park["at"], target)
        if stops and len(tries) < 3:
            tries.append((park["name"], stops))
    tries += [(None, street_loop(home, b, target)) for b in (20, 140, 260)]
    with ThreadPoolExecutor(max_workers=6) as pool:
        traced = list(pool.map(lambda t: _trace(client, home, t[1]), tries))
    routes = [dict(r, park=name) for (name, _), r in zip(tries, traced) if r and 0.4 < r["distance_m"] / target < 2]
    if not routes:
        if all(r is FAILED for r in traced):
            raise RuntimeError("every route request failed")
        raise NoRoute
    pace = KMH[mode] * (SLOW if slow else 1) * 1000 / 60
    out = []
    for r in sorted(routes, key=lambda r: score(r, target))[:3]:
        out.append({"name": f"Loop by {r['park']}" if r["park"] else "Loop from here", "park": r["park"], "line": r["line"],
                    "distance_m": r["distance_m"], "minutes": max(1, round(r["distance_m"] / pace)), "main_road_pct": r["main_road_pct"]})
    return out


def map_style() -> str | None:
    """The Amazon Location map for the browser. The key can only read map tiles, and only for our site."""
    name = os.environ.get("MAP_KEY_NAME") or "saaf-saans-map"  # the name setup_map.ps1 and the template both give it
    if name not in _KEY:
        _KEY[name] = _client("location").describe_key(KeyName=name)["Key"]
    return (f"https://maps.geo.{_region()}.amazonaws.com/v2/styles/Standard/descriptor"
            f"?color-scheme=Light&political-view=IND&key={_KEY[name]}")


def validate(body) -> str | None:
    number = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)  # noqa: E731
    if not isinstance(body, dict) or not number(body.get("lat")) or not number(body.get("lon")):
        return "Share your location to find a route."
    if not (6 <= body["lat"] <= 37.5 and 68 <= body["lon"] <= 97.5):
        return "Routes only cover India for now."
    if body.get("mode") not in KMH:
        return "Pick a walk or a jog."
    if not number(body.get("minutes")) or not MINUTES[0] <= body["minutes"] <= MINUTES[1]:
        return f"Pick between {MINUTES[0]} and {MINUTES[1]} minutes."
    return None

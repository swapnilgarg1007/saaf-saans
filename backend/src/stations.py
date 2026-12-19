"""Correct the model forecast with the nearest real monitoring station (CPCB and others, via OpenAQ).

The CAMS model is about 45 km wide, so it can be well off for one neighbourhood. A government
monitor nearby measures what people breathe right now. We compare its latest PM2.5 with what the
model said for that same hour, and scale the forecast by that ratio. The correction fades out
over about 6 hours, because a bias seen this morning says little about tomorrow afternoon.
A station can only raise the forecast, never lower it: one low sensor must not make bad air look safe.
If there is no key, no station nearby, or no recent reading, the forecast is left as it is.

Data: OpenAQ (openaq.org), from CPCB and other government monitors. Free API, key in OPENAQ_API_KEY.
"""
import json
import math
import os
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

API = "https://api.openaq.org/v3"
PM25 = 2                      # OpenAQ parameter id for PM2.5
RADIUS_M = 25000              # the API's maximum
MAX_AGE_H = 3                 # older readings are ignored
FADE_H = 6.0                  # the correction halves... and keeps shrinking with this time constant
RATIO_MIN, RATIO_MAX = 1.0, 1.8
MAX_TRIES = 5                 # nearest stations asked for a reading, all at once
IST = timezone(timedelta(hours=5, minutes=30))
_CACHE: dict = {}             # (lat, lon) rounded -> (expires, station or None)
CACHE_S = 15 * 60


def _get(path: str, params: dict, key: str) -> dict:
    url = f"{API}{path}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"X-API-Key": key, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=4) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _km(lat1, lon1, lat2, lon2) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def nearest_reading(lat: float, lon: float, key: str | None = None, now: datetime | None = None) -> dict | None:
    """The nearest station with a fresh PM2.5 reading, or None. Never raises."""
    key = key or os.environ.get("OPENAQ_API_KEY")
    if not key:
        return None
    cache_key = (round(lat, 2), round(lon, 2))
    hit = _CACHE.get(cache_key)
    if hit and hit[0] > time.time():
        return hit[1]
    now = now or datetime.now(timezone.utc)
    found = None
    try:
        locs = _get("/locations", {"coordinates": f"{lat:.4f},{lon:.4f}", "radius": RADIUS_M,
                                   "parameters_id": PM25, "monitor": "true", "limit": 100}, key).get("results", [])
        candidates = []
        for loc in locs:
            c = loc.get("coordinates") or {}
            sensor = next((s for s in loc.get("sensors", []) if (s.get("parameter") or {}).get("id") == PM25), None)
            last = ((loc.get("datetimeLast") or {}).get("utc") or "").replace("Z", "+00:00")
            if last and now - datetime.fromisoformat(last) > timedelta(hours=MAX_AGE_H):
                continue  # this station has gone quiet; don't waste a request on it
            if sensor and c.get("latitude") is not None:
                candidates.append((_km(lat, lon, c["latitude"], c["longitude"]), loc, sensor))
        nearest = sorted(candidates, key=lambda x: x[0])[:MAX_TRIES]

        def latest_for(candidate):
            try:
                return _get(f"/locations/{candidate[1]['id']}/latest", {}, key).get("results", [])
            except Exception as e:  # one slow station must not hide the others
                print(f"openaq station failed: {str(e)[:80]}")
                return []

        with ThreadPoolExecutor(max_workers=MAX_TRIES) as pool:
            readings = list(pool.map(latest_for, nearest))
        for (dist, loc, sensor), latest in zip(nearest, readings):
            row = next((r for r in latest if r.get("sensorsId") == sensor["id"]), None)
            if not row or row.get("value") is None:
                continue
            at = datetime.fromisoformat(row["datetime"]["utc"].replace("Z", "+00:00"))
            value = float(row["value"])
            if now - at > timedelta(hours=MAX_AGE_H) or not 0 < value < 1000:
                continue
            provider = ((loc.get("provider") or {}).get("name") or "").strip()
            spot = loc.get("coordinates") or {}
            found = {"name": loc.get("name") or "Monitoring station", "provider": provider,
                     "lat": spot.get("latitude"), "lon": spot.get("longitude"),
                     "distance_km": round(dist, 1), "pm2_5": round(value), "measured_at": at.isoformat()}
            break
    except Exception as e:  # network, rate limit, odd data: carry on with the model alone
        print(f"openaq failed: {str(e)[:120]}")
        found = None
    _CACHE[cache_key] = (time.time() + CACHE_S, found)
    return found


def adjust(hourly: dict[int, float], plan_date: str, model_now: float | None, reading: dict | None,
           now: datetime | None = None) -> tuple[dict[int, float], dict | None]:
    """Scale the plan date's hourly forecast toward the station reading, fading with time.

    model_now: what the model forecast for the hour of the reading. Returns (hourly, station info).
    """
    if not reading or not model_now or model_now <= 0:
        return hourly, None
    ratio = max(RATIO_MIN, min(RATIO_MAX, reading["pm2_5"] / model_now))
    measured = datetime.fromisoformat(reading["measured_at"]).astimezone(IST)
    base = datetime.strptime(plan_date, "%Y-%m-%d").replace(tzinfo=IST)
    out = {}
    for h, v in hourly.items():
        ahead = (base + timedelta(hours=h) - measured).total_seconds() / 3600
        # Fades both ways: a 10 AM reading says little about 4 AM either.
        weight = math.exp(-abs(ahead) / FADE_H)
        out[h] = round(v * (1 + (ratio - 1) * weight), 1)
    info = dict(reading, model_pm2_5=round(model_now), ratio=round(ratio, 2),
                measured_local=measured.strftime("%H:%M"), applies_to_plan_day=base.date() == measured.date())
    return out, info

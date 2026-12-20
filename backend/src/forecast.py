"""Air-quality forecast from Open-Meteo (CAMS global model), plus a replay mode.

Outside Europe the model runs in 3-hour steps at about 45 km resolution, so
the timeline is shown in 3-hour blocks. Hourly values are interpolated by
Open-Meteo, and we use them only to score activities that start mid-block.

Data: Open-Meteo.com, Copernicus Atmosphere Monitoring Service (CAMS).
"""

import json
import os
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

API_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
FIXTURE_DIR = os.path.join(os.path.dirname(__file__), "fixtures")
DEFAULT_REPLAY = "delhi_2026-12-18.json"
SOURCE = "Open-Meteo, CAMS global air-quality forecast (about 45 km, 3-hourly model)"


_RAW_CACHE: dict = {}  # (lat, lon, days) -> (expires, raw); a warm Lambda reuses it for 10 minutes


def fetch_raw(lat: float, lon: float, days: int = 3) -> dict:
    import time
    key = (round(lat, 3), round(lon, 3), days)
    hit = _RAW_CACHE.get(key)
    if hit and hit[0] > time.time():
        return hit[1]
    raw = _fetch_raw(lat, lon, days)
    _RAW_CACHE[key] = (time.time() + 600, raw)
    return raw


def _fetch_raw(lat: float, lon: float, days: int = 3) -> dict:
    query = urllib.parse.urlencode({
        "latitude": lat,
        "longitude": lon,
        "hourly": "pm2_5",
        "timezone": "Asia/Kolkata",
        "past_days": 1,  # just after midnight, the latest station reading is from yesterday
        "forecast_days": days,
    })
    with urllib.request.urlopen(f"{API_URL}?{query}", timeout=10) as resp:
        return json.loads(resp.read().decode("utf-8"))


def load_replay(name: str = DEFAULT_REPLAY) -> dict:
    with open(os.path.join(FIXTURE_DIR, name), encoding="utf-8") as f:
        return json.load(f)


def hourly_for_date(raw: dict, date: str) -> dict[int, float]:
    """Map hour of day (0-23) to PM2.5 for one local date like '2026-12-19'."""
    out = {}
    for t, v in zip(raw["hourly"]["time"], raw["hourly"]["pm2_5"]):
        if t.startswith(date) and v is not None:
            out[int(t[11:13])] = float(v)
    return out


def available_dates(raw: dict) -> list[str]:
    return sorted({t[:10] for t in raw["hourly"]["time"]})


class ForecastUnavailable(Exception):
    """The live forecast couldn't be fetched. The saved Delhi day must never stand in for another city."""


def get_hourly(lat: float, lon: float, date: str | None, replay: bool) -> tuple[dict[int, float], str, str]:
    """Return (hourly pm2.5 for the date, the date used, source label).

    In replay mode the saved real forecast (Delhi, 18 Dec 2026) is used. If the live call fails,
    ForecastUnavailable is raised: showing Delhi's saved numbers for another city would be wrong.
    If the requested date isn't in the data, the last full day available is used.
    """
    source = SOURCE
    raw = None
    if not replay:
        try:
            raw = fetch_raw(lat, lon)
        except Exception as e:
            print(f"forecast failed: {e}")
            raise ForecastUnavailable(str(e)[:200]) from e
        if not raw.get("hourly", {}).get("time"):
            raise ForecastUnavailable("empty forecast")
    if raw is None:
        raw = load_replay()
        source = SOURCE + " (saved forecast from 18 Dec 2026, demo replay)"

    dates = available_dates(raw)
    if not replay:  # yesterday is only there to check a station reading, never to plan
        today = datetime.now(timezone(timedelta(hours=5, minutes=30))).strftime("%Y-%m-%d")
        dates = [d for d in dates if d >= today] or dates
    if date not in dates:
        date = dates[1] if len(dates) > 1 else dates[0]
    hourly = hourly_for_date(raw, date)
    return hourly, date, source

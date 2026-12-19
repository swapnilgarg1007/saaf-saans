"""Nearest-station correction (OpenAQ), with OpenAQ's responses faked."""
import json
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import stations  # noqa: E402

NOW = datetime(2026, 12, 19, 4, 0, tzinfo=timezone.utc)  # 9:30 AM IST
IST = timezone(timedelta(hours=5, minutes=30))


def fake_openaq(monkeypatch, value=140.0, age_h=0.5, far_first=True):
    def _get(path, params, key):
        assert key == "k"
        if path == "/locations":
            assert params["coordinates"] == "28.6100,77.2100" and params["radius"] == 25000
            far = {"id": 2, "name": "Far station", "coordinates": {"latitude": 28.75, "longitude": 77.10},
                   "sensors": [{"id": 20, "parameter": {"id": 2, "name": "pm25"}}], "provider": {"name": "CPCB"}}
            near = {"id": 1, "name": "ITO, Delhi - CPCB", "coordinates": {"latitude": 28.628, "longitude": 77.241},
                    "sensors": [{"id": 9, "parameter": {"id": 1, "name": "pm10"}}, {"id": 10, "parameter": {"id": 2, "name": "pm25"}}],
                    "provider": {"name": "CPCB"}}
            return {"results": [far, near] if far_first else [near, far]}
        sid = 10 if path == "/locations/1/latest" else 20
        at = (NOW - timedelta(hours=age_h)).strftime("%Y-%m-%dT%H:%M:%SZ")
        return {"results": [{"sensorsId": 9, "value": 300, "datetime": {"utc": at}},
                            {"sensorsId": sid, "value": value, "datetime": {"utc": at}}]}
    monkeypatch.setattr(stations, "_get", _get)
    stations._CACHE.clear()


def test_picks_the_nearest_station_and_its_pm25_sensor(monkeypatch):
    fake_openaq(monkeypatch)
    r = stations.nearest_reading(28.61, 77.21, key="k", now=NOW)
    assert r["name"] == "ITO, Delhi - CPCB" and r["pm2_5"] == 140 and r["provider"] == "CPCB"
    assert 3 < r["distance_km"] < 4


def test_old_readings_and_missing_keys_are_ignored(monkeypatch):
    fake_openaq(monkeypatch, age_h=5)
    assert stations.nearest_reading(28.61, 77.21, key="k", now=NOW) is None
    monkeypatch.delenv("OPENAQ_API_KEY", raising=False)
    stations._CACHE.clear()
    assert stations.nearest_reading(28.61, 77.21) is None


def test_openaq_failure_never_breaks_planning(monkeypatch):
    def boom(*a, **k):
        raise OSError("down")
    monkeypatch.setattr(stations, "_get", boom)
    stations._CACHE.clear()
    assert stations.nearest_reading(28.61, 77.21, key="k", now=NOW) is None


def test_correction_is_strong_now_and_fades_by_tomorrow():
    reading = {"pm2_5": 140, "measured_at": datetime(2026, 12, 19, 9, 0, tzinfo=IST).isoformat(), "name": "ITO"}
    hourly = {h: 100.0 for h in range(24)}
    today, info = stations.adjust(hourly, "2026-12-19", 100.0, reading)
    assert today[9] == 140 and 120 < today[12] < 128 and today[23] < 105
    assert info["ratio"] == 1.4 and info["applies_to_plan_day"] and info["measured_local"] == "09:00"
    tomorrow, info = stations.adjust(hourly, "2026-12-20", 100.0, reading)
    assert tomorrow[15] < 101 and tomorrow[0] < 105 and not info["applies_to_plan_day"]


def test_ratio_is_capped():
    reading = {"pm2_5": 900, "measured_at": datetime(2026, 12, 19, 9, 0, tzinfo=IST).isoformat()}
    out, info = stations.adjust({9: 100.0}, "2026-12-19", 100.0, reading)
    assert info["ratio"] == 1.8 and out[9] == 180


def test_plan_reports_the_station(monkeypatch):
    import handler
    monkeypatch.setattr(handler, "get_hourly", lambda lat, lon, date, replay: ({h: 100.0 for h in range(24)}, "2026-12-19", "Open-Meteo"))
    import forecast
    monkeypatch.setattr(forecast, "fetch_raw", lambda lat, lon, days=3: {"hourly": {"time": [f"2026-12-19T{h:02d}:00" for h in range(24)], "pm2_5": [100.0] * 24}})
    monkeypatch.setattr(stations, "nearest_reading", lambda lat, lon: {"name": "ITO", "provider": "CPCB", "distance_km": 3.4, "pm2_5": 140,
                                                                      "measured_at": datetime(2026, 12, 19, 9, 0, tzinfo=IST).isoformat()})
    req = json.load(open(os.path.join(os.path.dirname(__file__), "..", "sample_request.json")))
    req.update(replay=False, date="2026-12-19")
    body = json.loads(handler.handle_plan(req)["body"])
    assert body["station"]["name"] == "ITO" and body["station"]["ratio"] == 1.4
    req["replay"] = True
    assert "station" not in json.loads(handler.handle_plan(req)["body"])

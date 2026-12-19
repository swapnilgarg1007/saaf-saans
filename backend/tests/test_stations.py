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


def test_a_low_station_never_lowers_the_forecast():
    reading = {"pm2_5": 49, "measured_at": datetime(2026, 12, 19, 9, 0, tzinfo=IST).isoformat()}
    out, info = stations.adjust({9: 100.0, 10: 90.0}, "2026-12-19", 100.0, reading)
    assert out == {9: 100.0, 10: 90.0} and info["ratio"] == 1.0


def test_quiet_stations_are_skipped_and_one_failure_is_survived(monkeypatch):
    def station(i, lat, last_h):
        at = (NOW - timedelta(hours=last_h)).strftime("%Y-%m-%dT%H:%M:%SZ")
        return {"id": i, "name": f"S{i}", "coordinates": {"latitude": lat, "longitude": 77.21}, "datetimeLast": {"utc": at},
                "sensors": [{"id": i * 10, "parameter": {"id": 2}}], "provider": {"name": "CPCB"}}
    asked = []

    def _get(path, params, key):
        if path == "/locations":
            return {"results": [station(i, 28.61 + i / 1000, 500) for i in range(1, 8)] + [station(20, 28.63, 0.5), station(21, 28.64, 0.5)]}
        asked.append(path)
        if path == "/locations/20/latest":
            raise OSError("slow")
        return {"results": [{"sensorsId": 210, "value": 120, "datetime": {"utc": NOW.strftime("%Y-%m-%dT%H:%M:%SZ")}}]}
    monkeypatch.setattr(stations, "_get", _get)
    stations._CACHE.clear()
    assert stations.nearest_reading(28.61, 77.21, key="k", now=NOW)["name"] == "S21"
    assert sorted(asked) == ["/locations/20/latest", "/locations/21/latest"]


def test_model_is_compared_at_the_minute_of_the_reading(monkeypatch):
    import forecast
    import handler
    monkeypatch.setattr(forecast, "fetch_raw", lambda lat, lon, days=3: {"hourly": {"time": ["2026-12-19T10:00", "2026-12-19T11:00"], "pm2_5": [160.0, 120.0]}})
    monkeypatch.setattr(stations, "nearest_reading", lambda lat, lon: {"name": "S", "pm2_5": 200, "measured_at": datetime(2026, 12, 19, 10, 45, tzinfo=IST).isoformat()})
    _, info = handler._station_adjust(25.59, 85.14, "2026-12-19", {10: 160.0, 11: 120.0})
    assert info["model_pm2_5"] == 130

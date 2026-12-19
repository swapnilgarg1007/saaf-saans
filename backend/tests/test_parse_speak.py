"""Offline tests for /parse (plain words) and /speak (voice briefing)."""

import base64
import io
import json
import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import strands  # noqa: E402

import text_parser  # noqa: E402
import voice  # noqa: E402
from handler import lambda_handler  # noqa: E402

MEERA_TEXT = ("Papa has asthma and walks at 7 every morning. Aarav (10) has cricket from 6:30 till 8, "
              "school 8 to 2. I ride my bike to office at 9.")


def post(path, body):
    resp = lambda_handler({"rawPath": path, "requestContext": {"http": {"method": "POST"}},
                           "body": json.dumps(body)}, None)
    return resp["statusCode"], json.loads(resp["body"])


def fake_parse(day):
    class FakeAgent:
        def __init__(self, *a, **k):
            pass

        def __call__(self, prompt, structured_output_model=None, **k):
            return SimpleNamespace(structured_output=structured_output_model(**day))
    return FakeAgent


GOOD_DAY = {
    "people": [{"name": "Papa", "type": "asthma_heart"}, {"name": "Aarav", "type": "child"},
               {"name": "Me", "type": "healthy_adult"}],
    "plans": [
        {"activity": "Morning walk", "kind": "exercise", "usual_start": "07:00", "duration_min": 45, "people": ["Papa"]},
        {"activity": "Cricket practice", "kind": "sport", "usual_start": "6:30", "duration_min": 90,
         "people": ["Aarav"], "note": "School from 8 AM to 2 PM"},
        {"activity": "Bike commute", "kind": "commute", "usual_start": "09:00", "duration_min": 40,
         "people": ["Me"], "earliest": "08:30", "latest": "10:00"},
    ],
}


def test_parse_builds_a_valid_plan_request(monkeypatch):
    monkeypatch.setattr(strands, "Agent", fake_parse(GOOD_DAY))
    status, body = post("/parse", {"text": MEERA_TEXT})
    assert status == 200 and not body["warnings"]
    assert [p["id"] for p in body["people"]] == ["p1", "p2", "p3"]
    cricket = body["plans"][1]
    assert cricket["usual_start"] == "06:30" and cricket["people"] == ["p2"]
    assert cricket["note"] == "School from 8 AM to 2 PM"
    # The parsed form plans straight away.
    status, planned = post("/plan", {"location": {"name": "Delhi", "lat": 28.61, "lon": 77.21},
                                     "date": "2026-12-19", "replay": True, "no_agent": True,
                                     "people": body["people"], "plans": body["plans"]})
    assert status == 200 and len(planned["plans"]) == 3


def test_parse_drops_bad_items(monkeypatch):
    day = {"people": [{"name": "Papa", "type": "elder"}],
           "plans": [{"activity": "Walk", "usual_start": "7 baje", "people": ["Papa"]},
                     {"activity": "Run", "usual_start": "06:00", "people": ["Ghost"]},
                     {"activity": "Yoga", "usual_start": "23:30", "duration_min": 90, "people": ["papa"]}]}
    monkeypatch.setattr(strands, "Agent", fake_parse(day))
    status, body = post("/parse", {"text": "something"})
    assert status == 200 and len(body["plans"]) == 1 and len(body["warnings"]) == 2
    yoga = body["plans"][0]
    assert yoga["window"]["latest"] == "23:59" and yoga["duration_min"] == 29  # a time field cannot hold 24:00


def test_parse_errors():
    assert post("/parse", {"text": ""})[0] == 400
    assert post("/parse", {"text": "x" * 2000})[0] == 400


def test_parse_model_failure_is_friendly(monkeypatch):
    class Broken:
        def __init__(self, *a, **k):
            raise RuntimeError("no bedrock")
    monkeypatch.setattr(strands, "Agent", Broken)
    status, body = post("/parse", {"text": MEERA_TEXT})
    assert status == 503 and "form" in body["error"]


def test_hindi_times():
    assert voice.time_hi("06:30") == "सुबह साढ़े 6 बजे"
    assert voice.time_hi("15:00") == "दोपहर 3 बजे"
    assert voice.time_hi("14:30") == "दोपहर ढाई बजे"
    assert voice.time_hi("13:30") == "दोपहर डेढ़ बजे"
    assert voice.time_hi("17:45") == "शाम पौने 6 बजे"
    assert voice.time_hi("21:15") == "रात सवा 9 बजे"


PLANS = [
    {"activity": "Morning walk", "people": ["Papa"], "status": "moved", "original_start": "07:00",
     "suggested_start": "15:00", "original_avg_pm2_5": 90.8, "avg_pm2_5": 40.7},
    {"activity": "Bike commute", "people": ["Meera"], "status": "mask", "original_start": "09:00",
     "suggested_start": "09:00", "original_avg_pm2_5": 88.0, "avg_pm2_5": 88.0},
]


def test_script_for_one_person():
    text = voice.script(PLANS, "Papa", "hi")
    assert "Papa, Morning walk सुबह 7 बजे की जगह दोपहर 3 बजे कीजिए।" in text and "आज" not in text
    assert "55 प्रतिशत" in text and "Meera" not in text
    en = voice.script(PLANS, None, "en")
    assert "3 PM instead of 7 AM" in en and "N95" in en and "today" not in en


def test_script_names_the_plan_day():
    assert voice.script(PLANS, "Papa", "hi", "2026-12-19").startswith("नमस्ते! शनिवार की साफ़ साँस योजना।")
    assert "plan for Saturday" in voice.script(PLANS, "Papa", "en", "2026-12-19")
    assert voice.day_name("not a date", "en") == ""


def test_speak_returns_audio(monkeypatch):
    class FakePolly:
        def synthesize_speech(self, **kw):
            assert kw["VoiceId"] == "Kajal" and kw["LanguageCode"] == "hi-IN"
            return {"AudioStream": io.BytesIO(b"ID3fake")}
    import boto3
    monkeypatch.setattr(boto3, "client", lambda name, **k: FakePolly())
    status, body = post("/speak", {"plans": PLANS, "person": "Papa"})
    assert status == 200 and base64.b64decode(body["audio_base64"]) == b"ID3fake"
    assert body["content_type"] == "audio/mpeg"


def test_speak_falls_back_to_text(monkeypatch):
    class BrokenPolly:
        def synthesize_speech(self, **kw):
            raise RuntimeError("no polly")
    import boto3
    monkeypatch.setattr(boto3, "client", lambda name, **k: BrokenPolly())
    status, body = post("/speak", {"plans": PLANS})
    assert status == 200 and body["audio_base64"] is None and "Papa" in body["text"]


def test_speak_validation():
    assert post("/speak", {"plans": []})[0] == 400
    assert post("/speak", {"plans": [{"status": "moved", "suggested_start": "3pm"}]})[0] == 400
    assert post("/speak", {"plans": PLANS, "person": "Nobody"})[0] == 400


def test_parsed_commute_gets_a_narrow_window(monkeypatch):
    day = {"people": [{"name": "Me", "type": "healthy_adult"}],
           "plans": [{"activity": "Cycle to office", "kind": "commute", "usual_start": "08:45", "duration_min": 30, "people": ["Me"]}]}
    monkeypatch.setattr(strands, "Agent", fake_parse(day))
    status, body = post("/parse", {"text": "I cycle to office at 8:45"})
    assert body["plans"][0]["window"] == {"earliest": "07:45", "latest": "10:15"}


def test_voice_speaks_to_me_as_you():
    plan = {"activity": "Run", "people": ["Me"], "status": "kept", "original_start": "07:00", "suggested_start": "07:00"}
    assert voice.line_for(plan, "hi").startswith("आप,")
    assert voice.line_for(plan, "en").startswith("You,")


def test_activity_names_are_capitalised(monkeypatch):
    day = {"people": [{"name": "Papa", "type": "elder"}],
           "plans": [{"activity": "walk in the park", "kind": "exercise", "usual_start": "07:00", "people": ["Papa"]}]}
    monkeypatch.setattr(strands, "Agent", fake_parse(day))
    assert post("/parse", {"text": "Papa walks at 7"})[1]["plans"][0]["activity"] == "Walk in the park"

"""Fixes from the judge-style review: Hindi questions and the opening screen's station reading."""
import copy
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import handler  # noqa: E402
import stations  # noqa: E402
from answers import _deva_key, _latin_key, rules_answer  # noqa: E402

SAMPLE = json.load(open(os.path.join(os.path.dirname(__file__), "..", "sample_request.json")))


def _planned():
    r = copy.deepcopy(SAMPLE)
    r["replay"] = True
    _, hourly, _, _, planned = handler._prepare(r)
    final = json.loads(handler.handle_plan(dict(r, no_agent=True))["body"])["plans"]
    return planned, hourly, final


def test_devanagari_names_match_latin_names():
    for latin, deva in [("Aarav", "आरव"), ("Papa", "पापा"), ("Meera", "मीरा"), ("Mummy", "मम्मी"), ("Priya", "प्रिया"), ("Ishaan", "ईशान")]:
        assert _latin_key(latin) == _deva_key(deva), (latin, deva)
    assert _latin_key("Nani") != _latin_key("Nana")  # same consonants, told apart by the last vowel


def test_hindi_questions_get_hindi_answers_from_the_forecast():
    planned, hourly, final = _planned()
    a = rules_answer("क्या पापा 8 बजे जा सकते हैं?", planned, hourly, final)
    assert a.startswith("बेहतर है नहीं।") and "सुबह 8 बजे" in a and "Papa की सीमा 60" in a and "दोपहर 3 बजे" in a
    a = rules_answer("क्या आरव शाम 6 बजे खेल सकता है?", planned, hourly, final)
    # 76 is "Moderate": above the children's limit of 60.
    assert a.startswith("बेहतर है नहीं।") and "शाम 6 बजे" in a and "Aarav की सीमा 60" in a
    assert "दोपहर 3 बजे" in rules_answer("सबसे साफ़ हवा कब है?", planned, hourly, final)
    assert "मास्क ज़रूरी नहीं" in rules_answer("क्या पापा को मास्क पहनना चाहिए?", planned, hourly, final)
    assert rules_answer("पापा को इनहेलर कब लेना चाहिए?", planned, hourly, final).startswith("यह डॉक्टर")


def test_hindi_activity_words_find_the_only_plan_of_that_kind():
    planned, hourly, final = _planned()
    a = rules_answer("क्या 9 बजे ऑफ़िस जाना ठीक है?", planned, hourly, final)
    assert "Meera की सीमा 120" in a


def test_english_answers_are_unchanged():
    planned, hourly, final = _planned()
    assert rules_answer("Can Papa still go at 8?", planned, hourly, final).startswith("Better not. At 8 AM")


def test_station_route(monkeypatch):
    monkeypatch.setattr(stations, "nearest_reading", lambda lat, lon: {"name": "ITO", "provider": "CPCB", "distance_km": 3.4,
                                                                      "pm2_5": 142, "measured_at": "2026-12-19T06:30:00+00:00"})
    ev = {"rawPath": "/station", "requestContext": {"http": {"method": "GET"}}, "queryStringParameters": {"lat": "28.61", "lon": "77.21"}}
    body = json.loads(handler.lambda_handler(ev, None)["body"])
    assert body["station"]["pm2_5"] == 142 and body["station"]["measured_local"] == "12:00"
    monkeypatch.setattr(stations, "nearest_reading", lambda lat, lon: None)
    assert json.loads(handler.lambda_handler(ev, None)["body"]) == {"station": None}
    ev["queryStringParameters"] = {"lat": "x"}
    assert handler.lambda_handler(ev, None)["statusCode"] == 400

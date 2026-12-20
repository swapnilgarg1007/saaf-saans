"""The "Try Meera's day" text and the README example, with the answers Nova Pro really gave on 20 December."""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import text_parser as tp  # noqa: E402

MEERA = ("Papa has asthma and walks at 7 every morning. Aarav is 10 and has cricket from 6:30 till 8, then school from 8 to 2. "
         "I ride my bike to office at 9.")
README = "Papa has asthma and walks at 7. Aarav has cricket 6:30 till 8, then school from 8 to 2."


def parse(text, *plans):
    names = dict.fromkeys(n for p in plans for n in p["people"])
    return tp.to_request(tp.ParsedDay(people=[tp.ParsedPerson(name=n, type="child" if n == "Aarav" else "healthy_adult") for n in names],
                                      plans=[tp.ParsedPlan(**p) for p in plans]), text)


def cricket(start="18:30"):
    return {"activity": "Cricket", "kind": "sport", "usual_start": start, "duration_min": 90, "people": ["Aarav"], "note": "School from 8 AM to 2 PM"}


def trip(activity, start, who="Aarav"):
    return {"activity": activity, "kind": "commute", "usual_start": start, "duration_min": 40, "people": [who]}


def test_meeras_day_is_read_as_written():
    _, plans, warnings = parse(MEERA, cricket(), trip("Scooter ride home", "09:00", "Me"))
    assert [(p["activity"], p["usual_start"]) for p in plans] == [("Cricket", "06:30"), ("Bike ride to office", "09:00")]
    assert not warnings


def test_school_hours_are_not_a_trip():
    _, plans, warnings = parse(README, cricket(), trip("School commute", "08:00"), trip("School return commute", "14:00"))
    assert [(p["activity"], p["usual_start"]) for p in plans] == [("Cricket", "06:30")] and not warnings
    _, plans, _ = parse("Aarav walks to school at 8", trip("Walk to school", "08:00"))
    assert len(plans) == 1


@pytest.mark.parametrize("text,start", [
    ("Aarav has cricket at 6:30 before school", "06:30"), ("Aarav cricket 6:30 to 8 phir school", "06:30"),
    ("Aarav has cricket at 6:30", "18:30"), ("Aarav has school 8 to 2, then cricket at 6:30", "18:30"),
    ("Aarav has cricket at 6:30 pm, then school work", "18:30"), ("Aarav has cricket at 6:30 after school", "18:30")])
def test_only_before_school_means_morning(text, start):
    assert parse(text, cricket())[1][0]["usual_start"] == start


@pytest.mark.parametrize("text,said,title", [
    ("I ride my scooter home at 6", "Scooter ride home", "Scooter ride home"), ("main scooty se ghar aata hun 6 baje", "Scooter ride home", "Scooty ride home"),
    ("I drive to office at 9", "Drive to office", "Drive to office"), ("I ride my scooter back from work at 6", "Scooter ride home", "Scooter ride home"),
    ("I leave for office at 9 on my bike", "Scooter ride home", "Bike ride to office"),
    ("I ride my bike back from office at 6", "Scooter ride home", "Bike ride home"), ("I leave office at 6 on my bike", "Scooter ride home", "Bike ride home"), ("I ride to office at 9", "Scooter ride home", "Ride to office"),
    ("मैं 6 बजे स्कूटर से घर आता हूँ", "Scooter ride home", "Scooter ride home")])
def test_trips_keep_the_familys_own_words(text, said, title):
    assert parse(text, trip(said, "09:00", "Me"))[1][0]["activity"] == title

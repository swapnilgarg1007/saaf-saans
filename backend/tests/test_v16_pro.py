"""Found by testing Amazon Nova Pro on the live backend on 20 December. Bedrock itself is faked."""
import json
import os
import sys
import time
from unittest import mock

import pytest

sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import agent as agent_mod  # noqa: E402
import bedrock  # noqa: E402
import handler  # noqa: E402
import planner  # noqa: E402
import text_parser as tp  # noqa: E402
from test_v13 import BAD, DELHI, PEOPLE, ask, plan, with_agent  # noqa: E402
from test_v14 import FAMILY  # noqa: E402


class FakeBedrock:
    """Answers converse_stream like Bedrock does: text, unless the request forces a tool."""

    def __init__(self, data):
        self.data, self.requests, self.meta = data, [], mock.MagicMock()

    def converse_stream(self, **request):
        self.requests.append(request)
        forced = "toolChoice" in request.get("toolConfig", {})
        yield_events = [{"messageStart": {"role": "assistant"}}]
        if forced:
            name = request["toolConfig"]["tools"][0]["toolSpec"]["name"]
            yield_events += [{"contentBlockStart": {"start": {"toolUse": {"toolUseId": "t1", "name": name}}, "contentBlockIndex": 0}},
                             {"contentBlockDelta": {"delta": {"toolUse": {"input": json.dumps(self.data)}}, "contentBlockIndex": 0}}]
        else:
            yield_events += [{"contentBlockDelta": {"delta": {"text": "Here is the plan."}, "contentBlockIndex": 0}}]
        yield_events += [{"contentBlockStop": {"contentBlockIndex": 0}}, {"messageStop": {"stopReason": "tool_use" if forced else "end_turn"}},
                         {"metadata": {"usage": {"inputTokens": 1, "outputTokens": 1, "totalTokens": 2}, "metrics": {"latencyMs": 1}}}]
        return {"stream": iter(yield_events), "ResponseMetadata": {"RequestId": "x"}}


def real_strands(data):
    """The real Strands library and our model class, with only the network client replaced."""
    client = FakeBedrock(data)
    session = mock.MagicMock()
    session.client.return_value, session.region_name = client, "us-east-1"
    return client, mock.patch("boto3.Session", return_value=session)


def test_the_plan_takes_one_bedrock_call():
    reason = "Move Papa's walk to 3 PM, when PM2.5 falls from about 92 to 43."
    client, patched = real_strands({"decisions": [{"id": "a1", "busy": None, "status": "Moved", "start": "15:00", "reason": reason}]})
    with patched:
        (walk,), used = agent_mod.plan_with_agent(planner.plan_day(PEOPLE, [plan()], DELHI), "2026-12-19", "Delhi")
    assert used and walk["reason"] == reason and walk["reason_source"] == "agent"
    assert len(client.requests) == 1 and client.requests[0]["toolConfig"]["toolChoice"] == {"any": {}}


def test_reading_the_day_takes_one_bedrock_call():
    client, patched = real_strands({"people": [{"name": "Papa", "type": "elder"}],
                                    "plans": [{"activity": "Walks", "kind": "exercise", "usual_start": "07:00", "duration_min": 45, "people": ["Papa"]}]})
    with patched:
        out = tp.parse_text("Papa walks at 7")
    assert len(client.requests) == 1 and out["plans"][0]["activity"] == "Walk"


def test_a_stuck_model_gives_the_rules_plan_in_time():
    with pytest.raises(TimeoutError):
        start = time.time()
        bedrock.within_deadline(lambda: time.sleep(1), seconds=0.05)
    assert time.time() - start < 0.5 and bedrock.DEADLINE_S <= 15
    req = {"location": {"name": "Delhi", "lat": 28.61, "lon": 77.21}, "replay": True, "people": PEOPLE, "plans": [plan()]}
    with mock.patch.object(handler, "USE_AGENT", True), mock.patch.object(handler, "plan_with_agent", side_effect=TimeoutError()):
        out = json.loads(handler.handle_plan(req)["body"])
    assert out["agent_used"] is False and out["plans"][0]["suggested_start"] == "15:00"


def test_one_sloppy_field_does_not_lose_the_whole_plan():
    d = agent_mod.DayDecisions(decisions=[{"id": "a1", "status": "indoor", "start": None, "busy": None}, {"id": "a2", "status": "Keep", "start": "09:00", "busy": [{"start": "08:00"}], "reason": "ok"}])
    assert [x.status for x in d.decisions] == ["indoor_swap", "kept"] and d.decisions[1].busy == []


# "main 6 baje daudunga aur beta 4 baje football khelega" came back as Papa and Aarav.
def _names(text, people, *plans):
    day = tp.ParsedDay(people=[tp.ParsedPerson(name=n, type=t) for n, t in people], plans=[tp.ParsedPlan(**p) for p in plans])
    tp._real_names(day, text)
    return tp.to_request(day, text)


def test_names_from_the_instructions_are_not_used():
    people, plans, _ = _names("Kal subah main 6 baje daudne jaunga aur beta 4 baje football khelega", [("Papa", "elder"), ("Aarav", "child")],
                              {"activity": "Run", "usual_start": "06:00", "people": ["Papa"]}, {"activity": "Football", "kind": "sport", "usual_start": "16:00", "people": ["Aarav"]})
    assert [(p["name"], p["type"]) for p in people] == [("Me", "healthy_adult"), ("Son", "child")]
    assert [p["people"] for p in plans] == [["p1"], ["p2"]]


@pytest.mark.parametrize("text,name", [("Papa walks at 7", "Papa"), ("पापा सुबह 7 बजे टहलते हैं", "Papa"), ("My dad walks at 7", "Papa"), ("My father walks at 7", "Papa"),
                                       ("आरव खेलता है 7 बजे", "Aarav"), ("Grandma walks at 7", "Dadi"), ("my mom walks at 7", "Mummy")])
def test_names_the_family_did_write_stay(text, name):
    people, _, _ = _names(text, [(name, "elder")], {"activity": "Walk", "usual_start": "07:00", "people": [name]})
    assert people[0]["name"] == name


@pytest.mark.parametrize("said,title", [("Ride scooter home", "Scooter ride home"), ("Walks home", "Walk home"), ("Cycles", "Cycling"), ("Go to temple", "Trip to temple"),
                                        ("Visit to the park", "Park visit"), ("Plays badminton", "Badminton"), ("Walk the dog", "Dog walk"), ("Morning walk", "Morning walk"),
                                        ("Playing", "Playing"), ("Cricket practice", "Cricket practice"), ("Walk in the park", "Walk in the park"), ("Cycling to office", "Cycling to office")])
def test_activities_are_nouns(said, title):
    assert tp._title(said) == title


# Reasons that read well but weren't true.
def test_after_tuition_must_be_after_tuition(monkeypatch):
    d = {"id": "a1", "busy": [], "status": "moved", "start": "13:00", "reason": "Move Aarav's badminton to 1 PM, after tuition, with PM2.5 near 44 instead of 71 at 5 PM."}
    p = plan("p2", start="17:00", dur=90, kind="sport", note="Tuition from 15:00 to 16:30", activity="Badminton")
    (b,) = with_agent(monkeypatch, d, p)
    assert b["reason"] == "Move Aarav's badminton to 1 PM, with PM2.5 near 44 instead of 71 at 5 PM." and b["reason_source"] == "agent"
    (b,) = with_agent(monkeypatch, {**d, "reason": "After his tuition move Aarav's badminton to 1 PM, when PM2.5 is about 44."}, p)
    assert b["reason_source"] == "rules" and "after" not in b["reason"].lower()


def test_a_true_after_school_stays(monkeypatch):
    reason = "Shift Aarav's cricket to 3 PM, after school, with PM2.5 near 46 instead of 91 at 6:30 AM."
    (c,) = with_agent(monkeypatch, {"id": "a1", "busy": [], "status": "moved", "start": "15:00", "reason": reason},
                      plan("p2", start="06:30", dur=90, kind="sport", note="Then school from 8 to 2", activity="Cricket"))
    assert c["reason"] == reason


@pytest.mark.parametrize("reason", [
    "Papa's walk must be indoors at 2 PM, as the cleanest outdoor PM2.5 is 75, which is still unsafe for him.",
    "Move Papa's walk indoors to 2 PM, the least bad time if they must go out with PM2.5 at 75. Wear an N95 if going out.",
    "Papa's walk must move indoors, as 14:00 is the least bad time with PM2.5 at 75 instead of 172."])
def test_confusing_indoor_reasons_are_replaced(monkeypatch, reason):
    (walk,) = with_agent(monkeypatch, {"id": "a1", "busy": [], "status": "indoor_swap", "start": "14:00", "reason": reason}, plan(), hourly=BAD)
    assert walk["reason_source"] == "rules" and walk["reason"].startswith("Even the cleanest time")


def test_least_bad_and_cannot_move_must_be_true(monkeypatch):
    trip = plan("p3", start="09:00", dur=40, kind="commute", activity="Bike commute", window=("08:00", "10:40"))
    pm = planner.whole(planner.avg_exposure(BAD, 540, 40))
    for reason in (f"Your bike commute can't move, and 9 AM is the least bad slot at {pm}, so wear an N95.", f"Keep your bike commute at 9 AM, the best slot with PM2.5 at {pm}, and wear an N95."):
        (c,) = with_agent(monkeypatch, {"id": "a1", "busy": [], "status": "mask", "start": "09:00", "reason": reason}, trip, hourly=BAD)
        assert c["status"] == "mask" and c["reason_source"] == "rules", c


# Chat.
def test_together_and_summary():
    a = ask("Can Papa and Aarav go together?", *FAMILY)
    assert a.startswith("Yes, at 3 PM.") and "Papa and Aarav" in a
    assert ask("Can Papa and Aarav go together?", plan(window=("06:00", "09:00")), FAMILY[1]).startswith("No start time")
    s = ask("Summarise the plan", *FAMILY)
    assert "Walk (Papa): 3 PM." in s and "Bike commute (you): 9 AM, as usual." in s
    assert ask("What should Aarav eat before cricket?", *FAMILY) is None


def test_the_ai_answer_keeps_only_its_true_sentences():
    planned = planner.plan_day(PEOPLE, [plan()], DELHI)
    final = [{"id": "a1", "suggested_start": "15:00", "status": "moved"}]
    f = lambda a: handler._true_sentences(a, "How far should Papa walk?", planned, DELHI, final)
    assert f("A gentle walk near home is plenty for Papa. It is perfectly safe at 6 PM.") == "A gentle walk near home is plenty for Papa."
    assert f("It's safe all day. However, take water along with you please.") == ""
    assert f("Papa can go at 6 PM.") == "" and f("PM2.5 will be 12 today for everyone there.") == ""


def test_the_agent_cannot_move_a_commute_for_a_small_gain(monkeypatch):
    trip = plan("p3", start="09:00", dur=40, kind="commute", activity="Drive to work", window=("08:00", "10:40"))
    d = {"id": "a1", "busy": [], "status": "moved", "start": "10:00", "reason": "Move your drive to work to 10 AM, when PM2.5 falls from about 85 to 75."}
    (c,) = with_agent(monkeypatch, d, trip)
    assert c["suggested_start"] == "09:00" and c["status"] == "kept" and c["reason_source"] == "rules"


@pytest.mark.parametrize("note,busy", [("Must be after tuition which ends at 3", [(840, 900)]), ("School ends 1:30", [(480, 810)]), ("school gets over at 2 pm", [(480, 840)]),
                                       ("Tuition at 3", [(900, 960)]), ("School 8 to 2, ends at 2", [(480, 840)])])
def test_ends_at_is_not_starts_at(note, busy):
    assert planner.note_busy(note, 960, 90, "sport") == busy


def test_the_childrens_school_hours_do_not_bind_a_parent():
    pickup = plan("p3", "a2", "14:30", 40, "commute", "Kids are in school from 8 AM to 2 PM", ("13:30", "16:10"), "School pick-up")
    planned = planner.plan_day(PEOPLE, [plan("p3", "a1", "10:00", 60), pickup], DELHI)
    assert planned["plans"][0]["busy"] == [] and planned["plans"][1]["default"]["start"] == "14:30"
    planned = planner.plan_day(PEOPLE, [plan("p2", "a1", "10:00", 60, note="Kids are in school from 8 AM to 2 PM")], DELHI)
    assert planned["plans"][0]["busy"] == [["08:00", "14:00"]]


def test_bare_times_read_as_evening_are_mentioned():
    f = lambda text, start="18:30": _names(text, [("Aarav", "child")], {"activity": "Cricket", "kind": "sport", "usual_start": start, "people": ["Aarav"]})[2]
    assert "6:30 PM" in f("aarav 6.30 cricket, school 8-2")[0] and "6:30 PM" in f("Aarav cricket at 6:30")[0]
    assert not f("Aarav cricket at 6:30 pm") and not f("Aarav cricket shaam 6:30 baje") and not f("Aarav cricket 5 to 6:30 pm", "17:00") and not f("Aarav cricket at 6:30", "06:30")


def test_the_gym_is_indoors_and_dad_is_an_elder():
    people, plans, warnings = _names("Dad gym at 7 and walk at 8 am", [("Dad", "healthy_adult")], {"activity": "Gym", "usual_start": "07:00", "people": ["Dad"]},
                                     {"activity": "Walk", "usual_start": "08:00", "people": ["Dad"]})
    assert [p["activity"] for p in plans] == ["Walk"] and "gym" in warnings[0] and people[0]["type"] == "elder"


def test_a_lost_answer_is_asked_for_again():
    """Live: 1 plan in 4 fell back to rules after 10 s, with nothing from the model."""
    reason = "Move Papa's walk to 3 PM, when PM2.5 falls from about 92 to 43."
    client, patched = real_strands({"decisions": [{"id": "a1", "busy": [], "status": "moved", "start": "15:00", "reason": reason}]})
    answer, calls = client.converse_stream, []

    def first_one_rambles(**request):
        calls.append(request)
        if len(calls) > 1:
            return answer(**request)
        return {"stream": iter([{"messageStart": {"role": "assistant"}}, {"contentBlockDelta": {"delta": {"text": "la la la"}, "contentBlockIndex": 0}},
                                {"contentBlockStop": {"contentBlockIndex": 0}}, {"messageStop": {"stopReason": "max_tokens"}}]), "ResponseMetadata": {"RequestId": "x"}}
    client.converse_stream = first_one_rambles
    with patched:
        (walk,), used = agent_mod.plan_with_agent(planner.plan_day(PEOPLE, [plan()], DELHI), "2026-12-19", "Delhi")
    assert used and walk["reason_source"] == "agent" and len(calls) == 2
    assert calls[0]["inferenceConfig"]["maxTokens"] < 700


def test_possessives_and_husbands():
    assert planner._whose(["Me", "kids"]) == "your and kids'" and planner._whose(["Mummy", "Papa"]) == "Mummy and Papa's" and planner._whose(["Me"]) == "your"
    people, _, _ = _names("My husband drives to work at 9", [("husband", "elder")], {"activity": "Drive to work", "kind": "commute", "usual_start": "09:00", "people": ["husband"]})
    assert people[0]["type"] == "healthy_adult"
    people, _, _ = _names("My husband, 72, walks at 9", [("husband", "elder")], {"activity": "Walk", "usual_start": "09:00", "people": ["husband"]})
    assert people[0]["type"] == "elder"

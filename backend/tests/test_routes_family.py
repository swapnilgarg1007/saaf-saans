"""Routes and the morning email. Stubber checks every request and reply against AWS's own API definitions."""
import json
import os
import sys
from datetime import datetime, timezone

import pytest
from botocore.stub import ANY, Stubber

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import boto3  # noqa: E402

import family  # noqa: E402
import handler  # noqa: E402
import routes  # noqa: E402

HOME = [77.2090, 28.6139]
FAKE = {"region_name": "ap-southeast-2", "aws_access_key_id": "x", "aws_secret_access_key": "x"}


def reply(line, fc=5):
    ped = {"AfterTravelSteps": [], "Arrival": {"Place": {"Position": HOME}}, "Departure": {"Place": {"Position": HOME}}, "Notices": [], "PassThroughWaypoints": [], "TravelSteps": [],
           "Spans": [{"FunctionalClassification": fc, "Distance": round(sum(routes.metres(a, b) for a, b in zip(line, line[1:])))}]}
    return {"LegGeometryFormat": "Simple", "Notices": [], "PricingBucket": "Core",
            "Routes": [{"MajorRoadLabels": [], "Legs": [{"Geometry": {"LineString": line}, "TravelMode": "Pedestrian", "Type": "Pedestrian", "PedestrianLegDetails": ped}]}]}


class FakeRoutes:
    """Answers like Amazon Location, through Stubber so the shapes are checked. Streets heading north are main roads."""

    def calculate_routes(self, **kw):
        client = boto3.client("geo-routes", **FAKE)
        stops = [w["Position"] for w in kw["Waypoints"]]
        line = [kw["Origin"], *stops, kw["Destination"]]
        with Stubber(client) as stub:
            stub.add_response("calculate_routes", reply(line, 2 if stops[0][1] > HOME[1] + 0.003 and len(stops) == 2 and stops[1][1] > HOME[1] + 0.003 else 5), kw)
            return client.calculate_routes(**kw)


def places(items):
    client = boto3.client("geo-places", **FAKE)
    stub = Stubber(client)
    stub.add_response("search_nearby", {"PricingBucket": "Core", "ResultItems": items},
                      {"QueryPosition": ANY, "QueryRadius": ANY, "MaxResults": 10, "Filter": {"IncludeCategories": routes.PARKS, "IncludeCountries": ["IND"]}, "PoliticalView": "IND"})
    stub.activate()
    return client


def test_a_loop_is_about_as_long_as_asked_and_prefers_the_park():
    park = routes._move(HOME, 200, 500)
    got = routes.suggest(HOME[1], HOME[0], "walk", 30, False, places([{"PlaceId": "p", "PlaceType": "PointOfInterest", "Title": "Nehru Park", "Position": park}]), FakeRoutes())
    assert got[0]["name"] == "Loop by Nehru Park" and got[0]["main_road_pct"] == 0
    for r in got:
        assert r["line"][0] == r["line"][-1] == HOME
    straight = routes.target_metres("walk", 30, False) / routes.STREETS
    assert abs(got[0]["distance_m"] - straight) < straight * 0.05


def test_without_a_park_it_keeps_off_main_roads():
    got = routes.suggest(HOME[1], HOME[0], "jog", 30, False, places([]), FakeRoutes())
    assert got[0]["park"] is None and got[0]["main_road_pct"] == 0
    assert got[-1]["main_road_pct"] == 100  # the loop on the big road comes last


def test_a_park_too_far_for_the_time_is_not_used():
    assert routes.park_loop(HOME, routes._move(HOME, 90, 2500), routes.target_metres("walk", 15, True)) is None
    assert routes.target_metres("walk", 30, True) < routes.target_metres("walk", 30, False) < routes.target_metres("jog", 30, False)


def test_route_requests_are_checked_and_failures_are_plain(monkeypatch, capsys):
    ask = lambda body: handler.lambda_handler({"rawPath": "/route", "body": json.dumps(body)}, None)  # noqa: E731
    good = {"lat": 28.6139, "lon": 77.209, "mode": "walk", "minutes": 30}
    for bad in ({}, {**good, "lat": 51.5, "lon": 0}, {**good, "mode": "fly"}, {**good, "minutes": 500}, {**good, "lat": "x"}):
        assert ask(bad)["statusCode"] == 400
    monkeypatch.setattr(routes, "suggest", lambda *a: (_ for _ in ()).throw(RuntimeError("at 28.6139, 77.209")))
    got = ask(good)
    assert got["statusCode"] == 503 and "28.6" not in got["body"] + capsys.readouterr().out  # the location isn't logged
    monkeypatch.setattr(routes, "suggest", lambda *a: (_ for _ in ()).throw(routes.NoRoute()))
    assert ask(good)["statusCode"] == 404


def test_the_map_uses_the_india_view_and_our_key(monkeypatch):
    client = boto3.client("location", **FAKE)
    stub = Stubber(client)
    now = datetime.now(timezone.utc)
    stub.add_response("describe_key", {"Key": "v1.public.abc", "KeyArn": "arn:aws:geo:ap-southeast-2:123456789012:api-key/m", "KeyName": "m", "CreateTime": now, "ExpireTime": now, "UpdateTime": now,
                                       "Restrictions": {"AllowActions": ["geo-maps:GetTile"], "AllowResources": ["arn:aws:geo-maps:ap-southeast-2::provider/default"]}}, {"KeyName": "m"})
    stub.activate()
    monkeypatch.setenv("MAP_KEY_NAME", "m")
    monkeypatch.setattr(routes, "_client", lambda name: client)
    url = routes.map_style()
    assert "political-view=IND" in url and url.endswith("key=v1.public.abc") and routes.map_style() == url


# ---------- The morning email ----------
with open(os.path.join(os.path.dirname(__file__), "..", "sample_request.json"), encoding="utf-8") as f:
    REQ = json.load(f)


class FakeTable:
    def __init__(self):
        self.items = {}

    def put_item(self, Item):
        self.items[Item["plan_id"]] = dict(Item)

    def get_item(self, Key):
        item = self.items.get(Key["plan_id"])
        return {"Item": dict(item)} if item else {}

    def delete_item(self, Key):
        self.items.pop(Key["plan_id"], None)

    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues, ReturnValues=None):
        item = self.items.setdefault(Key["plan_id"], dict(Key))
        if ":n" in ExpressionAttributeValues:
            item["used"] = item.get("used", 0) + ExpressionAttributeValues[":n"]
        if ":d" in ExpressionAttributeValues:
            item["sent_on"] = ExpressionAttributeValues[":d"]
        return {"Attributes": item}

    def scan(self, FilterExpression, **kw):
        return {"Items": [dict(i) for k, i in self.items.items() if k.startswith("family#")]}


class FakeSns:
    def __init__(self):
        self.subscribed, self.sent, self.left, self.filters = [], [], [], {}
        self.exceptions = boto3.client("sns", **FAKE).exceptions

    def _real(self, op, out, kw):
        client = boto3.client("sns", **FAKE)
        with Stubber(client) as stub:
            stub.add_response(op, out, kw)
            return getattr(client, op)(**kw)

    def subscribe(self, **kw):
        rule = kw["Attributes"]["FilterPolicy"]
        if self.filters.setdefault(kw["Endpoint"], rule) != rule:  # what SNS does for the same inbox with another filter
            raise self.exceptions.InvalidParameterException({"Error": {"Code": "InvalidParameter"}}, "Subscribe")
        self.subscribed.append(kw)
        return self._real("subscribe", {"SubscriptionArn": f"arn:aws:sns:ap-southeast-2:123456789012:t:{len(self.subscribed)}"}, kw)

    def publish(self, **kw):
        self.sent.append(kw)
        return self._real("publish", {"MessageId": "1"}, kw)

    def unsubscribe(self, **kw):
        self.left.append(kw["SubscriptionArn"])


@pytest.fixture
def mail(monkeypatch):
    table, sns = FakeTable(), FakeSns()
    monkeypatch.setenv("TABLE_NAME", "plans")
    monkeypatch.setenv("MORNING_TOPIC", "arn:aws:sns:ap-southeast-2:123456789012:t")
    monkeypatch.setenv("SITE_URL", "https://example.com")
    monkeypatch.setattr(family, "_table", lambda: table)
    monkeypatch.setattr(family, "_sns", lambda: sns)
    monkeypatch.setattr(handler, "_save", lambda req, result: "11111111-2222-3333-4444-555555555555")
    plan = handler._rules_plan
    monkeypatch.setattr(handler, "_rules_plan", lambda req: plan({**req, "replay": True}))  # the saved Delhi day, offline
    return table, sns


def post(path, body):
    got = handler.lambda_handler({"rawPath": path, "body": json.dumps(body)}, None)
    return got["statusCode"], json.loads(got["body"])


def test_everyone_gets_the_whole_familys_day(mail):
    table, sns = mail
    status, got = post("/family", {"request": REQ, "emails": ["Papa@Example.com", "meera@example.com", "papa@example.com"]})
    assert status == 200 and [s["Endpoint"] for s in sns.subscribed] == ["papa@example.com", "meera@example.com"]
    assert handler.lambda_handler({"morning": True}, None) == {"families": 1}
    assert len(sns.sent) == 2 and sns.sent[0]["Message"] == sns.sent[1]["Message"]
    text = sns.sent[0]["Message"]
    for p in REQ["people"]:
        assert p["name"] in text
    assert "3 PM to 3:45 PM, usually 7 AM. PM2.5 about 41." in text and "https://example.com/?plan=1111" in text
    assert "asthma" not in (text + sns.sent[0]["Subject"]).lower()  # health details stay out of the email
    # Each message is addressed to one inbox, and matches that inbox's filter.
    wanted = [json.loads(s["Attributes"]["FilterPolicy"])["to"][0] for s in sns.subscribed]
    assert [m["MessageAttributes"]["to"]["StringValue"] for m in sns.sent] == wanted
    assert handler.lambda_handler({"morning": True}, None) == {"families": 0}  # never twice in a day


def test_changing_and_stopping(mail):
    table, sns = mail
    fid = post("/family", {"request": REQ, "emails": ["a@example.com", "b@example.com"]})[1]["family_id"]
    assert post("/family", {"request": REQ, "emails": ["a@example.com"], "family_id": fid})[1]["family_id"] == fid
    assert len(sns.left) == 1  # b was taken out
    for _ in range(family.SENDS_PER_DAY):
        assert post("/family/send", {"family_id": fid})[0] == 200
    assert post("/family/send", {"family_id": fid})[0] == 409
    assert post("/family/stop", {"family_id": fid})[0] == 200
    assert f"family#{fid}" not in table.items and post("/family/send", {"family_id": fid})[0] == 409


def test_bad_emails_and_floods_are_refused(mail, monkeypatch):
    for emails in (None, [], ["nope"], ["a@b.com\nBcc: x@y.com"], ["a@b.com"] * 7, [5]):
        assert post("/family", {"request": REQ, "emails": emails})[0] == 400
    monkeypatch.setattr(family, "NEW_PER_DAY", 1)
    assert post("/family", {"request": REQ, "emails": ["a@b.com", "c@d.com"]})[0] == 409
    assert mail[1].subscribed == []


def test_another_family_cannot_write_to_a_confirmed_inbox(mail):
    table, sns = mail
    post("/family", {"request": REQ, "emails": ["a@example.com"]})
    assert post("/family", {"request": REQ, "emails": ["a@example.com"]})[0] == 409
    status, got = post("/family", {"request": REQ, "emails": ["a@example.com", "b@example.com"]})
    assert status == 200 and got["emails"] == ["b@example.com"] and got["left_out"] == ["a@example.com"]


def test_one_broken_family_does_not_stop_the_rest(mail):
    table, sns = mail
    post("/family", {"request": REQ, "emails": ["a@example.com"]})
    table.items["family#broken"] = {"plan_id": "family#broken", "expires_at": 9999999999, "request": "{", "emails": "[]", "arns": "{}"}
    with pytest.raises(RuntimeError):  # so EventBridge tries again
        handler.lambda_handler({"morning": True}, None)
    assert len(sns.sent) == 1


def test_without_setup_the_rest_still_works(monkeypatch):
    monkeypatch.delenv("MORNING_TOPIC", raising=False)
    assert post("/family", {"request": REQ, "emails": ["a@example.com"]})[0] == 503

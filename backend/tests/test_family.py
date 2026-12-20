"""The family's morning email. Stubber checks every SNS request against AWS's own API definitions."""
import json
import os
import sys

import pytest
from botocore.stub import Stubber

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import boto3  # noqa: E402

import family  # noqa: E402
import handler  # noqa: E402

FAKE = {"region_name": "ap-southeast-2", "aws_access_key_id": "x", "aws_secret_access_key": "x"}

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

    def get_subscription_attributes(self, **kw):
        n = kw["SubscriptionArn"].rsplit(":", 1)[-1]
        if n == "3":
            raise self.exceptions.NotFoundException({"Error": {"Code": "NotFound"}}, "GetSubscriptionAttributes")
        return self._real("get_subscription_attributes", {"Attributes": {"PendingConfirmation": "false" if n == "1" else "true"}}, kw)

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
    assert "3 PM to 3:45 PM, usually 7 AM. PM2.5 about 43." in text and "https://example.com/?plan=1111" in text
    assert "asthma" not in (text + sns.sent[0]["Subject"]).lower()  # health details stay out of the email
    # Each message is addressed to one inbox, and matches that inbox's filter.
    wanted = [json.loads(s["Attributes"]["FilterPolicy"])["to"][0] for s in sns.subscribed]
    assert [m["MessageAttributes"]["to"]["StringValue"] for m in sns.sent] == wanted
    assert handler.lambda_handler({"morning": True}, None) == {"families": 0}  # never twice in a day


def test_who_has_confirmed(mail):
    fid = post("/family", {"request": REQ, "emails": ["a@example.com", "b@example.com", "c@example.com"]})[1]["family_id"]
    status, got = post("/family/status", {"family_id": fid})
    assert status == 200 and [p["state"] for p in got["people"]] == ["on", "waiting", "off"]
    assert post("/family/status", {"family_id": "nope"})[0] == 404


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

"""Share links (DynamoDB read and write) and the warm-up path, with a fake table."""

import json
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import boto3  # noqa: E402

import handler  # noqa: E402

with open(os.path.join(os.path.dirname(__file__), "..", "sample_request.json"), encoding="utf-8") as f:
    REQ = json.load(f)


class FakeTable:
    def __init__(self):
        self.items = {}

    def put_item(self, Item):
        self.items[Item["plan_id"]] = dict(Item)

    def get_item(self, Key):
        item = self.items.get(Key["plan_id"])
        return {"Item": item} if item else {}


def call(method, path, body=None):
    resp = handler.lambda_handler({"rawPath": path, "requestContext": {"http": {"method": method}},
                                   "body": json.dumps(body) if body is not None else None}, None)
    return resp["statusCode"], json.loads(resp["body"])


def use_fake_table(monkeypatch):
    table = FakeTable()

    class FakeResource:
        def Table(self, name):
            return table
    monkeypatch.setattr(boto3, "resource", lambda *a, **k: FakeResource())
    monkeypatch.setattr(handler, "TABLE_NAME", "plans")
    return table


def share(req, planned):
    """What the browser does when the person taps Share: send back exactly what /plan returned."""
    planned = json.loads(json.dumps(planned))  # a trip through JSON, like the browser
    token = planned.pop("share_token")
    status, body = call("POST", "/share", {"request": req, "result": planned, "token": token})
    assert status == 200, body
    planned["share_id"] = body["share_id"]
    return planned


def test_plan_is_not_stored_until_shared(monkeypatch):
    table = use_fake_table(monkeypatch)
    status, planned = call("POST", "/plan", {**REQ, "replay": True, "no_agent": True})
    assert status == 200 and not table.items and "share_id" not in planned and planned["share_token"]


def test_share_rejects_a_changed_plan(monkeypatch):
    table = use_fake_table(monkeypatch)
    req = {**REQ, "replay": True, "no_agent": True}
    _, planned = call("POST", "/plan", req)
    token = planned.pop("share_token")
    planned["plans"][0]["reason"] = "Go out at 7 AM, the air is perfect."
    status, body = call("POST", "/share", {"request": req, "result": planned, "token": token})
    assert status == 400 and not table.items
    assert call("POST", "/share", {"request": req, "result": planned})[0] == 400


def test_plan_returns_a_share_id_that_opens_the_same_plan(monkeypatch):
    table = use_fake_table(monkeypatch)
    req = {**REQ, "replay": True, "no_agent": True}
    status, planned = call("POST", "/plan", req)
    planned = share(req, planned)
    assert planned["share_id"] in table.items
    status, shared = call("GET", f"/shared/{planned['share_id']}")
    assert status == 200
    assert shared["result"]["plans"] == planned["plans"]
    assert shared["result"]["share_id"] == planned["share_id"]
    assert shared["request"]["people"] == REQ["people"]
    assert shared["expires_at"] - time.time() > 6 * 86400


def test_expired_or_unknown_links_say_so(monkeypatch):
    table = use_fake_table(monkeypatch)
    req = {**REQ, "replay": True, "no_agent": True}
    planned = share(req, call("POST", "/plan", req)[1])
    table.items[planned["share_id"]]["expires_at"] = int(time.time()) - 10  # DynamoDB hasn't deleted it yet
    status, body = call("GET", f"/shared/{planned['share_id']}")
    assert status == 404 and "expired" in body["error"]
    assert call("GET", "/shared/00000000-0000-0000-0000-000000000000")[0] == 404
    assert call("GET", "/shared/not-a-uuid")[0] == 404


def test_no_table_means_no_share_link(monkeypatch):
    monkeypatch.setattr(handler, "TABLE_NAME", None)
    status, planned = call("POST", "/plan", {**REQ, "replay": True, "no_agent": True})
    assert status == 200 and "share_id" not in planned and "share_token" not in planned


def test_warm_up_from_schedule_and_from_the_page():
    assert handler.lambda_handler({"warm": True}, None)["statusCode"] == 200
    assert call("GET", "/warm")[0] == 200
    assert call("GET", "/nothing")[0] == 404

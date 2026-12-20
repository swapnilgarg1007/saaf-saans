"""The walking map. Stubber checks every request and reply against AWS's own API definitions."""
import json
import os
import sys
from datetime import datetime, timezone

import pytest
from botocore.stub import ANY, Stubber

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import boto3  # noqa: E402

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




def test_aws_failing_is_not_the_same_as_no_route(monkeypatch):
    class Down:
        def calculate_routes(self, **kw):
            raise RuntimeError("AccessDenied")

        def search_nearby(self, **kw):
            raise RuntimeError("AccessDenied")

    class Empty(Down):
        def calculate_routes(self, **kw):
            return {"Routes": []}

    body = json.dumps({"lat": 28.6139, "lon": 77.209, "mode": "walk", "minutes": 30})
    for client, status in ((Down(), 503), (Empty(), 404)):
        monkeypatch.setattr(routes, "_client", lambda name, c=client: c)
        assert handler.lambda_handler({"rawPath": "/route", "body": body}, None)["statusCode"] == status


def test_walking_requests_leave_out_what_aws_refuses_and_fall_back_to_a_plain_route(capsys):
    """Live on 20 December: every request asked for the shortest route, which walking doesn't have, and all of them failed."""
    from botocore.exceptions import ClientError
    asked = []

    class Picky(FakeRoutes):
        def calculate_routes(self, **kw):
            asked.append(kw)
            if "OptimizeRoutingFor" in kw or "SpanAdditionalFeatures" in kw:
                raise ClientError({"Error": {"Code": "ValidationException", "Message": "bad option near 28.6139, 77.209"}}, "CalculateRoutes")
            return super().calculate_routes(**kw)

    got = routes.suggest(HOME[1], HOME[0], "walk", 30, False, places([]), Picky())
    assert len(got) == 3 and not any("OptimizeRoutingFor" in kw for kw in asked)
    said = capsys.readouterr().out
    assert "bad option" in said and "28" not in said and "77" not in said

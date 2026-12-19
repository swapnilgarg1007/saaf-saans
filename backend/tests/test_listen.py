"""Voice input: the signed Transcribe streaming URL."""
import json
import os
import sys
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
os.environ["USE_AGENT"] = "false"

from botocore.credentials import Credentials  # noqa: E402

import handler  # noqa: E402
import listen  # noqa: E402

CREDS = Credentials("AKIDEXAMPLE", "secret", "session-token").get_frozen_credentials()


def test_signed_url_targets_transcribe_streaming(monkeypatch):
    monkeypatch.setenv("TRANSCRIBE_REGION", "ap-southeast-2")
    url = listen.signed_url("hi", CREDS)
    parts = urlsplit(url)
    q = {k: v[0] for k, v in parse_qs(parts.query).items()}
    assert parts.scheme == "wss" and parts.netloc == "transcribestreaming.ap-southeast-2.amazonaws.com:8443"
    assert parts.path == "/stream-transcription-websocket"
    assert q["language-code"] == "hi-IN" and q["media-encoding"] == "pcm" and q["sample-rate"] == "16000"
    assert q["X-Amz-Credential"].endswith("/ap-southeast-2/transcribe/aws4_request")
    assert q["X-Amz-Security-Token"] == "session-token" and int(q["X-Amz-Expires"]) <= 300
    assert len(q["X-Amz-Signature"]) == 64


def test_auto_language_lets_transcribe_choose_english_or_hindi():
    q = {k: v[0] for k, v in parse_qs(urlsplit(listen.signed_url(credentials=CREDS)).query).items()}
    assert q["identify-language"] == "true" and q["language-options"] == "en-IN,hi-IN"
    assert q["preferred-language"] == "en-IN" and "language-code" not in q
    assert "identify-language" in listen.signed_url("fr", CREDS)


def test_listen_route_defaults_to_auto(monkeypatch):
    monkeypatch.setattr(listen, "signed_url", lambda lang: f"wss://example/{lang}")
    resp = handler.lambda_handler({"rawPath": "/listen", "requestContext": {"http": {"method": "POST"}}, "body": "{}"}, None)
    assert json.loads(resp["body"])["url"] == "wss://example/auto"


def test_listen_route(monkeypatch):
    monkeypatch.setattr(listen, "signed_url", lambda lang: f"wss://example/{lang}")
    resp = handler.lambda_handler({"rawPath": "/listen", "requestContext": {"http": {"method": "POST"}},
                                   "body": json.dumps({"lang": "hi"})}, None)
    body = json.loads(resp["body"])
    assert resp["statusCode"] == 200 and body["url"] == "wss://example/hi" and body["language"] == "hi-IN"
    assert body["max_seconds"] == 60


def test_listen_route_when_signing_fails(monkeypatch):
    def boom(lang):
        raise RuntimeError("no creds")
    monkeypatch.setattr(listen, "signed_url", boom)
    resp = handler.lambda_handler({"rawPath": "/listen", "requestContext": {"http": {"method": "POST"}},
                                   "body": "{}"}, None)
    assert resp["statusCode"] == 503 and "type instead" in json.loads(resp["body"])["error"]

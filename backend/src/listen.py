"""Voice input: a short-lived signed URL for Amazon Transcribe streaming.

The browser opens a WebSocket to Transcribe with this URL and streams the microphone
straight to AWS, so words appear as the person speaks. Only the URL leaves the Lambda:
it is signed with the function's role, valid for a few minutes, and allows nothing else.
"""
import os
from urllib.parse import urlencode

LANGUAGES = {"en": "en-IN", "hi": "hi-IN"}
AUTO = "auto"  # let Transcribe identify the language: Indian English or Hindi
SAMPLE_RATE = 16000
EXPIRES = 120  # seconds the URL can be used to open a connection (Transcribe allows up to 300)


def region() -> str:
    return os.environ.get("TRANSCRIBE_REGION") or os.environ.get("BEDROCK_REGION") or os.environ.get("AWS_REGION") or "ap-southeast-2"


def signed_url(lang: str = AUTO, credentials=None) -> str:
    """wss:// URL for StartStreamTranscriptionWebSocket, signed with SigV4 query auth."""
    from botocore.auth import SigV4QueryAuth
    from botocore.awsrequest import AWSRequest

    if credentials is None:
        import boto3
        credentials = boto3.Session().get_credentials()
        if credentials is None:
            raise RuntimeError("No AWS credentials")
        credentials = credentials.get_frozen_credentials()
    reg = region()
    params = {"media-encoding": "pcm", "sample-rate": str(SAMPLE_RATE)}
    if lang in LANGUAGES:
        params["language-code"] = LANGUAGES[lang]
    else:
        # Transcribe needs about a second of speech to tell the two apart; English is the better first guess.
        params.update({"identify-language": "true", "language-options": "en-IN,hi-IN", "preferred-language": "en-IN"})
    url = f"wss://transcribestreaming.{reg}.amazonaws.com:8443/stream-transcription-websocket?{urlencode(params)}"
    request = AWSRequest(method="GET", url=url)
    SigV4QueryAuth(credentials, "transcribe", reg, expires=EXPIRES).add_auth(request)
    return request.url

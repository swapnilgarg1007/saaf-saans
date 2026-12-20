"""How the app talks to Bedrock: quick, with a time limit, and a structured answer on the first call."""
import os
from concurrent.futures import ThreadPoolExecutor

MODEL_ID = os.environ.get("MODEL_ID", "amazon.nova-pro-v1:0")
# API Gateway gives up at 30 seconds, and the forecast and station are fetched first.
# Past this the family gets the rules' plan, which is better than an error page.
DEADLINE_S = 14


def model(temperature: float, force_tool: bool = False, max_tokens: int = 1500):
    """force_tool: make the model answer through the structured-output tool straight away. Left to
    itself, Nova often writes the answer as text first, and Strands then has to ask a second time."""
    from botocore.config import Config
    from strands.models import BedrockModel

    class Forced(BedrockModel):
        def stream(self, messages, tool_specs=None, system_prompt=None, *, tool_choice=None, **kwargs):
            if tool_specs and tool_choice is None:
                tool_choice = {"any": {}}
            return super().stream(messages, tool_specs, system_prompt, tool_choice=tool_choice, **kwargs)

    region = os.environ.get("BEDROCK_REGION") or os.environ.get("AWS_REGION", "us-east-1")
    return (Forced if force_tool else BedrockModel)(
        model_id=MODEL_ID, region_name=region, temperature=temperature, max_tokens=max_tokens,
        boto_client_config=Config(connect_timeout=3, read_timeout=DEADLINE_S, retries={"max_attempts": 1}))


def retries():
    """One quick retry if Bedrock is busy. The Strands default waits 4, 8, 16... seconds."""
    from strands import ModelRetryStrategy
    return ModelRetryStrategy(max_attempts=2, initial_delay=1, max_delay=2)


def within_deadline(call, seconds: float = DEADLINE_S):
    """Run call() and return its result, or raise TimeoutError once the time is up."""
    pool = ThreadPoolExecutor(max_workers=1)
    try:
        return pool.submit(call).result(timeout=seconds)
    finally:
        pool.shutdown(wait=False, cancel_futures=True)


def twice(call):
    """call(attempt), once more if it fails. The reason goes to CloudWatch either way."""
    try:
        return call(1)
    except Exception as e:
        print(f"agent attempt 1 failed: {type(e).__name__}: {str(e)[:200]}")
        return call(2)

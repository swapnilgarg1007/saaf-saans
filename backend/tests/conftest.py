"""Keep every test offline, even on a laptop with AWS credentials.

handler.py reads USE_AGENT when it is first imported, so it has to be set before any test file loads.
"""
import os

os.environ["USE_AGENT"] = "false"

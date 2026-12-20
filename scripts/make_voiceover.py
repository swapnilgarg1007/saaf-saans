"""Make the demo video's voice-over with Amazon Polly, one file per scene.

Put this file in backend/, turn on your venv, make sure `aws login` is fresh, then:
    python make_voiceover.py            # every scene
    python make_voiceover.py 4 8a       # only these scenes (after editing their lines)

Files go to backend/voiceover/ as scene_1.mp3, scene_2.mp3, ... (*.mp3 is in .gitignore).
The lines match the shot list in "Saaf Saans: demo video script". Edit SCENES to change them.
Cost: the whole script is about 2,000 characters, a fraction of a cent on Polly neural.
"""
import json
import os
import sys

import boto3
from botocore.exceptions import ClientError

REGION = os.environ.get("AWS_REGION", "ap-southeast-2")
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "voiceover")

# Kajal is the same Indian English/Hindi voice the app uses; Raveena is the fallback.
VOICES = [("Kajal", "neural"), ("Raveena", "standard")]
RATE = "95%"          # a touch slower than normal reads better over a screen recording
PAUSE = '<break time="350ms"/>'

NAME = "साफ़ साँस"   # Devanagari, so Polly says "Saaf Saans" properly
PM25 = '<sub alias="P M two point five">PM2.5</sub>'
AWS = '<sub alias="A W S">AWS</sub>'

SCENES = {
    "1": [
        "It's 6:30 on a December morning in Delhi.",
        "Aarav is heading to cricket practice, and Papa, who has asthma, is starting his walk.",
        "This is one of the smoggiest times of the day, and nobody has told them.",
    ],
    "2": [
        "In winter, cold still air traps smog near the ground in the morning.",
        "By the afternoon, there's often half as much.",
        f"{NAME} turns that forecast into a plan.",
        "Your day, rescheduled around the smog.",
    ],
    "3": [
        "Meera just describes her family's day, the way she'd say it.",
        "Amazon Nova Pro on Bedrock turns it into people, health needs and plans: "
        "Papa's asthma, Aarav's school hours, her own commute.",
        "She can check and change anything.",
    ],
    "4": [
        "One tap.",
        f"Papa's walk moves from 7 AM to 3 PM, when {PM25} falls from 92 to 43. Less than half.",
        "Aarav's cricket moves to after school, because the plan works around his school hours.",
        "Meera's office starts when it starts, so her commute stays at 9, with a mask.",
        "Every change comes with one line a parent understands.",
    ],
    "5": [
        "But Papa won't read an app.",
        f"So {NAME} speaks to him, in Hindi.",
    ],
    "6": [
        "Meera sends the plan on WhatsApp.",
        "Papa opens it on his own phone and hears it. No account, and no app to install.",
    ],
    "7": [
        "And if plans change, just ask.",
    ],
    "7b": [
        "And before Papa heads out, Amazon Location Service finds him a loop nearby.",
    ],
    "8a": [
        f"It all runs on {AWS}.",
        "Amplify hosts the app.",
        '<sub alias="A P I">API</sub> Gateway and Lambda run the backend, deployed with '
        '<sub alias="Sam">SAM</sub>.',
        'Fixed rules score every hour against India\'s <sub alias="C P C B">CPCB</sub> air quality bands.',
        "A Strands agent on Nova Pro chooses between the safe times and explains why, "
        "and code checks every time and number it writes.",
        'Polly speaks, <sub alias="Dynamo D B">DynamoDB</sub> keeps share links for seven days, '
        'and <sub alias="Event Bridge">EventBridge</sub> keeps it fast.',
    ],
    "8b": [
        f"{NAME}.",
        "Your day, rescheduled around the smog.",
        "Because the cleanest breath of the day shouldn't be left to luck.",
    ],
}


def ssml(lines, with_rate=True):
    body = PAUSE.join(lines)
    if with_rate:
        body = f'<prosody rate="{RATE}">{body}</prosody>'
    return f"<speak>{body}</speak>"


def synth(polly, lines, **extra):
    """Try Kajal neural first, then Raveena standard; drop <prosody> if a voice rejects it."""
    last_err = None
    for voice, engine in VOICES:
        for with_rate in (True, False):
            try:
                resp = polly.synthesize_speech(
                    Engine=engine, VoiceId=voice, LanguageCode="en-IN",
                    TextType="ssml", Text=ssml(lines, with_rate), **extra,
                )
                return resp["AudioStream"].read(), voice, engine
            except ClientError as err:
                last_err = err
    raise last_err


def seconds(polly, lines):
    """Length of the clip, from Polly's word timings (last word start + a short tail)."""
    marks, _, _ = synth(polly, lines, OutputFormat="json", SpeechMarkTypes=["word"])
    times = [json.loads(row)["time"] for row in marks.decode("utf-8").splitlines() if row.strip()]
    return (times[-1] / 1000 + 0.6) if times else 0.0


def main():
    wanted = sys.argv[1:] or list(SCENES)
    unknown = [s for s in wanted if s not in SCENES]
    if unknown:
        sys.exit(f"Unknown scene(s): {', '.join(unknown)}. Choose from: {', '.join(SCENES)}")

    polly = boto3.client("polly", region_name=REGION)
    os.makedirs(OUT_DIR, exist_ok=True)
    total = 0.0
    for scene in wanted:
        audio, voice, engine = synth(polly, SCENES[scene], OutputFormat="mp3", SampleRate="24000")
        path = os.path.join(OUT_DIR, f"scene_{scene}.mp3")
        with open(path, "wb") as f:
            f.write(audio)
        length = seconds(polly, SCENES[scene])
        total += length
        print(f"scene {scene:>2}: {length:5.1f} s  ({voice} {engine})  -> {path}")
    print(f"total voice-over: {total:.1f} s (Polly's Hindi line in scene 5 plays from the app on top)")


if __name__ == "__main__":
    main()

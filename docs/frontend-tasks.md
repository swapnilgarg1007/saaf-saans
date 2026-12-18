# Frontend tasks: plain-words input and Hindi voice

The backend for both features is done and tested. See `backend/README.md` → API for the exact formats.
Keep the existing form and flow; these are additions.

## 1. "Describe your day" box (uses `POST /parse`)

- Put it **above the form**, with the heading "Describe your family's day" and a textarea (max 1000 characters).
  Placeholder: *Papa has asthma and walks at 7. Aarav has cricket 6:30 till 8, school 8 to 2. I cycle to office at 9.*
- Add a **"Fill the form"** button. It calls `/parse` with `{ text }` and shows a loading state ("Reading your day…").
- On success, **replace people and plans in the form** with the response, then scroll to the form so the family can
  check it. **Don't plan automatically**: they press "Plan my day" themselves.
- Show `warnings` (if any) as a small note under the box.
- On an error (400/503), show `error` and leave the form as it was.
- **Mock mode:** return a canned response built from `sample-request.json` (people + plans, `warnings: []`).
- In `api.js`, add `parseDay(text)`, using the same timeout and error handling as `planDay`.

## 2. 🔊 "Sunao" voice button (uses `POST /speak`)

- On **each plan card**, add a small button "🔊 Sunao" (aria-label "Play this plan in Hindi") that plays the
  briefing for the **first person on that plan**: `{ plans: result.plans, person: plan.people[0], lang: "hi" }`.
- Also add one **"🔊 Family briefing"** button near the summary line (no `person`).
- A small **EN / हिं** toggle next to it, which sets `lang` (default `hi`).
- Play the audio with `new Audio("data:audio/mpeg;base64," + audio_base64).play()`. Show a "Playing…" state and
  allow stopping it.
- Always show the returned **`text`** under the button while it plays (captions help in a silent video and for
  accessibility). If `audio_base64` is `null`, show the text and the `error`.
- **Mock mode:** return `{ text: "<a Hindi line>", audio_base64: null, error: "Voice needs the live API." }`.
- In `api.js`, add `speak(plans, person, lang)`.

## 3. Small fixes

- The first click on **"Load Meera's example"** right after the page loads sometimes does nothing (the second click works).
  Please check this; it must work the first time in the video.
- Footer "Built on AWS" line: add **Amazon Polly**.

## Done when

- `npm run build` passes, and both features work in mock mode and against the live API.
- On a phone-width screen the textarea and the buttons fit and are easy to tap.

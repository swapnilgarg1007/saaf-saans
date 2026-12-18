# Frontend tasks: done

Claude built these on 18 Dec, so they no longer need doing:

- **Hero "smog sky":** a real saved Delhi forecast drawn as a 24-hour curve, with Papa's walk moving from 7 AM to 3 PM (`SmogSky.jsx`).
- **"Tell us about your family's day":** plain words → `/parse` → fills the form for the family to check (`DescribeDay.jsx`).
- **"Hear the plan":** हिंदी / English switch, a whole-family briefing and a "Play for …" button on each card, with captions (`VoiceButton.jsx`, `/speak`).
- **Before/after bars** on moved plans, with CPCB category names (`PlanCard.jsx`).
- **Smaller changes:** a haze loading animation, a sticky "Ask about this plan" panel on desktop, Amazon Polly added to the footer, and mock mode for the new features.

## If you change the frontend

- Run `npm test` and `npm run build` before pushing.
- Keep green, amber and red for air quality only.
- The "Load Meera's example" first-click problem didn't reproduce in automated browser tests. If you still see it by hand, note the browser and steps.

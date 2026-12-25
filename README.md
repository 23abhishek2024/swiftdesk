# SwiftDesk

A computer-use agent built for low latency. It watches your screen, listens to you, thinks and acts **at the same time**, instead of the usual screenshot → wait → act loop.

## Setup (Windows)

Needs Node.js 20.12+ and Google Chrome.

```
npm install
copy .env.example .env
```

Add your Gemini API key to `.env`.

## Run

```
npm start
```

1. A small SwiftDesk window opens. Click **Share screen and listen**.
2. Choose **Entire screen**, then allow the microphone.
3. Keep the SwiftDesk window at the right edge of the screen, not covered.
4. Speak, for example "open notepad and type hello".

**To stop a task:** say "stop", or push the mouse into the top-left corner of the screen. **To end listening and screen sharing:** press the Stop button.

It controls your real mouse and keyboard, and sends screenshots to Google's Gemini API while a task is running. Close anything private first. It works on the main monitor only.

## Commands

| Command | What it does |
|---|---|
| `npm start` | Runs the agent on your desktop |
| `npm test` | Tests the engine. No key needed. |
| `npm run check` | Checks the key and the model's speed from your network |
| `npm run tune` | Compares image detail levels (speed and accuracy) |
| `npm run bench` | Compares the traditional loop with this agent on 5 tasks |
| `npm run bench:mock` | Same, with a fake model. Its times are not real results. |

## Where things are

| File | Job |
|---|---|
| `src/core/agent.js` | The four concurrent loops |
| `src/core/latestSlot.js` | Back pressure: keep only the newest frame |
| `src/core/frame.js` | Change detection and stale-click check |
| `src/core/intent.js` | Instruction versions, "stop" |
| `src/core/endpointer.js` | Decides when you have finished speaking |
| `src/core/reflex.js` | Simple commands that run without the model |
| `src/core/commandParser.js` | Runs each command as soon as it is fully streamed |
| `src/model/hedged.js` | Second request when the model is slow |
| `src/core/commands.js` | The list of allowed actions |
| `src/core/baseline.js` | The traditional loop, for comparison |
| `src/server.js` | Connects the browser window to the agent |
| `src/env/desktop.js` | Real mouse and keyboard |
| `public/` | Screen capture, voice, status window |
| `ARCHITECTURE.md` | How it works and why |
| `BENCHMARKS.md` | Results and findings |
| `bench/` | Test page, 5 tasks, runner, report |

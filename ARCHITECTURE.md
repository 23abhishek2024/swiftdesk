# Architecture

## The idea

A traditional computer-use agent does one thing at a time: take a screenshot, send it, wait for the full reply, act, repeat. Every step waits for the one before it.

SwiftDesk runs four loops at the same time. They share only three small things: the newest frame, the current instruction and a queue of actions.

```mermaid
flowchart LR
  S[Screen video] --> O[Observe]
  M[Microphone] --> L[Listen]
  O -->|newest changed frame| I[Infer]
  L -->|instruction + version| I
  L -->|simple command| Q
  I -->|commands, one by one| Q[Action queue]
  Q --> E[Execute]
  O -->|is the target still there?| E
  E --> K[Mouse and keyboard]
```

## Path of one instruction

1. Chrome captures the whole screen as video. A worker turns frames into JPEGs (up to 1280 px wide) and sends them over a local WebSocket.
2. Chrome's speech recognition sends partial text while the user is still talking.
3. When the words are stable for 450 ms, the model call starts, before the instruction is confirmed.
4. After 700 ms of silence the instruction is confirmed.
5. The model streams JSON commands. Each one goes into the queue when its closing brace arrives.
6. Before a click, the target area is compared with the frame the model saw. If it changed, the click is dropped and the model looks again.

## The four questions in the challenge

### 1. The screen is 30 FPS, the model handles about 2 FPS or less

`LatestSlot` holds exactly one value. A new frame overwrites the old one, so there is never a queue of old frames. The video track (buffer of 1), the frame decoder and the model call all follow the same rule. (`src/core/latestSlot.js`)

### 2. The UI changes while the model decides where to click

Each command remembers the frame it was based on. Before a click we compare that frame with the newest one in two places:

- a small box around the target: did the button move or change?
- the full row at that height: in a list, every "Restart" button looks the same, but the label far to the left does not.

If either changed, that command and the ones after it are dropped. A false alarm costs one model call. A miss costs a wrong click, so the check is strict. (`src/core/frame.js`)

### 3. The user changes the instruction mid-sentence

Every change in the words increases a version number. The running model call is cancelled and the queue is cleared. Each action also checks its version just before it runs. "Stop" is handled locally and never waits for the model. (`src/core/intent.js`)

### 4. Always aware, without burning credits

Frames are compared locally on a 640x360 grayscale copy, which is free. The model is called only when there is an active instruction and a decision to make. If the model answers `wait`, the agent sleeps until the screen changes. One task can start at most 10 model turns. When idle, it makes no calls.

## How the latency is reduced

| Technique | What it saves | Cost |
|---|---|---|
| Streaming parser | Acts on the first command while the rest is still arriving | None |
| Several commands per call | One model call per screen, not one per action | The later commands need the stale check |
| Speculative start | Overlaps the model with the silence at the end of speech | A wasted call when the user continues |
| Repairing small JSON mistakes | A whole extra model call when the model forgets a quote | None. Anything unclear is still rejected |
| Hedged requests | Cuts very slow replies: if there is no answer in 1.3 s, a second identical request starts and the first answer wins | Extra calls |
| Reflexes | Clear commands such as "open notepad" skip the model | Works only for a short, fixed list |
| Low image detail | Fewer image tokens | Less accurate on very small targets |
| Early connection | The HTTPS connection opens when the user starts to speak | None |

Speculative commands are held until the instruction is confirmed. A wrong guess can waste a call but can never cause a click.

Reflexes are switched off in the benchmark, because they do not use the model and would make the comparison unfair.

## Safety

- Only a fixed list of actions exists. There is no shell command. Combinations such as Alt+F4 are blocked.
- Three ways to stop: say "stop", press Stop, or push the mouse into the top-left corner.
- The server listens on localhost only and checks the origin of every connection. Without that check, any open website could control the PC.
- Text in the screenshot is marked as data in the prompt. This lowers the risk of prompt injection but does not remove it.

## Choices and trade-offs

- **WebSocket, not WebRTC.** The browser and the agent are on the same machine, so there is no network to adapt to. WebRTC would be the right choice for controlling a remote PC.
- **Own JSON format, not built-in tool calls.** We can act on each command as soon as it is complete.
- **One frame plus a text history, not a growing chat.** The prompt stays small in long tasks.
- **Node.js for everything.** One language in the browser and the agent.

## Known limits

- The first action depends mostly on the model's response time, which varied a lot on the free tier. See `BENCHMARKS.md`.
- The model sometimes points at the wrong place. Several commands per call are fast, but the later ones then run after a wrong click. The next model call can notice this, unless the model has already said it is done.
- Main monitor only.
- The area behind the SwiftDesk window is ignored.
- A screen change in the last few milliseconds before a click can still be missed, because the frame has not arrived yet.
- A fast agent can act before a late correction. In that case the new instruction starts from the changed screen.
- Chrome's speech recognition can mishear names.

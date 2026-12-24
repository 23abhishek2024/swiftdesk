# Benchmarks

SwiftDesk compared with the traditional loop, using the **same model** (`gemini-3.5-flash-lite`, free tier).

## Summary

| 15 runs each | Traditional loop | SwiftDesk (full) |
|---|---|---|
| Tasks passed | 12/15 | **15/15** |
| Full task, median | 5.6 s | **2.7 s** (52% less) |
| First action, median | 2.9 s | 2.7 s |
| First action, slowest | 7.6 s | **5.1 s** |
| Unwanted actions | 6 | **0** |

**Is it under one second?** Only partly.

- **Simple commands: yes.** On the real desktop with real voice, "open notepad" and two similar commands started 716 to 725 ms after the last recognised word. These run locally, without the model.
- **Tasks that need the model: no.** The best first action was 1.4 s, the median 2.7 s. The model's first answer alone took 0.85 to 5.4 s (median 1.7 s).
- **What is left in our own code is small.** From the model's answer to the action, the median was 35 ms.

## How it was measured

- Five fixed tasks on a local test page ([bench/app.html](bench/app.html)), 3 rounds, 4 modes, 60 runs. The order of the modes changes every round.
- Success is read from the state of the page, not from what the model says.
- Speech is simulated so that every mode hears the same thing: 250 ms per word, and an instruction is accepted after 700 ms of silence.
- **All times start at the last spoken word, so they include that silence.**
- All modes use the same model, image settings, base prompt and waiting rule after an action. The traditional loop asks for one command per call, SwiftDesk allows several.
- Local commands ("reflexes") are off here, because they skip the model.
- Laptop: Intel i7-12650H, Windows, Node 24. Run on 24 Dec 2026, 13:34 to 13:55 IST.

Run it yourself with `npm run bench -- --reps=3`. Raw data: [results/final.json](results/final.json).

## What each idea adds

Each mode adds one thing to the mode above it.

| Mode | Passed | First action, median | First action, slowest | Full task, median | Calls per task | Unwanted actions |
|---|---|---|---|---|---|---|
| Traditional loop | 12/15 | 2.86 s | 7.60 s | 5.59 s | 3.5 | 6 |
| Four concurrent loops | 15/15 | 3.26 s | 9.80 s | 3.26 s | 2.4 | 0 |
| + early start while speaking | 15/15 | **2.37 s** | 8.64 s | **2.43 s** | **2.2** | 0 |
| + second request when slow (full) | 15/15 | 2.66 s | **5.06 s** | 2.66 s | 3.5 | 0 |

Full task time counts successful runs only, so the 3 failed runs of the traditional loop are not in its number.

## By task

Median of 3 runs, full task time.

| Task | Traditional loop | SwiftDesk (full) |
|---|---|---|
| One click | **2.2 s** | 3.9 s |
| Click and type | 4.8 s | **2.6 s** |
| Multi-step form | 8.8 s | **1.8 s** |
| Page shifts while the model is thinking | failed 3 of 3 | **2.7 s** |
| User corrects the instruction | 7.6 s | **2.4 s** |

## Findings

1. **The biggest gain is fewer round trips, not a faster first click.** The form needs 5 model calls in the traditional loop and about 2 in SwiftDesk.
2. **For a single click there is no clear gain.** Both need one answer from the model, and its random speed decides. In this run the traditional loop was faster.
3. **Being fast is not enough.** When the page moved, the traditional loop restarted the wrong service in all 3 runs, and then reported success. SwiftDesk noticed the change in all 9 runs (3 modes) and clicked the right one.
4. **Starting early helps.** It lowered the median first action from 3.3 s to 2.4 s.
5. **A second request is a trade.** It cut the slowest first action from 8.6 s to 5.1 s, but the median did not improve and it used about 60% more calls. With a small quota I would switch it off (`HEDGE_AFTER_MS=60000`).
6. **Broken replies matter.** In 6 of the 45 SwiftDesk runs the model sent slightly broken JSON. All were repaired without asking again.
7. **Lower image detail was faster and still accurate.** With the levels taking turns, 4 rounds each:

| Image detail | Median | Slowest | Correct clicks |
|---|---|---|---|
| High | 5.5 s | 6.9 s | 4/4 |
| Medium | 3.8 s | 6.3 s | 4/4 |
| Low (used) | 1.9 s | 4.2 s | 4/4 |

## An earlier full run

I ran the same benchmark on the evening of 23 Dec ([results/evening.md](results/evening.md)). The model was slower then, and the code still had a bug that threw away some good replies. The timing of the traditional loop's first action also had a mistake in its favour. Both were fixed before the final run.

| 15 runs each | Traditional loop | SwiftDesk (full) |
|---|---|---|
| Tasks passed | 12/15 | 15/15 |
| Full task, median | 7.8 s | 3.8 s |
| First action, median | 4.1 s | 3.8 s |
| Unwanted actions | 6 | 0 |

The times changed, but the picture is the same: about half the time per task and no unwanted actions.

## Limits of this benchmark

- 3 rounds per task is a small sample, and the model's speed changes from minute to minute. Small differences between modes can be chance.
- The tasks are simple and run on a test page, not on many real apps.
- The speech is simulated. In the desktop test, the time starts when Chrome delivers the last word as text, so Chrome's own delay is not included.
- The desktop numbers come from three single tries.

Model: gemini-3.5-flash-lite | Image detail: LOW | Repetitions: 3 | 2026-12-24T08:03:56.942Z
Machine: win32, 12th Gen Intel(R) Core(TM) i7-12650H, Node v24.18.0
Speech is simulated: 250 ms per word, instruction accepted after 700 ms of silence.
Times start at the last spoken word, so they include that silence. "After accept" starts when the instruction is accepted.

| Mode | Success | First action p50 | First action p95 | After accept p50 | Task p50 | Model calls | Input tokens | Unwanted actions |
|---|---|---|---|---|---|---|---|---|
| concurrent | 15/15 | 3257 ms | 9799 ms | 2541 ms | 3263 ms | 2.4 | 1405 | 0 |
| speculative | 15/15 | 2368 ms | 8635 ms | 1661 ms | 2429 ms | 2.2 | 1306 | 0 |
| full | 15/15 | 2657 ms | 5058 ms | 1942 ms | 2662 ms | 3.5 | 1353 | 0 |
| sequential | 12/15 | 2855 ms | 7599 ms | 2155 ms | 5592 ms | 3.5 | 2166 | 6 |

| Task | Mode | Success | First action p50 | Task p50 | Model calls | Stale clicks stopped |
|---|---|---|---|---|---|---|
| open-page | concurrent | 3/3 | 1750 ms | 1754 ms | 2.0 | 0 |
| open-page | speculative | 3/3 | 4097 ms | 4130 ms | 2.0 | 0 |
| open-page | full | 3/3 | 3857 ms | 3864 ms | 3.7 | 0 |
| open-page | sequential | 3/3 | 2222 ms | 2248 ms | 2.0 | 0 |
| search | concurrent | 3/3 | 3868 ms | 3974 ms | 2.0 | 0 |
| search | speculative | 3/3 | 2368 ms | 2429 ms | 2.0 | 0 |
| search | full | 3/3 | 2528 ms | 2596 ms | 3.0 | 0 |
| search | sequential | 3/3 | 2341 ms | 4794 ms | 3.0 | 0 |
| ticket | concurrent | 3/3 | 2007 ms | 2180 ms | 2.0 | 0 |
| ticket | speculative | 3/3 | 1571 ms | 1798 ms | 1.7 | 0 |
| ticket | full | 3/3 | 1593 ms | 1798 ms | 2.0 | 0 |
| ticket | sequential | 3/3 | 3045 ms | 8811 ms | 5.0 | 0 |
| moving-ui | concurrent | 3/3 | 8936 ms | 8941 ms | 2.7 | 3 |
| moving-ui | speculative | 3/3 | 4203 ms | 4229 ms | 2.3 | 3 |
| moving-ui | full | 3/3 | 2733 ms | 2740 ms | 3.0 | 3 |
| moving-ui | sequential | 0/3 | 2604 ms | - | 2.0 | 0 |
| change-mind | concurrent | 3/3 | 5409 ms | 5418 ms | 3.3 | 0 |
| change-mind | speculative | 3/3 | 2173 ms | 2205 ms | 3.0 | 0 |
| change-mind | full | 3/3 | 2354 ms | 2362 ms | 5.7 | 0 |
| change-mind | sequential | 3/3 | 7559 ms | 7564 ms | 5.3 | 0 |

Task time counts successful runs only. Runs repeated because of a busy server or rate limit: 0.
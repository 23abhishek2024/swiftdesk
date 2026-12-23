Model: gemini-3.5-flash-lite | Image detail: LOW | Repetitions: 3 | 2026-12-23T15:16:03.896Z
Machine: win32, 12th Gen Intel(R) Core(TM) i7-12650H, Node v24.18.0
Speech is simulated: 250 ms per word, instruction accepted after 700 ms of silence.
Times start at the last spoken word, so they include that silence. "After accept" starts when the instruction is accepted.

| Mode | Success | First action p50 | First action p95 | After accept p50 | Task p50 | Model calls | Input tokens | Unwanted actions |
|---|---|---|---|---|---|---|---|---|
| concurrent | 15/15 | 8249 ms | 18882 ms | 7548 ms | 8474 ms | 2.5 | 1443 | 0 |
| speculative | 15/15 | 3215 ms | 24055 ms | 2508 ms | 3456 ms | 2.4 | 1394 | 0 |
| full | 15/15 | 3837 ms | 17052 ms | 3134 ms | 3843 ms | 4.4 | 1571 | 0 |
| sequential | 12/15 | 4089 ms | 7113 ms | 3387 ms | 7800 ms | 3.4 | 2122 | 6 |

| Task | Mode | Success | First action p50 | Task p50 | Model calls | Stale clicks stopped |
|---|---|---|---|---|---|---|
| open-page | concurrent | 3/3 | 3089 ms | 3095 ms | 2.0 | 0 |
| open-page | speculative | 3/3 | 2554 ms | 2587 ms | 2.0 | 0 |
| open-page | full | 3/3 | 3257 ms | 3279 ms | 3.7 | 0 |
| open-page | sequential | 3/3 | 3760 ms | 3782 ms | 2.0 | 0 |
| search | concurrent | 3/3 | 3468 ms | 3559 ms | 2.0 | 0 |
| search | speculative | 3/3 | 2748 ms | 2802 ms | 2.3 | 0 |
| search | full | 3/3 | 2537 ms | 2663 ms | 3.3 | 0 |
| search | sequential | 3/3 | 4953 ms | 7159 ms | 3.0 | 0 |
| ticket | concurrent | 3/3 | 15692 ms | 15935 ms | 2.7 | 0 |
| ticket | speculative | 3/3 | 3251 ms | 3560 ms | 2.3 | 0 |
| ticket | full | 3/3 | 10605 ms | 10748 ms | 5.3 | 0 |
| ticket | sequential | 3/3 | 5745 ms | 15185 ms | 5.0 | 0 |
| moving-ui | concurrent | 3/3 | 13182 ms | 13209 ms | 2.7 | 3 |
| moving-ui | speculative | 3/3 | 7719 ms | 7724 ms | 2.3 | 2 |
| moving-ui | full | 3/3 | 5028 ms | 5052 ms | 5.3 | 2 |
| moving-ui | sequential | 0/3 | 4089 ms | - | 2.0 | 0 |
| change-mind | concurrent | 3/3 | 2183 ms | 2208 ms | 3.0 | 0 |
| change-mind | speculative | 3/3 | 1692 ms | 1695 ms | 3.0 | 0 |
| change-mind | full | 3/3 | 3837 ms | 3843 ms | 4.3 | 0 |
| change-mind | sequential | 3/3 | 2774 ms | 12679 ms | 5.0 | 0 |

Task time counts successful runs only. Runs repeated because of a busy server or rate limit: 4.
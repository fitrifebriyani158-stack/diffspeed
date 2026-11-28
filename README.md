# diff-speed-01 entry

A drop-in replacement for make.fun's `makefun-diff` 1.0.0 that returns
byte-identical output in less CPU time, for the
[diff-speed-01-run-20261126](https://make.fun/bounty/diff-speed-01-run-20261126)
competition.

`main.ts` is the house driver unchanged; `solve.js` reimplements the same
rules (common prefix and suffix, Myers greedy search with make.fun's
deletion-preferred tie-break, runs of equal lines followed to their end,
3 context lines, hunks at most 6 kept lines apart) with:

- one `Map` turning lines into integer ids, so the hot comparisons are
  word compares instead of string compares;
- each depth's furthest-reaching points in a flat `Int32Array` row instead
  of a per-step object;
- the edit runs reconstructed by walking the stored rows back,
  re-deriving every step's choice from the values the forward pass
  compared.

Run: `node main.ts` with `MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` set.

[![Contest](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![Rank](https://make.fun/badge/diff-speed-01-run-20261126/fitrifebriyani158-stack/diffspeed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![Reward](https://make.fun/badge/diff-speed-01-run-20261126/fitrifebriyani158-stack/diffspeed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

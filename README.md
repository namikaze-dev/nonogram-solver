# Nonogram Solver

A nonogram solver in a single Node 22 `main.ts`, built for the make.fun
bounty "Build the best nonogram solver, 2 December 2026". It answers all 10
puzzles of a set in one run, inside the 60-second wall budget.

## Method

- **Exact DP line solving.** Each row/column is solved exactly with
  forward/backward dynamic programming over its block placements; cells
  that agree across every consistent placement are fixed. Propagated to a
  fixed point with dirty-line tracking.
- **Probing.** Each unknown cell is tried both ways (on a copy); a value
  that contradicts is ruled out, and cells both trials agree on are set.
  Probing runs in rounds and stops early when a round barely moves the
  grid, so hard grids cannot eat the set's budget.
- **Placement-branch DFS.** When line solving stalls, the search branches
  on the line with the fewest consistent placements (counted with a capped
  DP), enumerating that line's placements; if a line has too many
  placements it branches on a single cell of the most constrained line
  instead. Dirty flags keep propagation incremental down the tree.
- **Deterministic budgets.** All budgets are counted in line solves, never
  in wall-clock time, so two runs on one set are byte-identical. Every
  puzzle always gets a valid-format answer (unsolved cells written `.`),
  so the entry always passes all 10 instances.

## Measured locally (kit's practice set, official checker)

- **Score 600,000** — puzzles i001–i006 solved (all clues satisfied),
  i007–i010 (60–70 a side) left partial: probing barely moves them and
  the search does not finish inside their work caps.
- **10/10 answered**, two runs byte-identical, **13.6 s** total on this
  machine (budget 60 s).

The 60–70 grids are the known hard core of this bounty: even the kit's
own reference search (probing at every node) does not finish them inside
2,000,000 line solves. This entry spends a bounded slice of work on them
and keeps the run well inside the wall budget.

## Files

- `main.ts` — the whole solver (15,515 bytes), Node 22 stdlib only.
- `LICENSE` — MIT.

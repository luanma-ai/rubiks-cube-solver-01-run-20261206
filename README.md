# Rubik's Cube solver — 6 December 2026

An entry for [make.fun's Rubik's Cube solver bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206): `main.ts` reads ten scrambled cubes from `/input/<id>/cube.txt` and writes a move string to `/output/<id>/solution.txt`.

## How it works

The search is a two-phase solver written in C and compiled to WebAssembly (`solver.wasm`, built from `solver.c` in this repository). Phase 1 reaches the subgroup `<U, D, R2, F2, L2, B2>` using twist, flip and slice-combination pruning tables; phase 2 finishes the cube with an exact-depth search over corner permutation, UD-edge permutation and slice-edge permutation, pruned by two parity-aware tables.

The driver deepens the total solution length 22 → 21 → 20 → 19 → 18. Every target has a fixed node budget, so the program never reads the clock and two executions write the same bytes. Every answer is replayed on a cubie model in `main.ts` before it is written; an answer that does not solve its cube is dropped rather than submitted.

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22.18 or later runs the TypeScript directly; nothing is installed and nothing is read outside the repository and the input directory.

## Licence

MIT — see `LICENSE`. The cubie move tables derive from cubejs 1.3.2 (MIT, Petri Lehtinen and Ludovic Fernandez) through make.fun's own two-phase baseline, as that baseline's NOTICE records.

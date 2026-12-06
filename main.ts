// Rubik's Cube solver entry for the make.fun rubiks-cube-solver-01 bounty.
// The search itself is a deterministic two-phase solver compiled to WebAssembly (solver.wasm, built from
// solver.c in this repository): phase 1 reaches the <U,D,R2,F2,L2,B2> subgroup, phase 2 finishes it, and
// the driver deepens the total length 22 -> 21 -> 20 -> 19 -> 18 with a fixed node budget at every step,
// so two executions write the same bytes and no wall clock is ever read.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const FACES = 'URFDLB';

// Cubie model used only to double-check every answer before it is written: corners URF..DRB, edges
// UR..BR, each move the six face turns of the kit's cube.mjs (MIT, make.fun / cubejs).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];

class Cube {
  cp: number[];
  co: number[];
  ep: number[];
  eo: number[];

  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }

  /** Applies move 0..17 (face = m / 3, power = m % 3). */
  turn(m: number): void {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) {
      const cp: number[] = [];
      const co: number[] = [];
      for (let i = 0; i < 8; i++) {
        cp[i] = this.cp[face.cp[i]];
        co[i] = (this.co[face.cp[i]] + face.co[i]) % 3;
      }
      const ep: number[] = [];
      const eo: number[] = [];
      for (let i = 0; i < 12; i++) {
        ep[i] = this.ep[face.ep[i]];
        eo[i] = (this.eo[face.ep[i]] + face.eo[i]) % 2;
      }
      this.cp = cp;
      this.co = co;
      this.ep = ep;
      this.eo = eo;
    }
  }

  isSolved(): boolean {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  static fromFacelets(s: string): Cube | null {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    const c = new Cube();
    const seenC = new Set<number>();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const a = s[CORNER_FACELET[i][ori]];
      const b = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const d = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === a && cc[1] === b && cc[2] === d);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set<number>();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    return c;
  }
}

function solves(facelets: string, moves: number[]): boolean {
  const cube = Cube.fromFacelets(facelets);
  if (cube === null) return false;
  for (const m of moves) cube.turn(m);
  return cube.isSolved();
}

function moveName(m: number): string {
  return FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
}

// Total-length portfolio: shorter targets are tried first, each with a fixed node budget. The long
// budgets only run when the shorter target failed, which is what keeps the whole set inside 60 seconds.
const PLAN: number[][] = [
  [22, 18, 600_000],
  [21, 16, 2_500_000],
  [20, 14, 40_000_000],
  [19, 12, 120_000_000],
];

const wasm = await WebAssembly.instantiate(readFileSync(new URL('./solver.wasm', import.meta.url)));
const ex = wasm.instance.exports as {
  memory: WebAssembly.Memory;
  init_solver: () => void;
  solve_total: (facelets: number, total: number, maxD2: number, nodes: number, out: number) => number;
  input_ptr: () => number;
  output_ptr: () => number;
};
ex.init_solver();
const inPtr = ex.input_ptr();
const outPtr = ex.output_ptr();

function solveOne(facelets: string): number[] {
  const mem = new Uint8Array(ex.memory.buffer);
  for (let i = 0; i < 54; i++) mem[inPtr + i] = facelets.charCodeAt(i);
  let best: number[] | null = null;
  const attempt = (total: number, maxD2: number, nodes: number): void => {
    if (best !== null && best.length <= total) return;
    const len = ex.solve_total(inPtr, total, maxD2, nodes, outPtr);
    if (len <= 0) return;
    const view = new Uint8Array(ex.memory.buffer);
    const moves: number[] = [];
    for (let i = 0; i < len; i++) moves.push(view[outPtr + i]);
    if (moves.length !== total) return;
    if (!solves(facelets, moves)) return;
    if (best === null || moves.length < best.length) best = moves;
  };
  for (const [total, maxD2, nodes] of PLAN) attempt(total, maxD2, nodes);
  // A 19-move answer means the cube is on the easy side: one deeper pass is cheap insurance.
  if (best !== null && best.length === 19) attempt(18, 12, 60_000_000);
  return best ?? [];
}

for (const id of readdirSync(INPUT_DIR).sort()) {
  const facelets = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  const moves = solveOne(facelets);
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}

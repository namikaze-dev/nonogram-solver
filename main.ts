// Nonogram solver: exact DP line solving + probing + placement-branch DFS.
// Deterministic by construction: every budget is counted in line solves,
// never in wall-clock time, so two runs on one set are byte-identical.
// Node 22, stdlib only. Reads /input/<id>/puzzle.txt, writes
// /output/<id>/solution.txt ('#' filled, '.' empty, one line a row).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const U = 0, F = 1, E = 2; // unknown, filled, empty

type Puzzle = { w: number; h: number; rows: number[][]; cols: number[][] };
type Budget = { n: number; max: number };

// Scratch buffers shared by every line solve (single-threaded, no
// re-entrancy): avoids allocating per call, which dominates runtime.
const MAXL = 80, MAXK = 80;
const ePre = new Int32Array(MAXL + 1), fPre = new Int32Array(MAXL + 1);
const fwd = new Uint8Array((MAXK + 1) * (MAXL + 1));
const bwd = new Uint8Array((MAXK + 1) * (MAXL + 2));
const canE = new Uint8Array(MAXL);
const mark = new Int32Array(MAXL + 1);
const cnt = new Int32Array((MAXK + 1) * (MAXL + 1));

// ---- one line, solved exactly -------------------------------------------
// line: cells (U/F/E), clue: block lengths, out: the cells every placement
// consistent with both agrees on. Returns false when no placement fits.
function solveLine(line: Int8Array, clue: number[], out: Int8Array): boolean {
  const L = line.length, k = clue.length;
  for (let i = 0; i < L; i++) {
    ePre[i + 1] = ePre[i] + (line[i] === E ? 1 : 0);
    fPre[i + 1] = fPre[i] + (line[i] === F ? 1 : 0);
  }
  const noE = (a: number, b: number) => ePre[b] - ePre[a] === 0;
  const noF = (a: number, b: number) => fPre[b] - fPre[a] === 0;
  // fwd[j][i]: blocks 0..j-1 fit in [0,i). bwd[j][i]: blocks j..k-1 fit in [i,L).
  // The buffers are shared across calls, so the boundary cells no line
  // writes (fwd[j][0], bwd[j][L]) must be zeroed explicitly every call.
  const W1 = L + 1;
  for (let i = 0; i <= L; i++) fwd[i] = noF(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== F;
      const s = i - len;
      if (!ok && s >= 0 && noE(s, i)) {
        ok = j === 1 ? fwd[s] === 1
          : s >= 1 && line[s - 1] !== F && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  const W2 = L + 2;
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noF(i, L) ? 1 : 0;
  for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j]!;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== F && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noE(i, e)) {
        ok = j === k - 1 ? bwd[k * W2 + e] === 1
          : e < L && line[e] !== F && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }
  for (let c = 0; c < L; c++) {
    canE[c] = 0;
    if (line[c] === F) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) { canE[c] = 1; break; }
    }
  }
  for (let i = 0; i <= L; i++) mark[i] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j]!;
    for (let s = 0; s + len <= L; s++) {
      if (!noE(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1
        : s >= 1 && line[s - 1] !== F && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1
        : e < L && line[e] !== F && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      mark[s]++; mark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += mark[c];
    const canF = run > 0, ce = canE[c] === 1;
    if (!canF && !ce) return false;
    out[c] = canF && ce ? U : canF ? F : E;
  }
  return true;
}

// Number of placements of clue on line consistent with known cells, capped.
function countPlacements(line: Int8Array, clue: number[], cap: number): number {
  const L = line.length, k = clue.length;
  for (let i = 0; i < L; i++) {
    ePre[i + 1] = ePre[i] + (line[i] === E ? 1 : 0);
    fPre[i + 1] = fPre[i] + (line[i] === F ? 1 : 0);
  }
  const noE = (a: number, b: number) => ePre[b] - ePre[a] === 0;
  const W1 = L + 1;
  for (let i = 0; i <= L; i++) cnt[i] = fPre[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) cnt[j * W1] = 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    for (let i = 1; i <= L; i++) {
      let v = line[i - 1] !== F ? cnt[j * W1 + i - 1] : 0;
      const s = i - len;
      if (s >= 0 && noE(s, i)) {
        v += j === 1 ? cnt[s]
          : s >= 1 && line[s - 1] !== F ? cnt[(j - 1) * W1 + s - 1] : 0;
      }
      cnt[j * W1 + i] = v > cap ? cap + 1 : v;
    }
  }
  return cnt[k * W1 + L];
}

// All placements of clue on line (as full cell arrays), at most maxN.
function enumPlacements(line: Int8Array, clue: number[], maxN: number): Int8Array[] {
  const L = line.length, out: Int8Array[] = [];
  const cur = new Int8Array(L).fill(E);
  const rec = (j: number, pos: number): void => {
    if (out.length >= maxN) return;
    if (j === clue.length) {
      for (let i = pos; i < L; i++) if (line[i] === F) return;
      out.push(cur.slice());
      return;
    }
    const len = clue[j]!;
    let rest = 0;
    for (let t = j; t < clue.length; t++) rest += clue[t]! + 1;
    rest -= 1;
    for (let s = pos; s + rest <= L; s++) {
      if (s > pos && line[s - 1] === F) break;
      let ok = true;
      for (let i = s; i < s + len; i++) if (line[i] === E) { ok = false; break; }
      if (!ok) { if (line[s] === F) break; continue; }
      if (s + len < L && line[s + len] === F) { if (line[s] === F) break; continue; }
      for (let i = s; i < s + len; i++) cur[i] = F;
      rec(j + 1, s + len + 1);
      for (let i = s; i < s + len; i++) cur[i] = E;
      if (line[s] === F) break;
      if (out.length >= maxN) return;
    }
  };
  rec(0, 0);
  return out;
}

// ---- propagation to a fixed point ---------------------------------------
// budget counts line solves; dirty flags limit re-solves to changed lines.
// Returns 'solved' | 'stuck' | 'contradiction' | 'budget'.
function propagate(p: Puzzle, g: Int8Array, budget: Budget, dr?: Uint8Array, dc?: Uint8Array): string {
  const { w: W, h: H } = p;
  const rD = dr ?? new Uint8Array(H).fill(1);
  const cD = dc ?? new Uint8Array(W).fill(1);
  const rBuf = new Int8Array(W), rOut = new Int8Array(W);
  const cBuf = new Int8Array(H), cOut = new Int8Array(H);
  for (let more = true; more;) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rD[y]) continue;
      rD[y] = 0;
      let unk = 0;
      for (let x = 0; x < W; x++) { rBuf[x] = g[y * W + x]; if (rBuf[x] === U) unk++; }
      if (!unk) continue;
      if (++budget.n > budget.max) return 'budget';
      if (!solveLine(rBuf, p.rows[y]!, rOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rOut[x] !== rBuf[x]) { g[y * W + x] = rOut[x]; cD[x] = 1; more = true; }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!cD[x]) continue;
      cD[x] = 0;
      let unk = 0;
      for (let y = 0; y < H; y++) { cBuf[y] = g[y * W + x]; if (cBuf[y] === U) unk++; }
      if (!unk) continue;
      if (++budget.n > budget.max) return 'budget';
      if (!solveLine(cBuf, p.cols[x]!, cOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (cOut[y] !== cBuf[y]) { g[y * W + x] = cOut[y]; rD[y] = 1; more = true; }
      }
    }
  }
  for (let i = 0; i < g.length; i++) if (g[i] === U) return 'stuck';
  return 'solved';
}

function unknownCount(g: Int8Array): number {
  let n = 0;
  for (let i = 0; i < g.length; i++) if (g[i] === U) n++;
  return n;
}

// ---- probing: try each unknown cell both ways ----------------------------
// One full pass; a value that contradicts is ruled out, cells both trials
// agree on are set. Stops early on 'solved'/'contradiction'/budget.
function probe(p: Puzzle, g: Int8Array, budget: Budget): string {
  let status = propagate(p, g, budget);
  if (status !== 'stuck') return status;
  for (let moved = true; moved;) {
    moved = false;
    for (let cell = 0; cell < g.length; cell++) {
      if (g[cell] !== U) continue;
      const trials: Int8Array[] = [];
      let solved: Int8Array | null = null;
      let bad = 0;
      for (const v of [F, E]) {
        const t = g.slice();
        t[cell] = v;
        const dr = new Uint8Array(p.h), dc = new Uint8Array(p.w);
        dr[(cell / p.w) | 0] = 1; dc[cell % p.w] = 1;
        const s = propagate(p, t, budget, dr, dc);
        if (s === 'budget') return 'stuck';
        if (s === 'solved') { solved = t; break; }
        if (s === 'contradiction') bad++;
        else trials.push(t);
      }
      if (solved) { g.set(solved); return 'solved'; }
      if (bad === 2) return 'contradiction';
      if (bad === 1) { g.set(trials[0]!); moved = true; continue; }
      let changed = false;
      for (let i = 0; i < g.length; i++) {
        if (g[i] === U && trials[0]![i] !== U && trials[0]![i] === trials[1]![i]) {
          g[i] = trials[0]![i]; changed = true;
        }
      }
      if (changed) {
        moved = true;
        status = propagate(p, g, budget);
        if (status !== 'stuck') return status;
      }
    }
  }
  return 'stuck';
}

// ---- DFS: branch on the line with the fewest placements -----------------
function search(p: Puzzle, g: Int8Array, budget: Budget, dr?: Uint8Array, dc?: Uint8Array): boolean {
  const status = propagate(p, g, budget, dr, dc);
  if (status === 'solved') return true;
  if (status !== 'stuck') return false;
  const { w: W, h: H } = p;
  // Most constrained line (fewest placements, more than one). Placement
  // count tracks unknown count closely, so only count the few lines with
  // the fewest unknowns — counting every line at every node is too slow.
  let best: { row: boolean; idx: number; n: number } | null = null;
  const rCand: { row: boolean; idx: number; unk: number }[] = [];
  const cCand: { row: boolean; idx: number; unk: number }[] = [];
  const rBuf = new Int8Array(W), cBuf = new Int8Array(H);
  for (let y = 0; y < H; y++) {
    let unk = 0;
    for (let x = 0; x < W; x++) { rBuf[x] = g[y * W + x]; if (rBuf[x] === U) unk++; }
    if (unk) rCand.push({ row: true, idx: y, unk });
  }
  for (let x = 0; x < W; x++) {
    let unk = 0;
    for (let y = 0; y < H; y++) { cBuf[y] = g[y * W + x]; if (cBuf[y] === U) unk++; }
    if (unk) cCand.push({ row: false, idx: x, unk });
  }
  rCand.sort((a, b) => a.unk - b.unk);
  cCand.sort((a, b) => a.unk - b.unk);
  const pick = (cand: { row: boolean; idx: number; unk: number }[], getBuf: (idx: number) => Int8Array, getClue: (idx: number) => number[]) => {
    for (let i = 0; i < Math.min(6, cand.length); i++) {
      const c = cand[i]!;
      const n = countPlacements(getBuf(c.idx), getClue(c.idx), 17);
      if (n > 1 && (!best || n < best.n)) best = { row: c.row, idx: c.idx, n };
      if (best && best.n === 2) return;
    }
  };
  pick(rCand, (y) => { for (let x = 0; x < W; x++) rBuf[x] = g[y * W + x]; return rBuf; }, (y) => p.rows[y]!);
  if (!best || best.n > 2) {
    pick(cCand, (x) => { for (let y = 0; y < H; y++) cBuf[y] = g[y * W + x]; return cBuf; }, (x) => p.cols[x]!);
  }
  if (!best) return false;
  if (best.n > 16) {
    // Too many placements to enumerate: branch on one cell of the most
    // constrained line (filled first: density ~0.5).
    let cell = -1;
    if (best.row) {
      for (let x = 0; x < W; x++) if (g[best.idx * W + x] === U) { cell = best.idx * W + x; break; }
    } else {
      for (let y = 0; y < H; y++) if (g[y * W + best.idx] === U) { cell = y * W + best.idx; break; }
    }
    if (cell < 0) return false;
    for (const v of [F, E]) {
      if (budget.n > budget.max) return false;
      const t = g.slice();
      t[cell] = v;
      const dr2 = new Uint8Array(H), dc2 = new Uint8Array(W);
      dr2[(cell / W) | 0] = 1; dc2[cell % W] = 1;
      if (search(p, t, budget, dr2, dc2)) { g.set(t); return true; }
    }
    return false;
  }
  const line = best.row
    ? g.slice(best.idx * W, (best.idx + 1) * W)
    : Int8Array.from({ length: H }, (_, y) => g[y * W + best.idx]);
  const clue = best.row ? p.rows[best.idx]! : p.cols[best.idx]!;
  const placements = enumPlacements(line, clue, 16);
  if (placements.length === 0) return false;
  for (const pl of placements) {
    if (budget.n > budget.max) return false;
    const t = g.slice();
    const dr2 = new Uint8Array(H), dc2 = new Uint8Array(W);
    if (best.row) {
      for (let x = 0; x < W; x++) {
        if (t[best.idx * W + x] !== pl[x]) { t[best.idx * W + x] = pl[x]!; dc2[x] = 1; }
      }
    } else {
      for (let y = 0; y < H; y++) {
        if (t[y * W + best.idx] !== pl[y]) { t[y * W + best.idx] = pl[y]!; dr2[y] = 1; }
      }
    }
    if (search(p, t, budget, dr2, dc2)) { g.set(t); return true; }
  }
  return false;
}

// ---- per-puzzle driver ----------------------------------------------------
// Work caps are sized by grid so a hard puzzle cannot eat the set's budget.
// Probing runs in rounds and stops when it stops helping (big grids: one
// round barely moves, so probing is cut short there).
function solvePuzzle(p: Puzzle, budget: Budget): Int8Array {
  const g = new Int8Array(p.w * p.h);
  const size = p.w * p.h;
  const s = propagate(p, g, budget);
  if (s !== 'stuck') return g;
  let unk = unknownCount(g);
  const probeCap = size <= 2600 ? 250000 : 30000;
  let spent = 0;
  for (let round = 0; round < 3 && unk > 64; round++) {
    const pb: Budget = { n: 0, max: Math.min(100000, probeCap - spent) };
    if (pb.max <= 0) break;
    const before = unk;
    const ps = probe(p, g, pb);
    budget.n += pb.n;
    spent += pb.n;
    if (ps === 'solved') return g;
    if (ps !== 'stuck') return g;
    unk = unknownCount(g);
    // Stop probing when a round barely moves the grid.
    if (before - unk < Math.max(8, before * 0.02)) break;
  }
  if (unk > 0) {
    const sb: Budget = { n: 0, max: size <= 2600 ? 200000 : 60000 };
    if (search(p, g, sb)) return g;
    budget.n += sb.n;
  }
  return g; // partial grid: unknown cells written as '.' by the caller
}

function parsePuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [w, h] = lines[0]!.split(' ').map(Number);
  const clue = (l: string) => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return {
    w: w!, h: h!,
    rows: lines.slice(1, 1 + h!).map(clue),
    cols: lines.slice(1 + h!, 1 + h! + w!).map(clue),
  };
}

function main(): void {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort();
  // One deterministic work budget for the whole set, in line solves.
  const budget: Budget = { n: 0, max: 1200000 };
  for (const id of ids) {
    const p = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
    const g = solvePuzzle(p, budget);
    const rows: string[] = [];
    for (let y = 0; y < p.h; y++) {
      let s = '';
      for (let x = 0; x < p.w; x++) s += g[y * p.w + x] === F ? '#' : '.';
      rows.push(s);
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), rows.join('\n') + '\n');
  }
}

main();

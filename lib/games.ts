import { EDGE, CRASH_GROWTH, CRASH_MAX, MINES_CELLS, chanceOf } from "./config";
import type { Rng } from "./fair";

// ---------- Апгрейд ----------
export function playUpgrade(r: Rng, mult: number) {
  const chance = chanceOf(mult);
  const roll = r.next();
  return { chance, roll, win: roll < chance };
}

// ---------- Crash ----------
/** Точка краша. P(crash ≥ x) = (1-EDGE)/x, RTP ≈ 95%. */
export function crashPoint(u: number): number {
  const raw = Math.floor((100 * (1 - EDGE)) / (1 - u)) / 100;
  return Math.min(CRASH_MAX, Math.max(1, raw));
}
export const crashMult = (elapsedMs: number) =>
  Math.floor(100 * Math.exp((CRASH_GROWTH * Math.max(0, elapsedMs)) / 1000)) / 100;

export type CrashResolve =
  | { done: false; m: number }
  | { done: true; won: boolean; mult: number };

/** Состояние раунда на момент nowMs. auto — автовывод (уже с учётом лимита выплаты). */
export function resolveCrash(crash: number, auto: number | null, startedMs: number, nowMs: number): CrashResolve {
  const m = crashMult(nowMs - startedMs);
  if (auto && crash > auto && m >= auto) return { done: true, won: true, mult: auto };
  if (m >= crash) return { done: true, won: false, mult: 0 };
  return { done: false, m };
}

// ---------- Mines ----------
export function minePositions(r: Rng, mines: number): number[] {
  const cells = Array.from({ length: MINES_CELLS }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(r.next() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return cells.slice(0, mines).sort((a, b) => a - b);
}
/** Множитель после k безопасных клеток. */
export function minesMult(k: number, mines: number): number {
  if (k <= 0) return 1;
  let m = 1 - EDGE;
  for (let i = 0; i < k; i++) m *= (MINES_CELLS - i) / (MINES_CELLS - mines - i);
  return Math.floor(m * 100) / 100;
}

// ---------- Рулетка (европейская, одно зеро) ----------
export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const ROULETTE_PICKS: Record<string, { label: string; mult: number; hit: (n: number) => boolean }> = {
  even:  { label: "Чётное",   mult: 2,  hit: (n) => n !== 0 && n % 2 === 0 },
  odd:   { label: "Нечётное", mult: 2,  hit: (n) => n % 2 === 1 },
  red:   { label: "Красное",  mult: 2,  hit: (n) => RED.has(n) },
  black: { label: "Чёрное",   mult: 2,  hit: (n) => n !== 0 && !RED.has(n) },
  zero:  { label: "Ноль",     mult: 36, hit: (n) => n === 0 },
};
export const spinRoulette = (r: Rng) => Math.floor(r.next() * 37);

// ---------- Слоты (3 барабана, 1 линия) ----------
export const SLOT_SYMBOLS = ["🍒", "🍋", "🔔", "⭐", "💎", "7️⃣"];
export const SLOT_WEIGHTS = [8, 7, 5, 3, 2, 1];                 // на барабан, сумма 26
export const SLOT_TRIPLE = [8, 12, 25, 60, 150, 500];            // выплата за три одинаковых
export const SLOT_TWO_CHERRIES = 0.6;                            // ровно две вишни
const SLOT_TOTAL = SLOT_WEIGHTS.reduce((a, b) => a + b, 0);

function slotReel(u: number): number {
  let x = Math.floor(u * SLOT_TOTAL);
  for (let i = 0; i < SLOT_WEIGHTS.length; i++) {
    if (x < SLOT_WEIGHTS[i]) return i;
    x -= SLOT_WEIGHTS[i];
  }
  return 0;
}
export function slotPayoutMult(reels: number[]): number {
  if (reels[0] === reels[1] && reels[1] === reels[2]) return SLOT_TRIPLE[reels[0]];
  if (reels.filter((s) => s === 0).length === 2) return SLOT_TWO_CHERRIES;
  return 0;
}
export const spinSlots = (r: Rng) => { const reels = [slotReel(r.next()), slotReel(r.next()), slotReel(r.next())]; return { reels, mult: slotPayoutMult(reels) }; };
/** Точный RTP слота перебором всех комбинаций. */
export function slotsRtp(): number {
  let rtp = 0;
  for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) for (let c = 0; c < 6; c++)
    rtp += (SLOT_WEIGHTS[a] * SLOT_WEIGHTS[b] * SLOT_WEIGHTS[c]) / SLOT_TOTAL ** 3 * slotPayoutMult([a, b, c]);
  return rtp;
}

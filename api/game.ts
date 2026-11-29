import { session } from "../lib/session";
import { sb } from "../lib/db";
import { rng, sha256, type Rng } from "../lib/fair";
import * as C from "../lib/config";
import * as G from "../lib/games";

type Built = { state: any; instant: boolean; mult: number; payout: number; won: boolean };
class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }

const fail = (status: number, msg: string): never => { throw new HttpError(status, msg); };
const money = (n: number) => `${Math.floor(n).toLocaleString("ru-RU")} ₽`;

function checkBet(bet: any, maxMult: number): number {
  const b = Number(bet);
  if (!Number.isInteger(b) || b < C.MIN_BET) fail(400, `Минимальная ставка ${money(C.MIN_BET)}`);
  if (b > C.MAX_BET) fail(400, `Максимальная ставка ${money(C.MAX_BET)}`);
  if (b * maxMult > C.MAX_WIN) fail(400, `Максимальный выигрыш за раунд ${money(C.MAX_WIN)} — уменьшите ставку`);
  return b;
}

const RPC_ERRORS: Record<string, [number, string]> = {
  funds: [400, "Недостаточно средств"],
  cooldown: [429, "Слишком быстро, подождите секунду"],
  banned: [403, "Аккаунт заблокирован"],
  active: [409, "Раунд уже идёт — завершите его"],
  nouser: [404, "Игрок не найден"],
};

/** Списывает ставку, пишет раунд. Случайность берётся из commit-reveal сидов игрока. */
async function begin(user: any, game: string, bet: number, build: (r: Rng) => Built) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const nonce = Number(user.nonce) + 1;
    const out = build(rng(user.server_seed, user.client_seed, nonce));
    const { data, error } = await sb.rpc("game_start", {
      p_user: user.user_id, p_game: game, p_bet: bet, p_nonce: nonce,
      p_seed_hash: sha256(user.server_seed), p_client_seed: user.client_seed,
      p_state: out.state, p_wager: Math.floor(bet * (C.WAGER_FACTOR[game] ?? 1)),
      p_instant: out.instant, p_mult: out.mult, p_payout: out.payout, p_won: out.won,
    });
    if (error) { console.error("game_start", error.message); fail(500, "Ошибка сервера"); }
    if (data.ok) return { out, round: data.round as number, balance: Number(data.balance), nonce, seedHash: sha256(user.server_seed) };
    if (data.error === "retry") { // параллельный запрос успел поменять nonce — перечитываем игрока
      const { data: fresh } = await sb.from("users").select("*").eq("user_id", user.user_id).single();
      user = fresh; continue;
    }
    if (data.error === "excluded")
      fail(403, `Доступ к играм приостановлен до ${new Date(data.until).toLocaleString("ru-RU")}`);
    const [st, msg] = RPC_ERRORS[data.error] || [500, "Ошибка сервера"];
    fail(st, msg);
  }
  return fail(409, "Повторите запрос");
}

async function finish(roundId: number, uid: number, won: boolean, mult: number, payout: number, state: any) {
  const { data, error } = await sb.rpc("game_finish", {
    p_round: roundId, p_user: uid, p_won: won, p_mult: mult, p_payout: payout, p_state: state,
  });
  if (error) { console.error("game_finish", error.message); fail(500, "Ошибка сервера"); }
  return data;
}

const activeRound = async (uid: number, game: string) =>
  (await sb.from("rounds").select("*").eq("user_id", uid).eq("game", game).eq("status", "active").maybeSingle()).data;
const roundById = async (uid: number, id: number) =>
  (await sb.from("rounds").select("*").eq("user_id", uid).eq("id", id).single()).data;
const balanceOf = async (uid: number) =>
  Number((await sb.from("users").select("balance").eq("user_id", uid).single()).data?.balance || 0);

// ======================= CRASH =======================
function crashView(r: any, now = Date.now()) {
  const s = r.state || {};
  const active = r.status === "active";
  return {
    id: r.id, bet: Number(r.bet), status: r.status, auto: s.auto ?? null,
    elapsed_ms: active ? now - s.started : null,
    crash: active ? null : s.crash, mult: Number(r.multiplier), payout: Number(r.payout),
    nonce: Number(r.nonce), seed_hash: r.seed_hash,
  };
}

/** Закрывает раунд, если он уже завершился (краш или автовывод), иначе возвращает как есть. */
async function settleCrash(uid: number, r: any, manual: boolean) {
  const s = r.state;
  const now = Date.now();
  const res: any = G.resolveCrash(s.crash, s.auto ?? null, s.started, now);
  const bet = Number(r.bet);
  if (res.done) {
    const payout = res.won ? Math.min(Math.floor(bet * res.mult), C.MAX_WIN) : 0;
    await finish(r.id, uid, res.won, res.mult, payout, s);
  } else if (manual) {
    const payout = Math.min(Math.floor(bet * res.m), C.MAX_WIN);
    await finish(r.id, uid, true, res.m, payout, s);
  } else {
    return crashView(r, now);
  }
  return crashView(await roundById(uid, r.id), now);
}

async function recentCrashes() {
  const { data } = await sb.from("rounds").select("state").eq("game", "crash").neq("status", "active")
    .order("id", { ascending: false }).limit(8);
  return (data || []).map((x: any) => x.state?.crash).filter((x: any) => x != null);
}

async function crash(user: any, body: any) {
  const uid = user.user_id;
  const action = body.action || "state";
  if (action === "start") {
    const old = await activeRound(uid, "crash");
    if (old) await settleCrash(uid, old, false); // вдруг предыдущий уже закончился
    const bet = checkBet(body.bet, 1.01);
    let auto: number | null = null;
    if (body.auto != null && body.auto !== "") {
      auto = Math.round(Number(body.auto) * 100) / 100;
      if (!(auto >= 1.01 && auto <= C.CRASH_MAX)) fail(400, `Автовывод от 1.01 до ${C.CRASH_MAX}`);
    }
    const cap = Math.floor((C.MAX_WIN / bet) * 100) / 100; // автовывод по лимиту выплаты
    const eff = auto ? Math.min(auto, cap) : cap < C.CRASH_MAX ? cap : null;
    const { out, round, balance, nonce, seedHash } = await begin(user, "crash", bet, (r) => ({
      state: { crash: G.crashPoint(r.next()), started: Date.now(), auto: eff },
      instant: false, mult: 0, payout: 0, won: false,
    }));
    return { balance, round: crashView({ id: round, bet, status: "active", state: out.state, multiplier: 0, payout: 0, nonce, seed_hash: seedHash }) };
  }
  const r = await activeRound(uid, "crash");
  if (action === "cashout") {
    if (!r) fail(409, "Нет активного раунда");
    const view = await settleCrash(uid, r, true);
    return { balance: await balanceOf(uid), round: view };
  }
  // state
  const view = r ? await settleCrash(uid, r, false) : null;
  return { balance: await balanceOf(uid), round: view, recent: await recentCrashes() };
}

// ======================= MINES =======================
function minesView(r: any) {
  const s = r.state || {};
  const opened: number[] = s.opened || [];
  const active = r.status === "active";
  const k = opened.length, n = s.count;
  const mult = active ? G.minesMult(k, n) : Number(r.multiplier);
  return {
    id: r.id, bet: Number(r.bet), status: r.status, mines: n, opened, mult,
    payout: active ? Math.min(Math.floor(Number(r.bet) * mult), C.MAX_WIN) : Number(r.payout),
    next_mult: k < C.MINES_CELLS - n ? G.minesMult(k + 1, n) : null,
    board: active ? null : s.mines, hit: s.hit ?? null,
    nonce: Number(r.nonce), seed_hash: r.seed_hash,
  };
}

async function mines(user: any, body: any) {
  const uid = user.user_id;
  const action = body.action || "state";
  if (action === "start") {
    const count = Number(body.mines);
    if (!C.MINES_OPTIONS.includes(count)) fail(400, "Недопустимое число мин");
    const bet = checkBet(body.bet, G.minesMult(C.MINES_CELLS - count, count));
    const { out, round, balance, nonce, seedHash } = await begin(user, "mines", bet, (r) => ({
      state: { mines: G.minePositions(r, count), count, opened: [] },
      instant: false, mult: 0, payout: 0, won: false,
    }));
    return { balance, round: minesView({ id: round, bet, status: "active", state: out.state, multiplier: 0, payout: 0, nonce, seed_hash: seedHash }) };
  }
  const r = await activeRound(uid, "mines");
  if (action === "state") return { balance: await balanceOf(uid), round: r ? minesView(r) : null };
  if (!r) fail(409, "Нет активного раунда");
  const s = r.state;
  const bet = Number(r.bet);

  if (action === "reveal") {
    const cell = Number(body.cell);
    if (!Number.isInteger(cell) || cell < 0 || cell >= C.MINES_CELLS) fail(400, "Нет такой клетки");
    if (s.opened.includes(cell)) return { balance: await balanceOf(uid), round: minesView(r) };
    if (s.mines.includes(cell)) {
      const st = { ...s, hit: cell };
      await finish(r.id, uid, false, 0, 0, st);
      return { balance: await balanceOf(uid), round: minesView(await roundById(uid, r.id)) };
    }
    const opened = [...s.opened, cell];
    const st = { ...s, opened };
    const mult = G.minesMult(opened.length, s.count);
    const payout = Math.min(Math.floor(bet * mult), C.MAX_WIN);
    if (opened.length >= C.MINES_CELLS - s.count || payout >= C.MAX_WIN) { // всё открыто или лимит выплаты → автозабор
      await finish(r.id, uid, true, mult, payout, st);
      return { balance: await balanceOf(uid), round: minesView(await roundById(uid, r.id)) };
    }
    await sb.rpc("round_update", { p_round: r.id, p_user: uid, p_state: st });
    return { balance: await balanceOf(uid), round: minesView({ ...r, state: st }) };
  }
  if (action === "cashout") {
    if (!s.opened.length) fail(400, "Откройте хотя бы одну клетку");
    const mult = G.minesMult(s.opened.length, s.count);
    await finish(r.id, uid, true, mult, Math.min(Math.floor(bet * mult), C.MAX_WIN), s);
    return { balance: await balanceOf(uid), round: minesView(await roundById(uid, r.id)) };
  }
  return fail(400, "Неизвестное действие");
}

// ======================= мгновенные игры =======================
async function upgrade(user: any, body: any) {
  const mult = Number(body.mult);
  if (!C.MULTIPLIERS.includes(mult)) fail(400, "Недопустимый множитель");
  const bet = checkBet(body.bet, mult);
  const { out, round, balance } = await begin(user, "upgrade", bet, (r) => {
    const g = G.playUpgrade(r, mult);
    return { state: { mult, chance: g.chance, roll: g.roll }, instant: true, mult: g.win ? mult : 0, payout: g.win ? Math.floor(bet * mult) : 0, won: g.win };
  });
  return { round, win: out.won, payout: out.payout, balance, chance: out.state.chance, roll: out.state.roll };
}

async function roulette(user: any, body: any) {
  const pick = G.ROULETTE_PICKS[String(body.pick)];
  if (!pick) fail(400, "Недопустимая ставка");
  const bet = checkBet(body.bet, pick.mult);
  const { out, round, balance } = await begin(user, "roulette", bet, (r) => {
    const n = G.spinRoulette(r);
    const won = pick.hit(n);
    return { state: { n, pick: body.pick }, instant: true, mult: won ? pick.mult : 0, payout: won ? bet * pick.mult : 0, won };
  });
  const n = out.state.n;
  return { round, n, color: n === 0 ? "green" : G.RED.has(n) ? "red" : "black", win: out.won, payout: out.payout, balance };
}

async function slots(user: any, body: any) {
  const bet = checkBet(body.bet, Math.max(...G.SLOT_TRIPLE));
  const { out, round, balance } = await begin(user, "slots", bet, (r) => {
    const s = G.spinSlots(r);
    const payout = Math.floor(bet * s.mult);
    return { state: { reels: s.reels }, instant: true, mult: s.mult, payout, won: payout > 0 };
  });
  return { round, reels: out.state.reels.map((i: number) => G.SLOT_SYMBOLS[i]), mult: out.mult, win: out.won, payout: out.payout, balance };
}

// ======================= роутер =======================
export default async function handler(req: any, res: any) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const s = await session(req, res);
  if (!s) return;
  if (s.user.banned) return res.status(403).json({ error: "Аккаунт заблокирован" });
  const body = req.body || {};
  try {
    let out: any;
    switch (body.game) {
      case "upgrade": out = await upgrade(s.user, body); break;
      case "crash": out = await crash(s.user, body); break;
      case "mines": out = await mines(s.user, body); break;
      case "roulette": out = await roulette(s.user, body); break;
      case "slots": out = await slots(s.user, body); break;
      default: return res.status(400).json({ error: "Неизвестная игра" });
    }
    res.json(out);
  } catch (e: any) {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    console.error("game error:", e?.message || e);
    res.status(500).json({ error: "Ошибка сервера" });
  }
}

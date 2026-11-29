import { session } from "../lib/session";
import { withdrawable } from "../lib/db";
import * as C from "../lib/config";
import * as G from "../lib/games";
import { methodsAvailable } from "../lib/deposits";

export default async function handler(req: any, res: any) {
  const s = await session(req, res);
  if (!s) return;
  const { user, tg } = s;
  const admin = [...C.ADMINS][0] ?? null;
  res.json({
    user_id: user.user_id, name: tg.username || tg.first_name || "Игрок",
    balance: Number(user.balance), withdrawable: withdrawable(user), bonus_locked: Number(user.bonus_locked),
    banned: user.banned, excluded_until: user.excluded_until, is_admin: C.ADMINS.has(user.user_id),
    support: process.env.SUPPORT_USERNAME || null, admin_id: admin,
    config: {
      multipliers: C.MULTIPLIERS.map((m) => ({ m, chance: Math.round(C.chanceOf(m) * 10000) / 100 })),
      min_bet: C.MIN_BET, max_bet: C.MAX_BET, max_win: C.MAX_WIN,
      mines_options: C.MINES_OPTIONS, mines_cells: C.MINES_CELLS,
      roulette: Object.entries(G.ROULETTE_PICKS).map(([id, p]) => ({ id, label: p.label, mult: p.mult })),
      slots: { symbols: G.SLOT_SYMBOLS, triple: G.SLOT_TRIPLE, two_cherries: G.SLOT_TWO_CHERRIES, rtp: Math.round(G.slotsRtp() * 1000) / 10 },
      crash_growth: C.CRASH_GROWTH, edge: C.EDGE,
      min_deposit: C.MIN_DEPOSIT, max_deposit: C.MAX_DEPOSIT, min_withdraw: C.MIN_WITHDRAW,
      bonus: { pct: C.DEPOSIT_BONUS_PCT, max: C.DEPOSIT_BONUS_MAX, wager: C.DEPOSIT_BONUS_WAGER, first_only: C.DEPOSIT_BONUS_FIRST_ONLY },
      referral: { pct: C.REF_PCT, max: C.REF_MAX, wager: C.REF_WAGER },
      methods: methodsAvailable(),
    },
  });
}

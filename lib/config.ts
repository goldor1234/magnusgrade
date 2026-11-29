const num = (k: string, d: number) => {
  const raw = process.env[k];
  const v = Number(raw);
  return raw !== undefined && raw !== "" && Number.isFinite(v) ? v : d;
};

// ---------- ставки и лимиты (₽, целые) ----------
export const MULTIPLIERS = [1.5, 2, 3, 5, 10, 20];
export const EDGE = 0.05; // маржа заведения 5% (апгрейд, краш, mines)
export const MIN_BET = num("MIN_BET", 10);
export const MAX_BET = num("MAX_BET", 100_000);
export const MAX_WIN = num("MAX_WIN", 1_000_000); // максимум выплаты за один раунд

// ---------- кошелёк ----------
export const MIN_DEPOSIT = num("MIN_DEPOSIT", 500);
export const MAX_DEPOSIT = num("MAX_DEPOSIT", 100_000);
export const MIN_WITHDRAW = num("MIN_WITHDRAW", 500);
export const WITHDRAW_REQUIRES_DEPOSIT = process.env.WITHDRAW_REQUIRES_DEPOSIT !== "0";

// ---------- бонусы ----------
export const DEPOSIT_BONUS_PCT = num("DEPOSIT_BONUS_PCT", 100);
export const DEPOSIT_BONUS_MAX = num("DEPOSIT_BONUS_MAX", 10_000);
export const DEPOSIT_BONUS_WAGER = num("DEPOSIT_BONUS_WAGER", 30); // вейджер ×30 от бонуса
export const DEPOSIT_BONUS_FIRST_ONLY = process.env.DEPOSIT_BONUS_FIRST_ONLY !== "0";
export const PROMO_WAGER = num("PROMO_WAGER", 20);
export const REF_PCT = num("REF_PCT", 10); // % от первого депозита друга
export const REF_MAX = num("REF_MAX", 5_000);
export const REF_WAGER = num("REF_WAGER", 10);
// какую долю ставки засчитывать в отыгрыш (рулетка с ставками на 50/50 — вполовину, против хеджирования)
export const WAGER_FACTOR: Record<string, number> = { upgrade: 1, crash: 1, mines: 1, roulette: 0.5, slots: 1 };

// ---------- игры ----------
export const CRASH_GROWTH = 0.08; // рост множителя: m(t) = e^(0.08·t), t в секундах
export const CRASH_MAX = 1000;
export const MINES_CELLS = 25;
export const MINES_OPTIONS = [1, 3, 5, 10];

// ---------- платежи ----------
export const CRYPTOPAY_TOKEN = process.env.CRYPTOPAY_TOKEN || "";
export const CRYPTOPAY_API = process.env.CRYPTOPAY_TESTNET === "1" ? "https://testnet-pay.crypt.bot/api" : "https://pay.crypt.bot/api";
export const MANUAL_PAY_DETAILS = process.env.MANUAL_PAY_DETAILS || ""; // реквизиты для ручного пополнения
export const WEBAPP_URL = (process.env.WEBAPP_URL || "").replace(/\/$/, "");

export const ADMINS = new Set(
  (process.env.ADMIN_IDS || "").split(",").map((s) => Number(s.trim())).filter(Boolean)
);
export const chanceOf = (m: number) => Math.min(0.95, (1 / m) * (1 - EDGE));

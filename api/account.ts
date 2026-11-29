import { session } from "../lib/session";
import { sb } from "../lib/db";
import { newSeed, sha256 } from "../lib/fair";
import * as C from "../lib/config";

const bad = (res: any, code: number, msg: string) => res.status(code).json({ error: msg });
const money = (n: number) => `${Math.floor(n).toLocaleString("ru-RU")} ₽`;

let botName: string | null = process.env.BOT_USERNAME || null;
async function botUsername() {
  if (botName) return botName;
  try {
    const r: any = await (await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/getMe`)).json();
    botName = r?.result?.username || null;
  } catch {}
  return botName;
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") return bad(res, 405, "POST only");
  const s = await session(req, res);
  if (!s) return;
  const { user } = s;
  const b = req.body || {};
  const uid = user.user_id;
  try {
    // ---------- бонусы ----------
    if (b.action === "bonus") {
      return res.json({
        bonus_locked: Number(user.bonus_locked), wager_left: Number(user.wager_left), wager_total: Number(user.wager_total),
        eligible: Number(user.wager_left) === 0 && (!C.DEPOSIT_BONUS_FIRST_ONLY || Number(user.total_deposited) === 0),
        rules: { pct: C.DEPOSIT_BONUS_PCT, max: C.DEPOSIT_BONUS_MAX, wager: C.DEPOSIT_BONUS_WAGER, first_only: C.DEPOSIT_BONUS_FIRST_ONLY, promo_wager: C.PROMO_WAGER },
      });
    }
    if (user.banned) return bad(res, 403, "Аккаунт заблокирован");

    if (b.action === "promo") {
      const code = String(b.code || "").trim();
      if (!/^[A-Za-z0-9_-]{3,32}$/.test(code)) return bad(res, 400, "Неверный формат промокода");
      const { data, error } = await sb.rpc("promo_redeem", { p_user: uid, p_code: code, p_wager_mult: C.PROMO_WAGER });
      if (error) return bad(res, 500, "Ошибка сервера");
      if (!data.ok) {
        const m: Record<string, string> = { invalid: "Промокод не найден или не действует", exhausted: "Промокод уже исчерпан", already: "Вы уже использовали этот промокод", banned: "Аккаунт заблокирован" };
        return bad(res, 400, m[data.error] || "Не удалось активировать");
      }
      return res.json({ amount: Number(data.amount), balance: Number(data.balance), wager: C.PROMO_WAGER });
    }

    // ---------- рефералы ----------
    if (b.action === "referrals") {
      const [{ count }, { data: tx }, name] = await Promise.all([
        sb.from("users").select("user_id", { count: "exact", head: true }).eq("referred_by", uid),
        sb.from("transactions").select("amount").eq("user_id", uid).eq("type", "referral"),
        botUsername(),
      ]);
      return res.json({
        friends: count || 0, earned: (tx || []).reduce((a: number, t: any) => a + Number(t.amount), 0),
        link: name ? `https://t.me/${name}?start=ref_${uid}` : null,
        rules: { pct: C.REF_PCT, max: C.REF_MAX, wager: C.REF_WAGER },
      });
    }

    // ---------- проверяемая честность ----------
    if (b.action === "fair") {
      const { data: rounds } = await sb.from("rounds").select("id,game,bet,status,multiplier,payout,seed_hash,client_seed,nonce,created_at")
        .eq("user_id", uid).neq("status", "active").order("id", { ascending: false }).limit(20);
      const hashes = [...new Set((rounds || []).map((r: any) => r.seed_hash))];
      const { data: rev } = hashes.length
        ? await sb.from("seed_reveals").select("seed_hash,server_seed").eq("user_id", uid).in("seed_hash", hashes)
        : { data: [] as any[] };
      const seeds: Record<string, string> = {};
      (rev || []).forEach((r: any) => (seeds[r.seed_hash] = r.server_seed));
      return res.json({
        seed_hash: sha256(user.server_seed), client_seed: user.client_seed, nonce: Number(user.nonce),
        rounds: (rounds || []).map((r: any) => ({ ...r, server_seed: seeds[r.seed_hash] || null })),
      });
    }
    if (b.action === "client_seed") {
      const cs = String(b.client_seed || "").trim();
      if (!/^[\w-]{1,32}$/.test(cs)) return bad(res, 400, "Client seed: 1–32 символа (буквы, цифры, _ и -)");
      await sb.from("users").update({ client_seed: cs }).eq("user_id", uid);
      return res.json({ client_seed: cs });
    }
    if (b.action === "rotate_seed") {
      const { count } = await sb.from("rounds").select("id", { count: "exact", head: true }).eq("user_id", uid).eq("status", "active");
      if (count) return bad(res, 409, "Сначала завершите активный раунд");
      const oldSeed = user.server_seed;
      const fresh = newSeed();
      // меняем сид только если он не успел измениться (защита от гонки)
      const { data: upd } = await sb.from("users").update({ server_seed: fresh, nonce: 0 }).eq("user_id", uid).eq("server_seed", oldSeed).select("user_id");
      if (!upd?.length) return bad(res, 409, "Повторите запрос");
      await sb.from("seed_reveals").upsert({ user_id: uid, seed_hash: sha256(oldSeed), server_seed: oldSeed });
      return res.json({ revealed: { seed_hash: sha256(oldSeed), server_seed: oldSeed }, seed_hash: sha256(fresh), nonce: 0 });
    }

    // ---------- ответственная игра ----------
    if (b.action === "set_limit") {
      const v = b.limit === null || b.limit === "" ? null : Number(b.limit);
      if (v !== null && (!Number.isInteger(v) || v < C.MIN_DEPOSIT)) return bad(res, 400, `Лимит не меньше ${money(C.MIN_DEPOSIT)}`);
      const cur = user.deposit_limit != null ? Number(user.deposit_limit) : null;
      if (cur !== null && (v === null || v > cur)) return bad(res, 400, "Лимит можно только уменьшить. Для увеличения напишите в поддержку.");
      await sb.from("users").update({ deposit_limit: v }).eq("user_id", uid);
      return res.json({ deposit_limit: v });
    }
    if (b.action === "take_break") {
      const hours = Number(b.hours);
      if (![24, 24 * 7, 24 * 30, 24 * 180].includes(hours)) return bad(res, 400, "Недопустимый срок");
      const until = new Date(Date.now() + hours * 3600_000);
      const cur = user.excluded_until ? new Date(user.excluded_until) : null;
      if (cur && cur > until) return res.json({ excluded_until: cur.toISOString() }); // сократить нельзя
      await sb.from("users").update({ excluded_until: until.toISOString() }).eq("user_id", uid);
      return res.json({ excluded_until: until.toISOString() });
    }
    return bad(res, 400, "Неизвестное действие");
  } catch (e: any) {
    console.error("account error:", e?.message || e);
    return bad(res, 500, "Ошибка сервера");
  }
}

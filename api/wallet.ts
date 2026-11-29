import { session } from "../lib/session";
import { sb, withdrawable } from "../lib/db";
import * as C from "../lib/config";
import { createInvoice } from "../lib/cryptopay";
import { notifyAdmins } from "../lib/tg";
import { verifyAndCredit, methodsAvailable } from "../lib/deposits";

const money = (n: number) => `${Math.floor(n).toLocaleString("ru-RU")} ₽`;
const bad = (res: any, code: number, msg: string) => res.status(code).json({ error: msg });

async function monthDeposited(uid: number) {
  const from = new Date(); from.setUTCDate(1); from.setUTCHours(0, 0, 0, 0);
  const { data } = await sb.from("deposits").select("amount").eq("user_id", uid).in("status", ["paid", "pending"]).gte("created_at", from.toISOString());
  return (data || []).reduce((a: number, r: any) => a + Number(r.amount), 0);
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") return bad(res, 405, "POST only");
  const s = await session(req, res);
  if (!s) return;
  const { user } = s;
  const b = req.body || {};
  try {
    // ---------- сводка ----------
    if (b.action === "summary") {
      const { data: pend } = await sb.from("withdrawals").select("id,amount,status,created_at").eq("user_id", user.user_id).eq("status", "pending");
      return res.json({
        balance: Number(user.balance), withdrawable: withdrawable(user), bonus_locked: Number(user.bonus_locked),
        wager_left: Number(user.wager_left), wager_total: Number(user.wager_total),
        total_deposited: Number(user.total_deposited), month_deposited: await monthDeposited(user.user_id),
        deposit_limit: user.deposit_limit != null ? Number(user.deposit_limit) : null,
        bonus_eligible: Number(user.wager_left) === 0 && (!C.DEPOSIT_BONUS_FIRST_ONLY || Number(user.total_deposited) === 0),
        pending_withdrawals: pend || [], methods: methodsAvailable(),
      });
    }

    if (user.banned) return bad(res, 403, "Аккаунт заблокирован");

    // ---------- пополнение ----------
    if (b.action === "deposit") {
      const amount = Number(b.amount);
      const method = String(b.method);
      if (!Number.isInteger(amount) || amount < C.MIN_DEPOSIT || amount > C.MAX_DEPOSIT)
        return bad(res, 400, `Сумма пополнения от ${money(C.MIN_DEPOSIT)} до ${money(C.MAX_DEPOSIT)}`);
      if (!methodsAvailable().some((m) => m.id === method)) return bad(res, 400, "Способ оплаты недоступен");
      if (user.excluded_until && new Date(user.excluded_until) > new Date()) return bad(res, 403, "Пополнение недоступно: вы взяли перерыв");
      if (user.deposit_limit != null && (await monthDeposited(user.user_id)) + amount > Number(user.deposit_limit))
        return bad(res, 403, `Превышен ваш месячный лимит пополнений (${money(Number(user.deposit_limit))})`);

      const { data: dep, error } = await sb.from("deposits")
        .insert({ user_id: user.user_id, amount, method, use_bonus: !!b.bonus }).select().single();
      if (error || !dep) return bad(res, 500, "Не удалось создать платёж");

      if (method === "cryptobot") {
        try {
          const inv = await createInvoice(dep.id, amount, C.WEBAPP_URL || "https://t.me");
          const url = inv.mini_app_invoice_url || inv.bot_invoice_url;
          await sb.from("deposits").update({ invoice_id: String(inv.invoice_id), pay_url: url }).eq("id", dep.id);
          return res.json({ id: dep.id, method, pay_url: url });
        } catch (e: any) {
          console.error(e?.message || e);
          await sb.from("deposits").update({ status: "expired" }).eq("id", dep.id);
          return bad(res, 502, "Платёжный сервис недоступен, попробуйте позже");
        }
      }
      // ручное пополнение: реквизиты + подтверждение админом
      await notifyAdmins(
        `💳 Заявка на пополнение #${dep.id}\nИгрок: ${user.username ? "@" + user.username : "id" + user.user_id} (ID ${user.user_id})\nСумма: ${money(amount)}${b.bonus ? " · с бонусом" : ""}\n\nПодтверждайте только после получения денег.`,
        [[{ text: "✅ Деньги получены", data: `adm:dpok:${dep.id}` }, { text: "❌ Отклонить", data: `adm:dpno:${dep.id}` }]]);
      return res.json({ id: dep.id, method, details: C.MANUAL_PAY_DETAILS, comment: `ID ${user.user_id}` });
    }

    // ---------- проверка оплаты CryptoBot (на случай, если вебхук не дошёл) ----------
    if (b.action === "check") {
      const { data: list } = await sb.from("deposits").select("*").eq("user_id", user.user_id)
        .eq("status", "pending").eq("method", "cryptobot").not("invoice_id", "is", null);
      let credited = 0;
      for (const d of list || []) {
        try {
          const r: any = await verifyAndCredit(d);
          if (r?.ok) credited += Number(r.amount) + Number(r.bonus || 0);
        } catch (e: any) { console.error("check", e?.message || e); }
      }
      const { data: fresh } = await sb.from("users").select("balance").eq("user_id", user.user_id).single();
      return res.json({ credited, balance: Number(fresh?.balance || 0) });
    }

    // ---------- вывод ----------
    if (b.action === "withdraw") {
      const amount = Number(b.amount);
      const method = b.method === "crypto" ? "crypto" : "requisites";
      const details = String(b.details || "").trim();
      if (!Number.isInteger(amount) || amount < C.MIN_WITHDRAW) return bad(res, 400, `Минимальный вывод ${money(C.MIN_WITHDRAW)}`);
      if (details.length < 5 || details.length > 200) return bad(res, 400, "Укажите реквизиты или адрес кошелька (5–200 символов)");
      const { data, error } = await sb.rpc("withdraw_request", {
        p_user: user.user_id, p_amount: amount, p_method: method, p_details: details,
        p_require_deposit: C.WITHDRAW_REQUIRES_DEPOSIT,
      });
      if (error) { console.error(error.message); return bad(res, 500, "Ошибка сервера"); }
      if (!data.ok) {
        const msg: Record<string, string> = {
          funds: "Недостаточно средств к выводу (бонус нужно сначала отыграть)",
          need_deposit: "Вывод доступен после первого пополнения",
          too_many: "Уже есть 3 необработанные заявки — дождитесь их выполнения",
          banned: "Аккаунт заблокирован",
        };
        return bad(res, 400, msg[data.error] || "Не удалось создать заявку");
      }
      await notifyAdmins(
        `💸 Заявка на вывод #${data.id}\nИгрок: ${user.username ? "@" + user.username : "id" + user.user_id} (ID ${user.user_id})\nСумма: ${money(amount)}\nСпособ: ${method === "crypto" ? "криптокошелёк" : "реквизиты"}\nКуда: ${details}`,
        [[{ text: "✅ Выплачено", data: `adm:wdpay:${data.id}` }, { text: "❌ Отклонить", data: `adm:wdrej:${data.id}` }]]);
      return res.json({ id: data.id, balance: Number(data.balance) });
    }

    // ---------- история ----------
    if (b.action === "history") {
      const types: Record<string, string[]> = {
        deposit: ["deposit", "bonus", "promo", "referral"],
        withdraw: ["withdraw", "withdraw_refund"],
        game: ["bet", "win"],
      };
      let q = sb.from("transactions").select("id,type,amount,balance_after,meta,created_at")
        .eq("user_id", user.user_id).order("id", { ascending: false }).limit(30);
      if (types[b.filter]) q = q.in("type", types[b.filter]);
      if (Number.isInteger(b.before)) q = q.lt("id", b.before);
      const { data } = await q;
      // статусы выводов
      const wids = (data || []).map((t: any) => t.meta?.withdrawal).filter(Boolean);
      const st: Record<string, string> = {};
      if (wids.length) {
        const { data: w } = await sb.from("withdrawals").select("id,status").in("id", wids);
        (w || []).forEach((x: any) => (st[x.id] = x.status));
      }
      return res.json({ items: (data || []).map((t: any) => ({ ...t, wd_status: t.meta?.withdrawal ? st[t.meta.withdrawal] : undefined })) });
    }
    return bad(res, 400, "Неизвестное действие");
  } catch (e: any) {
    console.error("wallet error:", e?.message || e);
    return bad(res, 500, "Ошибка сервера");
  }
}

import { sb } from "./db";
import * as C from "./config";
import { tgSend } from "./tg";

/** Зачисляет оплаченный депозит (идемпотентно) и уведомляет игрока и пригласившего. */
export async function creditDeposit(id: number) {
  const { data, error } = await sb.rpc("deposit_credit", {
    p_id: id, p_bonus_pct: C.DEPOSIT_BONUS_PCT, p_bonus_max: C.DEPOSIT_BONUS_MAX, p_wager_mult: C.DEPOSIT_BONUS_WAGER,
    p_first_only: C.DEPOSIT_BONUS_FIRST_ONLY, p_ref_pct: C.REF_PCT, p_ref_max: C.REF_MAX, p_ref_wager: C.REF_WAGER,
  });
  if (error) throw new Error(`deposit_credit: ${error.message}`);
  if (data?.ok) {
    const f = (n: number) => `${Math.floor(n).toLocaleString("ru-RU")} ₽`;
    await tgSend(data.user_id, `✅ Пополнение ${f(data.amount)} зачислено${data.bonus ? ` + бонус ${f(data.bonus)} (вейджер ×${C.DEPOSIT_BONUS_WAGER})` : ""}.\nБаланс: ${f(data.balance)}`);
    if (data.ref_user && data.ref_reward) await tgSend(data.ref_user, `🎁 Ваш друг сделал первый депозит. Вам начислен бонус ${f(data.ref_reward)} (вейджер ×${C.REF_WAGER}).`);
  }
  return data;
}

/** Проверяет счёт CryptoBot прямым запросом к API и, если он оплачен на нужную сумму, зачисляет депозит. */
export async function verifyAndCredit(dep: any) {
  const { getInvoice } = await import("./cryptopay");
  const inv = await getInvoice(dep.invoice_id);
  if (!inv) return { ok: false };
  if (inv.status === "paid" && String(inv.payload) === String(dep.id) && Number(inv.amount) === Number(dep.amount)) {
    return creditDeposit(dep.id);
  }
  if (inv.status === "expired") await sb.from("deposits").update({ status: "expired" }).eq("id", dep.id).eq("status", "pending");
  return { ok: false };
}

export const methodsAvailable = () => [
  ...(C.CRYPTOPAY_TOKEN ? [{ id: "cryptobot", name: "CryptoBot", sub: "TON · USDT · BTC" }] : []),
  ...(C.ADMINS.size && C.MANUAL_PAY_DETAILS ? [{ id: "manual", name: "Реквизиты", sub: "Перевод администратору" }] : []),
];


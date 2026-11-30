import { CRYPTOPAY_API, CRYPTOPAY_TOKEN } from "./config";

async function call(method: string, params: Record<string, any>) {
  const r = await fetch(`${CRYPTOPAY_API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Crypto-Pay-API-Token": CRYPTOPAY_TOKEN },
    body: JSON.stringify(params),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`CryptoPay ${method}: ${JSON.stringify(j.error || j)}`);
  return j.result;
}

/** Счёт на сумму в рублях; оплатить можно в любой поддерживаемой криптовалюте. */
export const createInvoice = (depositId: number, amountRub: number, returnUrl: string) =>
  call("createInvoice", {
    currency_type: "fiat", fiat: "RUB", amount: String(amountRub),
    description: `Пополнение MagnusGrade #${depositId}`,
    payload: String(depositId), expires_in: 3600, allow_comments: false, allow_anonymous: false,
    paid_btn_name: "callback", paid_btn_url: returnUrl,
  });

export async function getInvoice(invoiceId: string) {
  const res = await call("getInvoices", { invoice_ids: invoiceId });
  return (res?.items || [])[0] || null;
}

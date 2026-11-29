import { sb } from "../lib/db";
import { verifyAndCredit } from "../lib/deposits";

/**
 * Вебхук Crypto Pay: https://<домен>/api/pay-webhook?s=<WEBHOOK_SECRET>
 * Тело вебхука не считается доверенным: оплата подтверждается прямым запросом getInvoices.
 */
export default async function handler(req: any, res: any) {
  if (req.query?.s !== process.env.WEBHOOK_SECRET) return res.status(401).send("unauthorized");
  try {
    const inv = req.body?.payload;
    if (req.body?.update_type === "invoice_paid" && inv?.invoice_id) {
      const { data: dep } = await sb.from("deposits").select("*").eq("invoice_id", String(inv.invoice_id)).maybeSingle();
      if (dep && dep.status === "pending") {
        await verifyAndCredit(dep);
      }
    }
  } catch (e: any) { console.error("pay-webhook", e?.message || e); return res.status(500).send("error"); }
  res.status(200).send("ok");
}

import { bot } from "../lib/bot";

// Открыть один раз после деплоя: /api/setup?secret=ВАШ_WEBHOOK_SECRET
export default async function handler(req: any, res: any) {
  if (req.query.secret !== process.env.WEBHOOK_SECRET) return res.status(403).send("forbidden");
  const base = (process.env.WEBAPP_URL || "").replace(/\/$/, "");
  const url = `${base}/api/webhook`;
  await bot.api.setWebhook(url, {
    secret_token: process.env.WEBHOOK_SECRET,
    allowed_updates: ["message", "callback_query"],
    drop_pending_updates: true,
  });
  res.json({
    ok: true, webhook: url, info: await bot.api.getWebhookInfo(),
    cryptopay_webhook: process.env.CRYPTOPAY_TOKEN ? `${base}/api/pay-webhook?s=<WEBHOOK_SECRET>` : "CRYPTOPAY_TOKEN не задан — оплата CryptoBot отключена",
  });
}

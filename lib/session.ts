import { checkInitData } from "./auth";
import { ensureUser, parseRef } from "./db";

/** Проверяет подпись Telegram и возвращает пользователя из БД. Иначе отвечает 401 и возвращает null. */
export async function session(req: any, res: any) {
  const tg = checkInitData(String(req.headers["x-init-data"] || ""));
  if (!tg) { res.status(401).json({ error: "Откройте приложение через бота в Telegram" }); return null; }
  try {
    const { user } = await ensureUser(tg.id, tg.username ?? null, parseRef(tg.start_param));
    return { tg, user };
  } catch (e: any) {
    console.error("session:", e?.message || e);
    res.status(500).json({ error: "База данных недоступна" });
    return null;
  }
}

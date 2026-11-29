/** Лёгкая отправка сообщений Telegram (без инициализации grammY). */
export async function tgSend(chatId: number, text: string, buttons?: { text: string; data: string }[][]) {
  try {
    await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId, text,
        reply_markup: buttons ? { inline_keyboard: buttons.map((r) => r.map((b) => ({ text: b.text, callback_data: b.data }))) } : undefined,
      }),
    });
  } catch (e) { console.error("tgSend failed", e); }
}
export async function notifyAdmins(text: string, buttons?: { text: string; data: string }[][]) {
  const { ADMINS } = await import("./config");
  await Promise.all([...ADMINS].map((id) => tgSend(id, text, buttons)));
}

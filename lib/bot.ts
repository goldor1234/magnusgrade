import { Bot, InlineKeyboard } from "grammy";
import { ADMINS, WEBAPP_URL } from "./config";
import { sb, ensureUser, changeBalance, parseRef, withdrawable } from "./db";
import { creditDeposit } from "./deposits";
import { tgSend } from "./tg";

const APP = WEBAPP_URL;
const PAGE = 8;
type View = { text: string; kb: InlineKeyboard };
const f = (n: any) => `${Math.floor(Number(n) || 0).toLocaleString("ru-RU")} ₽`;
const who = (u: { username?: string | null; user_id: number }) => (u.username ? `@${u.username}` : `id${u.user_id}`);

export const bot = new Bot(process.env.BOT_TOKEN!);
bot.catch((e) => console.error("bot error:", e.error));

// ---------- клавиатуры и тексты ----------
const startKb = (uid: number) => {
  const k = new InlineKeyboard()
    .webApp("🎮 Играть", APP).row()
    .text("👤 Профиль", "profile").text("📜 История", "history");
  if (ADMINS.has(uid)) k.row().text("🛠 Админ-панель", "adm:home");
  return k;
};
const backKb = () => new InlineKeyboard().text("⬅️ Назад", "back");
const appKb = () => new InlineKeyboard().webApp("🎮 Играть", APP);

async function profileText(id: number) {
  const { data: u } = await sb.from("users").select("*").eq("user_id", id).maybeSingle();
  if (!u) return "Сначала нажми /start";
  const { data: s } = await sb.rpc("user_stats", { p_user: id });
  const rate = s.games ? ((s.wins / s.games) * 100).toFixed(1) : "0.0";
  return `👤 Профиль\n\nID: ${id}\nБаланс: ${f(u.balance)}\nДоступно к выводу: ${f(withdrawable(u))}\n` +
    (u.wager_left > 0 ? `Бонус: осталось отыграть ${f(u.wager_left)}\n` : "") +
    `Игр: ${s.games}\nПобед: ${s.wins} (${rate}%)\nПополнено: ${f(s.deposited)}\nВыведено: ${f(s.withdrawn)}`;
}

async function historyText(id: number) {
  const { data } = await sb.from("rounds").select("game,bet,multiplier,status,payout")
    .eq("user_id", id).neq("status", "active").order("id", { ascending: false }).limit(10);
  if (!data?.length) return "История пуста. Открой приложение и сыграй 🎮";
  return "📜 Последние игры:\n\n" + data.map((r) =>
    `${r.status === "won" ? "✅" : "❌"} ${r.game} · ${f(r.bet)} → ${r.status === "won" ? "+" + f(r.payout) : "-" + f(r.bet)}`).join("\n");
}

// меняет текст сообщения, а у сообщения с картинкой — подпись
async function show(ctx: any, text: string, kb: InlineKeyboard) {
  try {
    if (ctx.callbackQuery?.message?.photo) await ctx.editMessageCaption({ caption: text, reply_markup: kb });
    else await ctx.editMessageText(text, { reply_markup: kb });
  } catch (e: any) {
    if (!String(e?.description || e).includes("not modified")) throw e;
  }
}

// сброс «ожидания суммы» при любой команде админа
bot.use(async (ctx, next) => {
  const uid = ctx.from?.id;
  if (uid && ADMINS.has(uid) && ctx.message?.text?.startsWith("/"))
    await sb.from("admin_pending").delete().eq("admin_id", uid);
  await next();
});

// ---------- команды игрока ----------
bot.command("start", async (ctx) => {
  const id = ctx.from!.id;
  let user: any, isNew = false;
  try {
    ({ user, isNew } = await ensureUser(id, ctx.from!.username ?? null, parseRef(ctx.match)));
  } catch (e: any) {
    console.error("ensureUser failed:", e?.message || e);
    return ctx.reply("⚠️ Сервис временно недоступен. Попробуйте позже.");
  }
  const text =
    "🔮 Добро пожаловать в MarnusGrade!\n\n" +
    `Баланс: ${f(user.balance)}\n\n` +
    "Игры: Апгрейд, Crash, Mines, Рулетка, Слоты. Пополнение, бонусы и вывод — в приложении.\n\n" +
    "18+ · Играйте ответственно.\n\n/app — открыть приложение\n/profile — профиль\n/history — история";
  try {
    await ctx.replyWithPhoto(`${APP}/marnusgrade-welcome.png`, { caption: text, reply_markup: startKb(id) });
  } catch (e: any) {
    console.error("replyWithPhoto failed:", e?.message || e);
    await ctx.reply(text, { reply_markup: startKb(id) });
  }
});
bot.command(["app", "play"], (ctx) => ctx.reply("Игра только в приложении 👇", { reply_markup: appKb() }));
bot.command("profile", async (ctx) => ctx.reply(await profileText(ctx.from!.id), { reply_markup: backKb() }));
bot.command("history", async (ctx) => ctx.reply(await historyText(ctx.from!.id), { reply_markup: backKb() }));

bot.callbackQuery("profile", async (ctx) => { await show(ctx, await profileText(ctx.from.id), backKb()); await ctx.answerCallbackQuery(); });
bot.callbackQuery("history", async (ctx) => { await show(ctx, await historyText(ctx.from.id), backKb()); await ctx.answerCallbackQuery(); });
bot.callbackQuery("back", async (ctx) => {
  const { data: u } = await sb.from("users").select("balance").eq("user_id", ctx.from.id).maybeSingle();
  await show(ctx, `Баланс: ${f(u?.balance ?? 0)}\n\nИграть можно в приложении 👇`, startKb(ctx.from.id));
  await ctx.answerCallbackQuery();
});

// ---------- админ-панель ----------
async function adminHome(): Promise<View> {
  const { data: s } = await sb.rpc("admin_stats");
  return {
    text:
      `🛠 Админ-панель\n\nИгроков: ${s.users} (заблокировано ${s.banned})\nНа балансах игроков: ${f(s.total)}\n` +
      `Пополнено всего: ${f(s.deposits)}\nВыплачено всего: ${f(s.withdrawn)}\n` +
      `Ожидают вывода: ${s.wd_pending} на ${f(s.wd_pending_sum)}\nОжидают подтверждения пополнения: ${s.dp_pending}`,
    kb: new InlineKeyboard()
      .text(`💸 Выводы (${s.wd_pending})`, "adm:wdlist").text(`💳 Пополнения (${s.dp_pending})`, "adm:dplist").row()
      .text("👥 Игроки", "adm:list:0").text("🎟 Промокоды", "adm:promos").row()
      .text("🔄 Обновить", "adm:home").text("🚪 Выйти", "back"),
  };
}

async function adminList(page: number): Promise<View> {
  const { data: rows, count } = await sb.from("users")
    .select("user_id,username,balance,banned", { count: "exact" })
    .order("balance", { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
  if (!rows?.length && page > 0) return adminList(0);
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));
  const kb = new InlineKeyboard();
  for (const r of rows ?? []) kb.text(`${who(r)} · ${f(r.balance)}${r.banned ? " 🚫" : ""}`, `adm:u:${r.user_id}:${page}`).row();
  if (page > 0) kb.text("⬅️", `adm:list:${page - 1}`);
  if (page < pages - 1) kb.text("➡️", `adm:list:${page + 1}`);
  if (page > 0 || page < pages - 1) kb.row();
  kb.text("🏠 В панель", "adm:home");
  return { text: rows?.length ? `👥 Игроки (по балансу), стр. ${page + 1} из ${pages}\nВсего: ${count}` : "Игроков пока нет.", kb };
}

async function adminCard(uid: number, page = 0): Promise<View> {
  const kb = new InlineKeyboard();
  const { data: u } = await sb.from("users").select("*").eq("user_id", uid).maybeSingle();
  if (!u) return { text: "Игрок не найден.", kb: kb.text("⬅️ К списку", `adm:list:${page}`) };
  const { data: s } = await sb.rpc("user_stats", { p_user: uid });
  const text =
    `👤 ${u.username ? "@" + u.username : "без username"}\nID: ${u.user_id}\nБаланс: ${f(u.balance)} (к выводу ${f(withdrawable(u))})\n` +
    `Статус: ${u.banned ? "🚫 заблокирован" : "✅ активен"}\n` +
    `Регистрация: ${new Date(u.created_at).toLocaleDateString("ru-RU")}${u.referred_by ? `\nПриглашён: id${u.referred_by}` : ""}\n\n` +
    `Игр: ${s.games}, побед: ${s.wins}\nПоставлено: ${f(s.bets)}, выиграно: ${f(s.payouts)}\nПополнено: ${f(s.deposited)}, выведено: ${f(s.withdrawn)}`;
  for (const a of [100, 1000, 10000]) kb.text(`💰 +${a}`, `adm:give:${uid}:${page}:${a}`);
  kb.row().text("✏️ Другая сумма", `adm:custom:${uid}:${page}`).row()
    .text(u.banned ? "✅ Разбанить" : "🚫 Забанить", `adm:${u.banned ? "unban" : "ban"}:${uid}:${page}`).row()
    .text("⬅️ К списку", `adm:list:${page}`);
  return { text, kb };
}

async function withdrawList(): Promise<View> {
  const { data } = await sb.from("withdrawals").select("*").eq("status", "pending").order("id").limit(20);
  const kb = new InlineKeyboard();
  for (const w of data ?? []) kb.text(`#${w.id} · id${w.user_id} · ${f(w.amount)}`, `adm:wd:${w.id}`).row();
  kb.text("🏠 В панель", "adm:home");
  return { text: data?.length ? "💸 Заявки на вывод:" : "Необработанных заявок на вывод нет.", kb };
}
async function withdrawCard(id: number): Promise<View> {
  const { data: w } = await sb.from("withdrawals").select("*").eq("id", id).maybeSingle();
  const kb = new InlineKeyboard();
  if (!w) return { text: "Заявка не найдена.", kb: kb.text("⬅️ Назад", "adm:wdlist") };
  const { data: u } = await sb.from("users").select("username").eq("user_id", w.user_id).maybeSingle();
  if (w.status === "pending")
    kb.text("✅ Выплачено", `adm:wdpay:${w.id}`).text("❌ Отклонить", `adm:wdrej:${w.id}`).row();
  kb.text("⬅️ К заявкам", "adm:wdlist");
  const st = { pending: "⏳ ожидает", paid: "✅ выплачено", rejected: "❌ отклонено" }[w.status as "pending"];
  return {
    text: `💸 Вывод #${w.id}\nСтатус: ${st}\nИгрок: ${who({ username: u?.username, user_id: w.user_id })} (ID ${w.user_id})\nСумма: ${f(w.amount)}\n` +
      `Способ: ${w.method === "crypto" ? "криптокошелёк" : "реквизиты"}\nКуда: ${w.details}\nСоздана: ${new Date(w.created_at).toLocaleString("ru-RU")}\n\n` +
      "Сначала переведите деньги игроку, затем нажмите «Выплачено». «Отклонить» вернёт сумму на баланс игрока.",
    kb,
  };
}

async function depositList(): Promise<View> {
  const { data } = await sb.from("deposits").select("*").eq("status", "pending").eq("method", "manual").order("id").limit(20);
  const kb = new InlineKeyboard();
  for (const d of data ?? [])
    kb.text(`#${d.id} · id${d.user_id} · ${f(d.amount)}`, `adm:dp:${d.id}`).row();
  kb.text("🏠 В панель", "adm:home");
  return { text: data?.length ? "💳 Ожидают подтверждения:" : "Заявок на ручное пополнение нет.", kb };
}
async function depositCard(id: number): Promise<View> {
  const { data: d } = await sb.from("deposits").select("*").eq("id", id).maybeSingle();
  const kb = new InlineKeyboard();
  if (!d) return { text: "Заявка не найдена.", kb: kb.text("⬅️ Назад", "adm:dplist") };
  if (d.status === "pending") kb.text("✅ Деньги получены", `adm:dpok:${d.id}`).text("❌ Отклонить", `adm:dpno:${d.id}`).row();
  kb.text("⬅️ К заявкам", "adm:dplist");
  return { text: `💳 Пополнение #${d.id}\nСтатус: ${d.status}\nИгрок ID: ${d.user_id}\nСумма: ${f(d.amount)}${d.use_bonus ? "\nС бонусом" : ""}`, kb };
}

async function promoList(): Promise<View> {
  const { data } = await sb.from("promo_codes").select("*").order("created_at", { ascending: false }).limit(15);
  const text = "🎟 Промокоды\n\n" + (data?.length ? data.map((p) =>
    `${p.active ? "🟢" : "⚪️"} ${p.code} — ${f(p.amount)}, использовано ${p.used}/${p.max_uses}`).join("\n") : "Пока нет.") +
    "\n\nСоздать: /promo КОД СУММА КОЛ-ВО\nОтключить: /delpromo КОД";
  return { text, kb: new InlineKeyboard().text("🏠 В панель", "adm:home") };
}

const isAdmin = (ctx: any) => ADMINS.has(ctx.from?.id);

bot.command("admin", async (ctx) => { if (!isAdmin(ctx)) return; const v = await adminHome(); await ctx.reply(v.text, { reply_markup: v.kb }); });
bot.command("user", async (ctx) => {
  if (!isAdmin(ctx)) return;
  const id = Number(ctx.match.trim());
  if (!id) return ctx.reply("Использование: /user <id>");
  const v = await adminCard(id);
  await ctx.reply(v.text, { reply_markup: v.kb });
});
bot.command("stats", async (ctx) => {
  if (!isAdmin(ctx)) return;
  const { data: s } = await sb.rpc("admin_stats");
  await ctx.reply(`📊 Статистика\n\nИгроков: ${s.users}\nИгр: ${s.games}\nПоставлено: ${f(s.bets)}\nВыплачено игрокам: ${f(s.payouts)}\nМаржа по играм: ${f(s.bets - s.payouts)}\n` +
    `Пополнено: ${f(s.deposits)}\nВыведено: ${f(s.withdrawn)}\nНа балансах игроков: ${f(s.total)}`);
});
bot.command("give", async (ctx) => {
  if (!isAdmin(ctx)) return;
  const [id, amount] = ctx.match.trim().split(/\s+/).map(Number);
  if (!id || !Number.isInteger(amount)) return ctx.reply("Использование: /give <id> <сумма>");
  const nb = await changeBalance(id, amount);
  await ctx.reply(nb === null ? "Пользователь не найден" : `Готово ✅ Баланс: ${f(nb)}`);
});
bot.command(["ban", "unban"], async (ctx) => {
  if (!isAdmin(ctx)) return;
  const id = Number(ctx.match.trim());
  if (!id) return ctx.reply("Использование: /ban <id> или /unban <id>");
  if (ADMINS.has(id)) return ctx.reply("Админа блокировать нельзя");
  const { data } = await sb.from("users").update({ banned: ctx.msg.text!.startsWith("/ban") }).eq("user_id", id).select();
  await ctx.reply(data?.length ? "Готово ✅" : "Пользователь не найден");
});
bot.command("promo", async (ctx) => {
  if (!isAdmin(ctx)) return;
  const [code, amount, uses] = ctx.match.trim().split(/\s+/);
  const a = Number(amount), n = Number(uses || 1);
  if (!/^[A-Za-z0-9_-]{3,32}$/.test(code || "") || !Number.isInteger(a) || a <= 0 || !Number.isInteger(n) || n <= 0)
    return ctx.reply("Использование: /promo КОД СУММА [КОЛ-ВО АКТИВАЦИЙ]\nНапример: /promo WELCOME 500 100");
  const { error } = await sb.from("promo_codes").upsert({ code: code.toUpperCase(), amount: a, max_uses: n, active: true });
  await ctx.reply(error ? "Ошибка: " + error.message : `Готово ✅ ${code.toUpperCase()} — ${f(a)}, активаций: ${n}`);
});
bot.command("delpromo", async (ctx) => {
  if (!isAdmin(ctx)) return;
  const { data } = await sb.from("promo_codes").update({ active: false }).eq("code", ctx.match.trim().toUpperCase()).select();
  await ctx.reply(data?.length ? "Промокод отключён ✅" : "Не найден");
});
bot.command("withdrawals", async (ctx) => { if (!isAdmin(ctx)) return; const v = await withdrawList(); await ctx.reply(v.text, { reply_markup: v.kb }); });

bot.callbackQuery(/^adm:/, async (ctx) => {
  if (!ADMINS.has(ctx.from.id)) return ctx.answerCallbackQuery({ text: "Нет доступа", show_alert: true });
  await sb.from("admin_pending").delete().eq("admin_id", ctx.from.id);
  const [, action, a, b, c] = ctx.callbackQuery.data!.split(":");
  let v: View, toast: string | undefined;
  if (action === "home") v = await adminHome();
  else if (action === "list") v = await adminList(+a);
  else if (action === "u") v = await adminCard(+a, +b);
  else if (action === "promos") v = await promoList();
  else if (action === "wdlist") v = await withdrawList();
  else if (action === "wd") v = await withdrawCard(+a);
  else if (action === "wdpay" || action === "wdrej") {
    const paid = action === "wdpay";
    const { data } = await sb.rpc("withdraw_resolve", { p_id: +a, p_admin: ctx.from.id, p_paid: paid, p_note: null });
    if (data?.ok) {
      toast = paid ? "Отмечено как выплачено" : "Отклонено, деньги возвращены игроку";
      await tgSend(data.user_id, paid
        ? `✅ Ваш вывод ${f(data.amount)} выплачен.`
        : `❌ Заявка на вывод ${f(data.amount)} отклонена. Сумма возвращена на баланс. Если есть вопросы — напишите в поддержку.`);
    } else toast = "Заявка уже обработана";
    v = await withdrawCard(+a);
  } else if (action === "dplist") v = await depositList();
  else if (action === "dp") v = await depositCard(+a);
  else if (action === "dpok") {
    const r = await creditDeposit(+a);
    toast = r?.ok ? `Зачислено ${f(r.amount)}${r.bonus ? " + бонус " + f(r.bonus) : ""}` : "Заявка уже обработана";
    v = await depositCard(+a);
  } else if (action === "dpno") {
    const { data } = await sb.from("deposits").update({ status: "rejected" }).eq("id", +a).eq("status", "pending").select();
    if (data?.length) await tgSend(data[0].user_id, `❌ Заявка на пополнение #${a} отклонена. Если вы перевели деньги — напишите в поддержку.`);
    toast = data?.length ? "Отклонено" : "Заявка уже обработана";
    v = await depositCard(+a);
  } else if (action === "ban" || action === "unban") {
    if (ADMINS.has(+a)) return ctx.answerCallbackQuery({ text: "Админа блокировать нельзя", show_alert: true });
    await sb.from("users").update({ banned: action === "ban" }).eq("user_id", +a);
    v = await adminCard(+a, +b);
    toast = action === "ban" ? "Игрок заблокирован" : "Игрок разблокирован";
  } else if (action === "give") {
    const nb = await changeBalance(+a, +c);
    v = await adminCard(+a, +b);
    toast = nb === null ? "Игрок не найден" : `+${c} ₽. Баланс: ${nb}`;
  } else if (action === "custom") {
    await sb.from("admin_pending").upsert({ admin_id: ctx.from.id, target: +a, page: +b });
    v = {
      text: `Введи сумму числом для игрока ${a}.\nМинус — забрать (например -500).`,
      kb: new InlineKeyboard().text("❌ Отмена", `adm:u:${a}:${b}`),
    };
  } else return ctx.answerCallbackQuery();
  await show(ctx, v.text, v.kb);
  await ctx.answerCallbackQuery({ text: toast });
});

// ввод своей суммы (админ после кнопки «Другая сумма»)
bot.on("message:text", async (ctx) => {
  if (!ADMINS.has(ctx.from.id)) return;
  const { data: p } = await sb.from("admin_pending").select("*").eq("admin_id", ctx.from.id).maybeSingle();
  if (!p) return;
  const amount = Number(ctx.message.text.trim());
  if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 1e9)
    return ctx.reply("Нужно целое число, например 500 или -500 (не 0 и не больше миллиарда).");
  await sb.from("admin_pending").delete().eq("admin_id", ctx.from.id);
  const nb = await changeBalance(p.target, amount);
  const v = await adminCard(p.target, p.page);
  await ctx.reply((nb !== null ? `Готово: ${amount > 0 ? "+" : ""}${amount} ₽\n\n` : "") + v.text, { reply_markup: v.kb });
});

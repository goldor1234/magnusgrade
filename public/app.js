(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

  const S = {
    route: localStorage.getItem("marnusgrade-age-ok") === "1" ? "home" : "welcome",
    tab: "home", ready: false, gate: false, me: null, cfg: null,
    balance: 0, withdrawable: 0, bonusLocked: 0,
    bet: 100, filter: "Все", search: "", histFilter: "Все",
    up: { mult: 2, busy: false, result: null, angle: null },
    cr: { view: null, recent: [], t0: 0, busy: false, auto: "", poll: 0, raf: 0 },
    mn: { view: null, busy: false, count: 3 },
    rl: { pick: "red", busy: false, result: null, last: [], wheel: 0 },
    sl: { busy: false, result: null, cycles: null, y: null },
    wal: null, hist: { items: [], more: false, loading: false }, bonus: null, ref: null, fair: null,
    dep: { method: null, amount: 1000, bonus: true, created: null, poll: 0 },
    wd: { type: "requisites", details: "", amount: 1000 },
    toastTimer: 0, token: 0, stack: [],
  };

  // ---------- утилиты ----------
  const fmt = (n) => Math.floor(Number(n) || 0).toLocaleString("ru-RU");
  const money = (n) => `${fmt(n)} ₽`;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const mult2 = (m) => (Math.floor(Number(m) * 100) / 100).toFixed(2);
  const dt = (iso) => new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  const toast = (m) => {
    const el = $("#toast"); el.textContent = m; el.classList.add("show");
    clearTimeout(S.toastTimer); S.toastTimer = setTimeout(() => el.classList.remove("show"), 3400);
  };
  async function api(path, body) {
    const r = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", "X-Init-Data": tg ? tg.initData : "" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || "Не удалось выполнить запрос"); e.status = r.status; throw e; }
    return d;
  }
  const setBalance = (b) => { if (b == null) return; S.balance = Number(b); $("#headerBalance").textContent = money(S.balance); };
  const cfg = () => S.cfg;
  const clampBet = () => {
    const c = cfg(); if (!c) return;
    S.bet = Math.max(c.min_bet, Math.min(c.max_bet, Math.floor(Number(S.bet) || c.min_bet)));
  };
  const openLink = (url) => {
    try {
      if (tg && /^https:\/\/t\.me\//.test(url) && tg.openTelegramLink) tg.openTelegramLink(url);
      else if (tg && tg.openLink) tg.openLink(url); else window.open(url, "_blank");
    } catch (_) { window.open(url, "_blank"); }
  };
  const act = async (fn) => { try { return await fn(); } catch (e) { if (e.status === 401) { S.gate = true; render(); } else toast(e.message); } };

  // ---------- общие блоки ----------
  const head = (title, sub) => `<header class="page-head"><h1 class="page-title">${title}</h1><p class="page-subtitle">${sub}</p></header>`;
  const section = (title, action = "", route = "") =>
    `<div class="section-heading"><h2>${title}</h2>${action ? `<button data-route="${route}">${action}</button>` : ""}</div>`;
  const games = [
    { title: "Апгрейд", art: "×2", desc: "Повысь свою ставку", route: "upgrade" },
    { title: "Crash", art: "↗", desc: "Успей забрать", route: "crash" },
    { title: "Mines", art: "×5", desc: "Найди свой множитель", route: "mines" },
    { title: "Рулетка", art: "36", desc: "Один спин — один шанс", route: "roulette" },
    { title: "Слоты", art: "777", desc: "Три барабана, одна линия", route: "slots", cat: "Слоты" },
  ];
  const GAME_ROUTES = ["upgrade", "crash", "mines", "roulette", "slots"];
  const gameCard = (g) => `<button class="game-card ${g.title === "Апгрейд" ? "light" : ""}" data-route="${g.route}">
    <span class="game-art">${g.art}</span><span class="game-name">${g.title}</span><span class="game-desc">${g.desc}</span></button>`;
  const dial = (chance, label = "шанс успеха", o = {}) => {
    const c = 2 * Math.PI * 83;
    const center = o.center || (label === "MagnusGrade" ? '<img class="dial-logo" src="./marnusgrade-mark.png" alt="MagnusGrade">' : `<strong>${chance}%</strong><small>${label}</small>`);
    const ptr = o.ptr != null ? `<div class="dial-ptr" id="dialPtr" style="transform:rotate(${o.ptr}deg)"><i></i></div>` : "";
    return `<div class="round-center"><div class="dial ${o.cls || ""}" aria-label="${chance}%"><svg viewBox="0 0 220 220" aria-hidden="true">
      <circle class="dial-track" cx="110" cy="110" r="83"/><circle class="dial-glow" cx="110" cy="110" r="63"/>
      <circle class="dial-arc" cx="110" cy="110" r="83" stroke-dasharray="${(chance / 100) * c} ${c}"/>
      <circle cx="110" cy="110" r="105" fill="none" stroke="#555" stroke-width="1" stroke-dasharray="1 6"/></svg>
      ${ptr}<div class="dial-center">${center}</div></div></div>`;
  };
  const betTools = (disabled = false) => `<label class="section-label">Сумма ставки</label>
    <div class="input-box"><input id="betInput" data-input="bet" type="number" inputmode="numeric" min="${cfg().min_bet}" value="${S.bet}" ${disabled ? "disabled" : ""} aria-label="Сумма ставки">
    <div class="quick-inline"><button data-action="bet-half" ${disabled ? "disabled" : ""}>½</button><button data-action="bet-double" ${disabled ? "disabled" : ""}>×2</button><button data-action="bet-max" ${disabled ? "disabled" : ""}>MAX</button></div></div>
    <p class="form-help">От ${money(cfg().min_bet)} до ${money(cfg().max_bet)}</p>`;
  const resultCard = (r) => r ? `<div class="result-card ${r.win ? "win" : "lose"}"><strong>${esc(r.title)}</strong><small>${esc(r.sub || "")}</small></div>` : "";
  const listRow = (icon, title, sub, amount, plus) =>
    `<div class="list-card"><span class="list-icon">${icon}</span><div class="list-copy"><strong>${esc(title)}</strong><small>${esc(sub)}</small></div><strong class="list-amount ${plus ? "plus" : ""}">${esc(amount)}</strong></div>`;

  // ---------- главная и список игр ----------
  function home() {
    const b = cfg().bonus;
    return `${head("Игра начинается здесь", "Твой ход. Твои правила.")}
      <button class="hero" data-route="deposit" style="width:100%;text-align:left">
        <span class="hero-eyebrow">Бонус к депозиту</span><h2>Больше игры.<br>Больше моментов.</h2>
        <span class="chip-light">Бонус +${b.pct}%</span><img class="hero-mark" src="./marnusgrade-mark.png" alt=""></button>
      ${section("Оригинальные игры", "Все →", "games")}<div class="game-grid">${games.map(gameCard).join("")}</div>
      <p class="minor-note">18+ · Играйте ответственно</p>`;
  }
  function gamesPage() {
    return `<div class="games-page">${head("Все игры", "Найди свой ритм")}
      <label class="search-box"><span aria-hidden="true">⌕</span><input id="gameSearch" type="search" placeholder="Название игры" value="${esc(S.search)}"></label>
      <div class="pills">${["Все", "Оригинальные", "Слоты"].map((x) => `<button class="pill ${S.filter === x ? "selected" : ""}" data-filter="${x}">${x}</button>`).join("")}</div>
      <p class="overline">MAGNUSGRADE ORIGINALS</p>
      <div class="game-grid" id="filteredGames">${games.map(gameCard).join("")}</div>
      <button class="wide-card" style="width:100%;margin-top:18px" data-route="fair"><span>Проверяемая честность<small class="sub">Каждый раунд можно перепроверить</small></span><span class="arrow">→</span></button></div>`;
  }
  function applyGameFilter() {
    $$("#filteredGames .game-card").forEach((card, i) => {
      const g = games[i];
      const okCat = S.filter === "Все" || (S.filter === "Слоты" ? g.cat === "Слоты" : g.cat !== "Слоты");
      const okSearch = g.title.toLowerCase().includes(S.search.toLowerCase());
      card.style.display = okCat && okSearch ? "" : "none";
    });
  }

  // ---------- Апгрейд ----------
  function upgrade() {
    const u = S.up, opt = cfg().multipliers.find((x) => x.m === u.mult) || cfg().multipliers[0];
    const done = u.result && !u.busy;
    const center = u.busy ? "<strong>…</strong><small>крутим</small>"
      : done ? `<strong>${u.result.rollPct}</strong><small>выпало · нужно &lt; ${opt.chance}</small>` : null;
    return `${head("Апгрейд", "Больше множитель — меньше шанс")}
      ${dial(opt.chance, "шанс успеха", { ptr: u.busy ? (u.angle ?? 0) : u.angle, cls: u.busy ? "spinning" : done ? (u.result.win ? "win" : "lose") : "", center })}
      <div class="multiplier-row">${cfg().multipliers.map((x) => `<button class="pill ${u.mult === x.m ? "selected" : ""}" data-mult="${x.m}" ${u.busy ? "disabled" : ""}>×${x.m}</button>`).join("")}</div>
      ${betTools(u.busy)}<div class="summary-row"><span>Возможный выигрыш</span><strong id="upWin">${money(S.bet * u.mult)}</strong></div>
      <button class="primary-btn" data-action="upgrade" ${u.busy ? "disabled" : ""}>${u.busy ? "Крутим…" : "Апгрейд　→"}</button>
      ${resultCard(done ? u.result : null)}<p class="minor-note">Шанс ${opt.chance}% · Результат считает сервер · <a data-route="fair" style="text-decoration:underline">проверить честность</a></p>`;
  }
  const haptic = (kind) => { try { const h = tg && tg.HapticFeedback; if (!h) return; if (kind === "tick") h.impactOccurred("light"); else h.notificationOccurred(kind); } catch (_) {} };
  const reducedMotion = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** Крутит стрелку, пока сервер считает бросок, затем плавно тормозит ровно на выпавшем значении. */
  async function playUpgrade() {
    const u = S.up; if (u.busy) return; clampBet();
    u.busy = true; u.result = null; render();
    const ptr = $("#dialPtr"), reduce = reducedMotion();
    let angle = u.angle ?? 0, spinning = true, raf = 0, last = performance.now();
    const spin = (now) => {
      if (!spinning) return;
      angle += (900 * (now - last)) / 1000; last = now;
      if (ptr) ptr.style.transform = `rotate(${angle}deg)`;
      raf = requestAnimationFrame(spin);
    };
    if (!reduce) { raf = requestAnimationFrame(spin); haptic("tick"); }
    let d;
    try {
      [d] = await Promise.all([api("/api/game", { game: "upgrade", bet: S.bet, mult: u.mult }), new Promise((ok) => setTimeout(ok, reduce ? 0 : 900))]);
    } catch (e) {
      spinning = false; cancelAnimationFrame(raf); u.busy = false; u.angle = null;
      if (e.status === 401) S.gate = true; else toast(e.message);
      render(); return;
    }
    spinning = false; cancelAnimationFrame(raf);
    const target = d.roll * 360, a0 = angle % 360;
    const total = 720 + ((target - a0 + 360) % 360); // ещё два оборота и точная остановка на значении броска
    const dur = reduce ? 0 : 2400;
    await new Promise((done) => {
      const t0 = performance.now();
      const step = (now) => {
        const p = dur ? Math.min(1, (now - t0) / dur) : 1;
        const a = a0 + total * (1 - Math.pow(1 - p, 3)); // ease-out
        const el = $("#dialPtr"); if (el) el.style.transform = `rotate(${a}deg)`;
        if (p < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
    u.angle = target;
    setBalance(d.balance);
    u.result = { win: d.win, rollPct: (d.roll * 100).toFixed(2), title: d.win ? `Выигрыш +${money(d.payout)}` : `Проигрыш −${money(S.bet)}`, sub: `Выпало ${(d.roll * 100).toFixed(2)} при шансе ${(d.chance * 100).toFixed(2)}% · раунд #${d.round}` };
    u.busy = false; haptic(d.win ? "success" : "error"); render();
  }

  // ---------- Crash ----------
  const crashMultAt = (ms) => Math.floor(100 * Math.exp((cfg().crash_growth * Math.max(0, ms)) / 1000)) / 100;
  function crash() {
    const c = S.cr, v = c.view, active = v && v.status === "active";
    const finished = v && !active;
    const label = active ? "В полёте" : finished ? (v.status === "won" ? "Забрано" : "Краш") : "Готов к старту";
    const big = active ? "1.00×" : finished ? `${mult2(v.status === "won" ? v.mult : v.crash)}×` : "—";
    const btn = c.busy ? `<button class="primary-btn" disabled>Подождите…</button>`
      : active ? `<button class="primary-btn" id="crBtn" data-action="cr-cash">Забрать ${money(v.bet)}</button>`
      : `<button class="primary-btn" data-action="cr-start">Поставить ${money(S.bet)}</button>`;
    return `${head("Crash", "Забери выигрыш до остановки")}
      <div class="pills">${(c.recent.length ? c.recent : []).map((x) => `<button class="pill ${x >= 2 ? "selected" : ""}" tabindex="-1">${mult2(x)}×</button>`).join("") || '<span class="form-help">Здесь появятся последние результаты</span>'}</div>
      <div class="chart-card"><span class="chart-label" id="crLabel">${label}</span><strong id="crMult">${big}</strong>
        <svg viewBox="0 0 320 120" preserveAspectRatio="none" aria-label="График множителя"><path d="M0 103H320M0 68H320M0 32H320" stroke="#333" fill="none"/>
        <path id="crPath" d="" stroke="#eee" stroke-width="3" fill="none"/><circle id="crDot" cx="3" cy="105" r="5" fill="#eee" ${active ? "" : 'style="display:none"'}/></svg>
      </div>
      ${betTools(active)}
      <label class="section-label" style="margin-top:12px">Автовывод (необязательно)</label>
      <div class="input-box"><input id="crAuto" data-input="auto" type="number" step="0.01" min="1.01" placeholder="например 2.00" value="${esc(active ? (v.auto ?? "") : c.auto)}" ${active ? "disabled" : ""}><span>×</span></div>
      <div style="margin-top:18px">${btn}</div>
      ${finished ? resultCard({ win: v.status === "won", title: v.status === "won" ? `Выигрыш +${money(v.payout)} (×${mult2(v.mult)})` : `Краш на ×${mult2(v.crash)} · −${money(v.bet)}`, sub: `Раунд #${v.id}` }) : ""}
      <p class="minor-note">${active ? `Ставка ${money(v.bet)} · раунд #${v.id}` : "Точка краша фиксируется до старта и раскрывается после раунда"}</p>`;
  }
  function crashFrame() {
    if (crashDraw()) S.cr.raf = requestAnimationFrame(crashFrame);
  }
  function crashDraw() {
    const c = S.cr, v = c.view;
    if (!v || v.status !== "active" || S.route !== "crash") return false;
    const el = performance.now() - c.t0, m = crashMultAt(el);
    const T = Math.max(8000, el * 1.1), M = Math.max(2, m * 1.15);
    let d = "", x = 3, y = 105;
    for (let i = 0; i <= 40; i++) {
      const t = (el * i) / 40;
      x = 3 + (t / T) * 307; y = 105 - ((crashMultAt(t) - 1) / (M - 1)) * 105;
      d += (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
    }
    $("#crPath") && $("#crPath").setAttribute("d", d);
    const dot = $("#crDot"); if (dot) { dot.setAttribute("cx", x); dot.setAttribute("cy", y); }
    $("#crMult") && ($("#crMult").textContent = `${mult2(m)}×`);
    const b = $("#crBtn"); if (b) b.textContent = `Забрать ${money(Math.floor(v.bet * m))}`;
    return true;
  }
  function crashStopLoops() { clearInterval(S.cr.poll); cancelAnimationFrame(S.cr.raf); S.cr.poll = 0; }
  function crashApply(d) {
    const c = S.cr, prev = c.view;
    setBalance(d.balance);
    if (d.recent) c.recent = d.recent;
    c.view = d.round;
    if (d.round && d.round.status === "active") {
      c.t0 = performance.now() - d.round.elapsed_ms;
      if (!c.poll) c.poll = setInterval(crashPoll, 700);
      cancelAnimationFrame(c.raf); c.raf = requestAnimationFrame(crashFrame);
    } else {
      crashStopLoops();
      if (prev && prev.status === "active" && d.round) {
        toast(d.round.status === "won" ? `Выигрыш +${money(d.round.payout)}` : `Краш на ×${mult2(d.round.crash)}`);
        api("/api/game", { game: "crash", action: "state" }).then((x) => { c.recent = x.recent || c.recent; if (S.route === "crash") render(); }).catch(() => {});
      }
    }
  }
  async function crashPoll() {
    if (S.route !== "crash") return crashStopLoops();
    try { const d = await api("/api/game", { game: "crash", action: "state" }); crashApply(d); if (!d.round || d.round.status !== "active") render(); } catch (_) {}
  }
  async function crashLoad() {
    await act(async () => { crashApply(await api("/api/game", { game: "crash", action: "state" })); render(); });
  }
  async function crashStart() {
    const c = S.cr; if (c.busy) return; clampBet(); c.busy = true; render();
    await act(async () => {
      const auto = c.auto === "" ? null : Number(c.auto);
      crashApply(await api("/api/game", { game: "crash", action: "start", bet: S.bet, auto }));
    });
    c.busy = false; render();
  }
  async function crashCash() {
    const c = S.cr; if (c.busy) return; c.busy = true;
    await act(async () => { crashApply(await api("/api/game", { game: "crash", action: "cashout" })); });
    c.busy = false; render();
  }

  // ---------- Mines ----------
  function mines() {
    const m = S.mn, v = m.view, active = v && v.status === "active", fin = v && !active;
    const cells = Array.from({ length: cfg().mines_cells }, (_, i) => {
      let cls = "", txt = "·", dis = !active || m.busy;
      if (v) {
        const opened = v.opened.includes(i), bomb = v.board && v.board.includes(i);
        if (opened) { cls = "safe"; txt = "◆"; dis = true; }
        else if (fin && bomb) { cls = "bomb" + (v.hit === i ? " hit" : ""); txt = "✹"; }
        else if (fin) cls = "dim";
      }
      return `<button class="mine-cell ${cls}" data-cell="${i}" ${dis ? "disabled" : ""} aria-label="Клетка ${i + 1}">${txt}</button>`;
    }).join("");
    const opts = cfg().mines_options.map((n) => `<button class="pill ${(active ? v.mines : m.count) === n ? "selected" : ""}" data-mines="${n}" ${active ? "disabled" : ""}>${n} ${n === 1 ? "мина" : n < 5 ? "мины" : "мин"}</button>`).join("");
    const main = m.busy ? `<button class="primary-btn" disabled>Подождите…</button>`
      : active ? `<button class="primary-btn" data-action="mn-cash" ${v.opened.length ? "" : "disabled"}>Забрать ${money(v.payout)}</button>`
      : `<button class="primary-btn" data-action="mn-start">Начать за ${money(S.bet)}</button>`;
    return `${head("Mines", "Открывай клетки. Не зацепи мину.")}
      <div class="pills">${opts}</div>
      <div class="mines-grid">${cells}</div>
      ${active ? `<div class="metric-card"><div><small>Множитель</small><strong style="font-size:16px">×${mult2(v.mult)}</strong></div><div style="text-align:right"><small>Следующий</small><strong style="font-size:16px">${v.next_mult ? "×" + mult2(v.next_mult) : "—"}</strong></div></div>` : ""}
      <div class="form-block">${betTools(active)}</div><div style="margin-top:14px">${main}</div>
      ${fin ? resultCard({ win: v.status === "won", title: v.status === "won" ? `Выигрыш +${money(v.payout)} (×${mult2(v.mult)})` : `Мина! −${money(v.bet)}`, sub: `Раунд #${v.id}` }) : ""}
      <p class="minor-note">${active ? `Открыто ${v.opened.length} из ${cfg().mines_cells - v.mines} безопасных · раунд #${v.id}` : "Положение мин задаётся до первого клика"}</p>`;
  }
  const mnApply = (d) => { setBalance(d.balance); S.mn.view = d.round; if (d.round) S.mn.count = d.round.mines; };
  async function mnLoad() { await act(async () => { mnApply(await api("/api/game", { game: "mines", action: "state" })); render(); }); }
  async function mnStart() {
    const m = S.mn; if (m.busy) return; clampBet(); m.busy = true; render();
    await act(async () => { mnApply(await api("/api/game", { game: "mines", action: "start", bet: S.bet, mines: m.count })); });
    m.busy = false; render();
  }
  async function mnReveal(cell) {
    const m = S.mn; if (m.busy) return; m.busy = true; render();
    await act(async () => {
      mnApply(await api("/api/game", { game: "mines", action: "reveal", cell }));
      const v = m.view; if (v && v.status === "lost") toast("Мина! Ставка потеряна"); else if (v && v.status === "won") toast(`Выигрыш +${money(v.payout)}`);
    });
    m.busy = false; render();
  }
  async function mnCash() {
    const m = S.mn; if (m.busy) return; m.busy = true; render();
    await act(async () => { mnApply(await api("/api/game", { game: "mines", action: "cashout" })); toast(`Выигрыш +${money(m.view.payout)}`); });
    m.busy = false; render();
  }

  // ---------- Рулетка ----------
  // порядок чисел на европейском колесе по часовой стрелке
  const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
  const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
  const WHEEL_STEP = 360 / WHEEL.length;
  const R_TRACK = 137, R_POCKET = 109; // радиус дорожки шарика и ячейки
  const polar = (r, deg) => [150 + r * Math.sin((deg * Math.PI) / 180), 150 - r * Math.cos((deg * Math.PI) / 180)];
  const pocketColor = (n) => (n === 0 ? "#2c7a43" : REDS.has(n) ? "#a82a2a" : "#161616");
  function wheelSvg(angle, hit, ballVisible, center) {
    const pocket = (n, i, hot) => {
      const c = i * WHEEL_STEP, a0 = c - WHEEL_STEP / 2, a1 = c + WHEEL_STEP / 2;
      const [x1, y1] = polar(126, a0), [x2, y2] = polar(126, a1), [x3, y3] = polar(92, a1), [x4, y4] = polar(92, a0);
      const d = `M${x1.toFixed(2)} ${y1.toFixed(2)}A126 126 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}L${x3.toFixed(2)} ${y3.toFixed(2)}A92 92 0 0 0 ${x4.toFixed(2)} ${y4.toFixed(2)}Z`;
      return `<path d="${d}" fill="${pocketColor(n)}" stroke="${hot ? "#f5d36b" : "#3a3a3a"}" stroke-width="${hot ? 2.6 : 1}"/>`;
    };
    const labels = WHEEL.map((n, i) => { const c = i * WHEEL_STEP, [x, y] = polar(109, c);
      return `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" transform="rotate(${c.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)})" text-anchor="middle" dominant-baseline="central" font-size="10" font-weight="700" fill="#fff">${n}</text>`; }).join("");
    const hot = hit == null ? "" : pocket(hit, WHEEL.indexOf(hit), true);
    const [bx, by] = polar(R_POCKET, 0);
    return `<svg viewBox="0 0 300 300" class="wheel-svg" aria-label="Колесо рулетки">
      <circle cx="150" cy="150" r="148" fill="#1d1d1d" stroke="#4a4a4a" stroke-width="2"/><circle cx="150" cy="150" r="137" fill="none" stroke="#2a2a2a" stroke-width="12"/>
      <g id="wheelG" transform="rotate(${angle} 150 150)">${WHEEL.map((n, i) => pocket(n, i, false)).join("")}${hot}${labels}
        <circle cx="150" cy="150" r="90" fill="#101010" stroke="#333"/>
        <g stroke="#555" stroke-width="3" stroke-linecap="round"><line x1="150" y1="104" x2="150" y2="196"/><line x1="104" y1="150" x2="196" y2="150"/></g>
        <g fill="#c9a94f"><circle cx="150" cy="100" r="5"/><circle cx="150" cy="200" r="5"/><circle cx="100" cy="150" r="5"/><circle cx="200" cy="150" r="5"/></g></g>
      <circle cx="150" cy="150" r="40" fill="#0b0b0b" stroke="#444"/>
      <text id="wheelCenter" x="150" y="150" text-anchor="middle" dominant-baseline="central" font-size="${center.length > 2 ? 18 : 30}" font-weight="800" fill="${center.color || "#fff"}">${center.text}</text>
      <circle id="rlBall" cx="${bx.toFixed(2)}" cy="${by.toFixed(2)}" r="5.5" fill="#fff" style="opacity:${ballVisible ? 1 : 0};filter:drop-shadow(0 0 4px #fff)"/>
      <path d="M150 0 L141 -14 L159 -14 Z" fill="#f5d36b" transform="translate(0 14)"/></svg>`;
  }
  function roulette() {
    const r = S.rl, pick = cfg().roulette.find((p) => p.id === r.pick);
    const center = r.busy ? { text: "…" } : r.result ? { text: String(r.result.n), color: r.result.color === "red" ? "#ff8a8a" : r.result.color === "green" ? "#8fd18f" : "#fff" } : { text: "?" };
    return `${head("Рулетка", "Европейская · одно зеро")}
      <div class="wheel-wrap">${wheelSvg(r.wheel || 0, r.busy ? null : r.result ? r.result.n : null, r.busy || !!r.result, center)}</div>
      <p class="center-note">${r.last.length ? "Последние в этой сессии: " + r.last.map((x) => `<span class="roul-chip ${x.color}">${x.n}</span>`).join("") : "Сделайте первую ставку"}</p>
      <div class="form-block"><label class="section-label">Ваш прогноз</label>
        <div class="options-3">${cfg().roulette.map((p) => `<button class="option-card ${r.pick === p.id ? "selected" : ""}" data-pick="${p.id}" ${r.busy ? "disabled" : ""}><strong>${p.label}</strong><small>×${p.mult}</small></button>`).join("")}</div></div>
      <div class="form-block">${betTools(r.busy)}</div>
      <div class="summary-row"><span>При выигрыше</span><strong id="rlWin">${money(S.bet * pick.mult)}</strong></div>
      <button class="primary-btn" data-action="roulette" ${r.busy ? "disabled" : ""}>${r.busy ? "Крутим…" : `Поставить ${money(S.bet)}`}</button>
      ${resultCard(r.result && !r.busy && { win: r.result.win, title: r.result.win ? `Выигрыш +${money(r.result.payout)}` : `Проигрыш −${money(r.result.bet)}`, sub: `Выпало ${r.result.n} · раунд #${r.result.round}` })}
      <p class="minor-note">Выплаты как в классической рулетке (ноль забирает ставки на 50/50)</p>`;
  }
  /** Колесо и шарик крутятся, пока сервер считает; затем шарик тормозит и падает в ячейку, выбранную сервером. */
  async function playRoulette() {
    const r = S.rl; if (r.busy) return; clampBet();
    const bet = S.bet; r.busy = true; r.result = null; render();
    const wg = $("#wheelG"), ball = $("#rlBall"), reduce = reducedMotion();
    let wa = r.wheel || 0, ba = 0, spinning = true, raf = 0, last = performance.now();
    const setWheel = (a) => wg && wg.setAttribute("transform", `rotate(${a} 150 150)`);
    const setBall = (ang, rad) => { if (!ball) return; const p = polar(rad, ang); ball.setAttribute("cx", p[0].toFixed(2)); ball.setAttribute("cy", p[1].toFixed(2)); };
    const spin = (now) => { if (!spinning) return; const dt = (now - last) / 1000; last = now; wa += 200 * dt; ba -= 420 * dt; setWheel(wa); setBall(ba, R_TRACK); raf = requestAnimationFrame(spin); };
    if (!reduce) { setBall(0, R_TRACK); raf = requestAnimationFrame(spin); haptic("tick"); }
    let d;
    try {
      [d] = await Promise.all([api("/api/game", { game: "roulette", bet, pick: r.pick }), new Promise((ok) => setTimeout(ok, reduce ? 0 : 1000))]);
    } catch (e) {
      spinning = false; cancelAnimationFrame(raf); r.busy = false; r.wheel = wa % 360;
      if (e.status === 401) S.gate = true; else toast(e.message);
      render(); return;
    }
    spinning = false; cancelAnimationFrame(raf);
    // выбранная сервером ячейка должна остановиться под маркером сверху, шарик — лечь в неё
    const theta = WHEEL.indexOf(d.n) * WHEEL_STEP;
    const w0 = wa % 360, wTotal = 360 + ((((-theta - w0) % 360) + 360) % 360);
    const b0 = ba % 360, bTotal = 1080 + ((b0 + 360) % 360);
    const dur = reduce ? 0 : 4800;
    await new Promise((done) => {
      const t0 = performance.now();
      const step = (now) => {
        const p = dur ? Math.min(1, (now - t0) / dur) : 1;
        setWheel(w0 + wTotal * (1 - Math.pow(1 - p, 3)));
        const sm = Math.min(1, Math.max(0, (p - 0.7) / 0.25)), drop = sm * sm * (3 - 2 * sm); // шарик скатывается в ячейку к концу
        setBall(b0 - bTotal * (1 - Math.pow(1 - p, 5)), R_TRACK + (R_POCKET - R_TRACK) * drop);
        if (p < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
    r.wheel = (w0 + wTotal) % 360;
    setBalance(d.balance);
    r.result = { n: d.n, color: d.color, win: d.win, payout: d.payout, round: d.round, bet };
    r.last = [{ n: d.n, color: d.color }, ...r.last].slice(0, 8);
    r.busy = false; haptic(d.win ? "success" : "error"); render();
  }

  // ---------- Слоты (игровой автомат) ----------
  const CELL = 72, CYCLE = 12; // высота ячейки, символов в барабане
  const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
  // барабан — замкнутая лента: каждый символ встречается дважды (только для вида, выплату определяет сервер)
  const makeCycle = () => shuffle([...cfg().slots.symbols, ...cfg().slots.symbols]);
  function slotInit() {
    const s = S.sl;
    if (!s.cycles) { s.cycles = [makeCycle(), makeCycle(), makeCycle()]; s.y = [0, 4 * CELL, 8 * CELL]; }
  }
  const reelStrip = (cycle) => [...cycle, ...cycle, ...cycle].map((x) => `<div class="reel-cell">${x}</div>`).join("");
  const reelOffset = (y) => -(CYCLE * CELL + (((y % (CYCLE * CELL)) + CYCLE * CELL) % (CYCLE * CELL)));
  function slots() {
    slotInit();
    const s = S.sl, c = cfg().slots, won = s.result && !s.busy && s.result.win;
    const lights = Array.from({ length: 14 }, (_, i) => `<i style="--i:${i}"></i>`).join("");
    return `${head("Слоты", `Три барабана · возврат ${c.rtp}%`)}
      <div class="slot-machine ${s.busy ? "spinning" : ""} ${won ? "win" : ""}">
        <div class="slot-marquee"><span>MAGNUS SLOTS</span><div class="slot-lights">${lights}</div></div>
        <div class="slot-body">
          <div class="slot-window"><div class="slot-reels">${[0, 1, 2].map((i) => `<div class="reel"><div class="reel-strip" id="reel${i}" style="transform:translateY(${reelOffset(s.y[i])}px)">${reelStrip(s.cycles[i])}</div></div>`).join("")}</div>
            <div class="slot-payline"><span>▶</span><span>◀</span></div><div class="slot-shade"></div></div>
          <button class="slot-lever ${s.busy ? "pulled" : ""}" data-action="slots" aria-label="Рычаг: крутить" ${s.busy ? "disabled" : ""}><span class="lever-stick"></span><span class="lever-knob"></span></button>
        </div>
        <div class="slot-display">${s.busy ? "КРУТИМ…" : s.result ? (s.result.win ? `ВЫИГРЫШ +${money(s.result.payout)}` : "НЕ ПОВЕЗЛО") : "ТЯНИТЕ РЫЧАГ"}</div>
      </div>
      <div style="margin-top:16px">${betTools(s.busy)}</div>
      <button class="primary-btn" style="margin-top:14px" data-action="slots" ${s.busy ? "disabled" : ""}>${s.busy ? "Крутим…" : `Крутить за ${money(S.bet)}`}</button>
      ${resultCard(s.result && !s.busy && { win: s.result.win, title: s.result.win ? `Выигрыш +${money(s.result.payout)} (×${s.result.mult})` : `Проигрыш −${money(s.result.bet)}`, sub: `Раунд #${s.result.round} · засчитывается только средняя линия` })}
      <p class="section-label" style="margin-top:18px">Таблица выплат (за три одинаковых)</p>
      <div class="paytable">${c.symbols.map((sym, i) => `<span>${sym} ${sym} ${sym}</span><span>×${c.triple[i]}</span>`).join("")}<span>🍒 🍒 + любой</span><span>×${c.two_cherries}</span></div>`;
  }
  /** Барабаны крутятся, пока сервер считает; затем останавливаются слева направо точно на выпавших символах. */
  async function playSlots() {
    slotInit();
    const s = S.sl; if (s.busy) return; clampBet();
    const bet = S.bet; s.busy = true; s.result = null; render();
    const reduce = reducedMotion(), L = CYCLE * CELL;
    const el = [0, 1, 2].map((i) => $("#reel" + i));
    const y = [...s.y];
    let spinning = true, raf = 0, last = performance.now();
    const paint = (i) => el[i] && (el[i].style.transform = `translateY(${reelOffset(y[i])}px)`);
    const loop = (now) => { if (!spinning) return; const dt = (now - last) / 1000; last = now; for (let i = 0; i < 3; i++) { y[i] += 1500 * dt; paint(i); } raf = requestAnimationFrame(loop); };
    if (!reduce) { raf = requestAnimationFrame(loop); haptic("tick"); }
    let d;
    try {
      [d] = await Promise.all([api("/api/game", { game: "slots", bet }), new Promise((ok) => setTimeout(ok, reduce ? 0 : 1100))]);
    } catch (e) {
      spinning = false; cancelAnimationFrame(raf); s.busy = false; s.y = y;
      if (e.status === 401) S.gate = true; else toast(e.message);
      render(); return;
    }
    spinning = false; cancelAnimationFrame(raf);
    // для каждого барабана выбираем позицию на ленте с нужным символом посередине и тормозим до неё
    const plan = [0, 1, 2].map((i) => {
      const cyc = s.cycles[i], spots = cyc.map((x, k) => (x === d.reels[i] ? k : -1)).filter((k) => k >= 0);
      const k = spots[Math.floor(Math.random() * spots.length)];
      const target = (((k - 1) * CELL) % L + L) % L; // символ k на средней строке
      const y0 = y[i], total = 2 * L + i * L + ((((target - y0) % L) + L) % L);
      return { y0, total, delay: i * 450, dur: 1300 + i * 150 };
    });
    await new Promise((done) => {
      const t0 = performance.now();
      const step = (now) => {
        let all = true;
        for (let i = 0; i < 3; i++) {
          const pl = plan[i], p = reduce ? 1 : Math.min(1, Math.max(0, (now - t0 - pl.delay) / pl.dur));
          const c1 = 1.1, ease = 1 + (c1 + 1) * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); // easeOutBack: небольшой «отскок» в конце
          y[i] = pl.y0 + pl.total * (p >= 1 ? 1 : ease); paint(i);
          if (p < 1) all = false; else if (!pl.stopped) { pl.stopped = true; haptic("tick"); }
        }
        if (all) done(); else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    s.y = [0, 1, 2].map((i) => ((plan[i].y0 + plan[i].total) % L + L) % L);
    setBalance(d.balance);
    s.result = { win: d.win, payout: d.payout, mult: d.mult, round: d.round, bet };
    s.busy = false; haptic(d.win ? "success" : "error"); render();
  }

  // ---------- Кошелёк ----------
  const TYPE_NAMES = { deposit: ["↓", "Пополнение"], bonus: ["★", "Бонус"], promo: ["★", "Промокод"], referral: ["★", "Реферальный бонус"], bet: ["−", "Ставка"], win: ["↗", "Выигрыш"], withdraw: ["↑", "Вывод"], withdraw_refund: ["↺", "Возврат вывода"], admin: ["⚙", "Корректировка"] };
  const WD_ST = { pending: "ожидает выплаты", paid: "выплачено", rejected: "отклонено" };
  const histRow = (t) => {
    const [icon, name] = TYPE_NAMES[t.type] || ["•", t.type];
    const game = t.meta && t.meta.game ? ` · ${t.meta.game}` : "";
    const st = t.wd_status ? ` · ${WD_ST[t.wd_status] || t.wd_status}` : "";
    const a = Number(t.amount);
    return listRow(icon, name + game, `${dt(t.created_at)}${st}${t.meta && t.meta.round ? " · #" + t.meta.round : ""}`, `${a > 0 ? "+" : "−"}${money(Math.abs(a))}`, a > 0);
  };
  function wallet() {
    const w = S.wal;
    return `${head("Кошелёк", "Все средства под контролем")}
      <div class="light-card"><small>Общий баланс</small><strong class="big-number">${money(S.balance)}</strong><hr>
        <div class="split"><div><small>Доступно к выводу</small><strong>${money(S.withdrawable)}</strong></div><div><small>Заблокировано бонусом</small><strong>${money(S.bonusLocked)}</strong></div></div></div>
      <div class="wallet-actions"><button class="primary-btn" data-route="deposit">＋ Пополнить</button><button class="secondary-btn" data-route="withdraw">↗ Вывести</button></div>
      ${w && w.pending_withdrawals.length ? section("Ожидают выплаты") + w.pending_withdrawals.map((x) => listRow("⏳", `Вывод #${x.id}`, dt(x.created_at), `−${money(x.amount)}`, false)).join("") : ""}
      ${section("Последние операции", "Все →", "history")}
      ${S.hist.items.slice(0, 5).map(histRow).join("") || '<p class="minor-note">Операций пока нет</p>'}`;
  }
  async function walletLoad() {
    await act(async () => {
      const [w, h] = await Promise.all([api("/api/wallet", { action: "summary" }), api("/api/wallet", { action: "history" })]);
      S.wal = w; S.hist.items = h.items; applySummary(w); render();
    });
  }
  function applySummary(w) { setBalance(w.balance); S.withdrawable = w.withdrawable; S.bonusLocked = w.bonus_locked; }

  function deposit() {
    const d = S.dep, w = S.wal, c = cfg(), methods = c.methods;
    if (d.created) return depositCreated();
    if (!methods.length) return `${head("Пополнение", "Способ оплаты")}<div class="feature-card"><strong>Пополнение временно недоступно</strong><p>Свяжитесь с поддержкой.</p></div><button class="primary-btn" style="margin-top:16px" data-route="support">Поддержка</button>`;
    if (!d.method || !methods.some((m) => m.id === d.method)) d.method = methods[0].id;
    const eligible = w ? w.bonus_eligible : true, useBonus = eligible && d.bonus;
    const bonusAmt = useBonus ? Math.min(Math.floor((d.amount * c.bonus.pct) / 100), c.bonus.max) : 0;
    return `${head("Пополнение", "Выберите удобный способ оплаты")}
      <div class="options-3 deposit-options">${methods.map((m) => `<button class="option-card ${d.method === m.id ? "selected" : ""}" data-method="${m.id}"><strong>${esc(m.name)}</strong><small>${esc(m.sub)}</small></button>`).join("")}</div>
      <div class="form-block"><label class="section-label" for="depositAmount">Сумма пополнения</label>
        <div class="input-box"><input id="depositAmount" data-input="deposit" type="number" inputmode="numeric" min="${c.min_deposit}" max="${c.max_deposit}" value="${d.amount}"></div>
        <p class="form-help">От ${money(c.min_deposit)} до ${money(c.max_deposit)} за операцию</p>
        <div class="amount-presets">${[500, 1000, 5000, 10000].map((n) => `<button class="pill ${d.amount === n ? "selected" : ""}" data-amount="${n}">${money(n)}</button>`).join("")}</div></div>
      ${eligible ? `<button class="check-card" data-action="bonus-toggle" style="width:100%;text-align:left"><strong>${d.bonus ? "✓　" : ""}＋${c.bonus.pct}% к депозиту</strong><small>До ${money(c.bonus.max)} · вейджер ×${c.bonus.wager} от бонуса${c.bonus.first_only ? " · только на первый депозит" : ""}</small></button>`
        : `<div class="check-card"><strong>Бонус недоступен</strong><small>${c.bonus.first_only ? "Бонус действует на первый депозит" : "Сначала отыграйте текущий бонус"}</small></div>`}
      <div class="summary-row"><span>Пополнение</span><strong id="dpAmt">${money(d.amount)}</strong></div>
      <div class="summary-row"><span>Комиссия</span><strong>0 ₽</strong></div>
      <div class="summary-row"><span>Будет зачислено</span><strong id="dpTotal">${money(d.amount + bonusAmt)}</strong></div>
      <button class="primary-btn" style="margin-top:14px" data-action="deposit-go" id="dpBtn">Продолжить · ${money(d.amount)}</button>
      ${useBonus ? `<p class="minor-note">Бонус выводится после отыгрыша: ${money(bonusAmt * c.bonus.wager)} в ставках</p>` : ""}`;
  }
  function depositCreated() {
    const x = S.dep.created;
    if (x.method === "cryptobot") return `${head("Оплата", "Счёт создан")}
      <div class="feature-card"><strong>Оплатите счёт в CryptoBot</strong><p>Сумма: ${money(x.amount)}. После оплаты баланс пополнится автоматически.</p></div>
      <button class="primary-btn" style="margin-top:16px" data-action="dep-open">Открыть счёт ↗</button>
      <button class="secondary-btn" style="margin-top:10px" data-action="dep-check">Проверить оплату</button>
      <button class="text-link" style="margin-top:14px" data-action="dep-reset">← Другая сумма</button>`;
    return `${head("Заявка отправлена", "Оплата по реквизитам")}
      <div class="feature-card"><strong>Переведите ${money(x.amount)}</strong><p style="white-space:pre-wrap">${esc(x.details)}</p><p>В комментарии укажите: <b>${esc(x.comment)}</b></p></div>
      <p class="minor-note">Администратор получил заявку #${x.id} и зачислит средства после подтверждения перевода. Статус виден в истории.</p>
      <button class="primary-btn" style="margin-top:16px" data-route="wallet">В кошелёк</button>`;
  }
  async function depositGo() {
    const d = S.dep, w = S.wal; const btn = $("#dpBtn"); if (btn) btn.disabled = true;
    await act(async () => {
      const r = await api("/api/wallet", { action: "deposit", amount: d.amount, method: d.method, bonus: !!(w ? w.bonus_eligible && d.bonus : d.bonus) });
      d.created = { ...r, amount: d.amount };
      if (r.pay_url) { openLink(r.pay_url); clearInterval(d.poll); let n = 0; d.poll = setInterval(() => { if (S.route !== "deposit" || ++n > 60) return clearInterval(d.poll); depositCheck(true); }, 5000); }
      render();
    });
    if (btn) btn.disabled = false;
  }
  async function depositCheck(silent) {
    await act(async () => {
      const r = await api("/api/wallet", { action: "check" });
      if (r.credited > 0) { clearInterval(S.dep.poll); setBalance(r.balance); S.dep.created = null; toast(`Зачислено ${money(r.credited)}`); navigate("wallet", { replace: true }); }
      else if (!silent) toast("Оплата пока не найдена. Если вы уже оплатили — подождите минуту.");
    });
  }

  function withdraw() {
    const w = S.wd, c = cfg();
    const hint = w.type === "requisites" ? "Номер карты / телефон + банк" : "Адрес кошелька и сеть (например, USDT TRC20)";
    return `${head("Вывод", `Доступно к выводу ${money(S.withdrawable)}`)}
      <div class="tabs">${[["requisites", "Реквизиты"], ["crypto", "Криптокошелёк"]].map(([id, n]) => `<button class="pill ${w.type === id ? "selected" : ""}" data-wtype="${id}">${n}</button>`).join("")}</div>
      <div class="form-block"><label class="section-label" for="recipient">${w.type === "requisites" ? "Куда получить" : "Адрес кошелька"}</label>
        <input class="code-input" id="recipient" data-input="wd-details" maxlength="200" placeholder="${hint}" value="${esc(w.details)}">
        <p class="form-help">Проверьте реквизиты: ошибка в них может привести к потере средств</p></div>
      <div class="form-block"><label class="section-label" for="withdrawAmount">Сумма вывода</label>
        <div class="input-box"><input id="withdrawAmount" data-input="wd-amount" type="number" inputmode="numeric" value="${w.amount}"><div class="quick-inline"><button data-action="wd-max">MAX</button></div></div>
        <p class="form-help">Минимум ${money(c.min_withdraw)} · максимум ${money(S.withdrawable)}</p></div>
      ${S.bonusLocked > 0 ? `<div class="check-card"><strong>Есть бонус на отыгрыше</strong><small>${money(S.bonusLocked)} недоступно к выводу, пока не выполнен вейджер</small></div>` : ""}
      <div class="summary-row"><span>Комиссия</span><strong>0 ₽</strong></div>
      <div class="summary-row"><span>Обработка</span><strong>вручную администратором</strong></div>
      <button class="primary-btn" style="margin-top:15px" data-action="wd-go" id="wdBtn">Запросить вывод</button>
      <p class="minor-note">Сумма списывается сразу. Если заявку отклонят — деньги вернутся на баланс.</p>`;
  }
  async function withdrawGo() {
    const w = S.wd, btn = $("#wdBtn"); if (btn) btn.disabled = true;
    await act(async () => {
      const r = await api("/api/wallet", { action: "withdraw", amount: Number(w.amount), method: w.type, details: w.details });
      setBalance(r.balance); toast(`Заявка #${r.id} создана`); w.details = ""; await walletLoad(); navigate("wallet", { replace: true });
    });
    if (btn) btn.disabled = false;
  }

  function history() {
    const f = S.histFilter, h = S.hist;
    return `${head("История операций", "Пополнения, выигрыши и выводы")}
      <div class="pills">${["Все", "Ввод", "Вывод", "Игра"].map((x) => `<button class="pill ${f === x ? "selected" : ""}" data-hf="${x}">${x}</button>`).join("")}</div>
      <div id="historyList">${h.items.map(histRow).join("") || '<p class="minor-note" style="margin-top:20px">Здесь пока пусто</p>'}</div>
      ${h.more ? `<button class="secondary-btn" style="margin-top:20px" data-action="hist-more" ${h.loading ? "disabled" : ""}>Показать ещё</button>` : ""}`;
  }
  const HF = { "Ввод": "deposit", "Вывод": "withdraw", "Игра": "game" };
  async function historyLoad(more = false) {
    const h = S.hist; h.loading = true;
    await act(async () => {
      const r = await api("/api/wallet", { action: "history", filter: HF[S.histFilter], before: more && h.items.length ? h.items[h.items.length - 1].id : undefined });
      h.items = more ? [...h.items, ...r.items] : r.items; h.more = r.items.length === 30;
    });
    h.loading = false; render();
  }

  // ---------- Бонусы и друзья ----------
  function bonuses() {
    const b = S.bonus, c = cfg().bonus;
    const done = b && b.wager_total ? Math.min(100, Math.round(((b.wager_total - b.wager_left) / b.wager_total) * 100)) : 0;
    return `${head("Бонусы", "Больше возможностей для твоей игры")}
      <div class="hero hero-week"><span class="hero-eyebrow">${c.first_only ? "Бонус на первый депозит" : "Бонус на депозит"}</span><h2>＋${c.pct}%</h2><strong>До ${money(c.max)}</strong><p class="hero-caption">Вейджер ×${c.wager} от суммы бонуса</p></div>
      ${section("Ваш активный бонус")}
      ${b && b.wager_left > 0 ? `<div class="progress-card"><small>Бонус на отыгрыше</small><strong>${money(b.bonus_locked)}</strong>
        <div class="summary-row"><span>Отыграно</span><span>${money(b.wager_total - b.wager_left)} / ${money(b.wager_total)}</span></div><div class="progress"><span style="width:${done}%"></span></div></div>`
        : `<div class="feature-card"><p>Активных бонусов нет</p></div>`}
      <label class="section-label" style="margin-top:20px" for="promo">Промокод</label>
      <div class="input-box"><input id="promo" data-input="promo" maxlength="32" placeholder="Введите промокод" autocapitalize="characters"><div class="quick-inline"><button data-action="promo">Активировать</button></div></div>
      <button class="primary-btn" style="margin-top:22px" data-route="deposit">Пополнить с бонусом</button>
      <button class="wide-card" style="width:100%;margin-top:14px" data-route="friends"><span>Друзья в MagnusGrade<small class="sub">Приглашай друзей и получай бонус</small></span><span class="arrow">→</span></button>
      <p class="minor-note">Бонусные средства нельзя вывести, пока не выполнен вейджер. Промокоды: вейджер ×${b ? b.rules.promo_wager : "—"}.</p>`;
  }
  async function bonusLoad() { await act(async () => { S.bonus = await api("/api/account", { action: "bonus" }); render(); }); }
  async function promoGo() {
    const code = ($("#promo") || {}).value || "";
    await act(async () => {
      const r = await api("/api/account", { action: "promo", code });
      setBalance(r.balance); toast(`Промокод активирован: +${money(r.amount)} (вейджер ×${r.wager})`); await bonusLoad();
    });
  }
  function friends() {
    const r = S.ref, c = cfg().referral;
    return `${head("Друзья в MagnusGrade", "Играть интереснее вместе")}
      <div class="hero hero-friends"><span class="hero-eyebrow">Приглашай друзей</span><h2>${c.pct}%</h2><strong>От первого депозита друга</strong><p class="hero-caption">Бонус до ${money(c.max)} · вейджер ×${c.wager}</p></div>
      <div class="game-grid" style="margin-top:17px"><div class="feature-card"><strong style="font-size:25px">${r ? r.friends : "…"}</strong><p>Друзей</p></div><div class="feature-card"><strong style="font-size:25px">${r ? money(r.earned) : "…"}</strong><p>Начислено</p></div></div>
      <div class="form-block"><label class="section-label">Ваша ссылка</label><div class="wide-card" style="cursor:default"><span class="title mono" style="font-size:12px">${r && r.link ? esc(r.link) : "Ссылка недоступна"}</span><button class="text-link" data-action="copy-link">Копировать</button></div></div>
      <button class="primary-btn" style="margin-top:20px" data-action="invite" ${r && r.link ? "" : "disabled"}>Пригласить друга</button>
      <p class="minor-note">Друг переходит по ссылке, регистрируется и делает первое пополнение — вам начисляется бонус.</p>`;
  }
  async function friendsLoad() { await act(async () => { S.ref = await api("/api/account", { action: "referrals" }); render(); }); }

  // ---------- Профиль, безопасность, честность, поддержка ----------
  function profile() {
    const m = S.me;
    const rows = [["Кошелёк", `${money(S.balance)} · баланс аккаунта`, "wallet"], ["История и честность", "Раунды, сиды и проверка результатов", "fair"], ["Лимиты и безопасность", "Личные ограничения и защита", "security"], ["Поддержка", "Поможем разобраться с любым вопросом", "support"]];
    return `${head("Профиль", "Твой аккаунт в одном месте")}
      <div class="profile-card"><strong>@${esc(m.name)}</strong><small>ID ${m.user_id}</small></div>
      ${rows.map(([t, sub, r]) => `<button class="wide-card" style="width:100%" data-route="${r}"><span>${t}<small class="sub">${sub}</small></span><span class="arrow">→</span></button>`).join("")}
      <p class="center-note" style="margin-top:27px">MagnusGrade　/　18+</p>`;
  }
  function security() {
    const w = S.wal, m = S.me, lim = w && w.deposit_limit != null ? w.deposit_limit : null;
    const until = m.excluded_until && new Date(m.excluded_until) > new Date() ? new Date(m.excluded_until) : null;
    return `${head("Безопасность", "Личные лимиты и контроль игры")}
      ${until ? `<div class="check-card"><strong>Перерыв активен</strong><small>Игра и пополнение недоступны до ${until.toLocaleString("ru-RU")}. Вывод средств доступен.</small></div>` : ""}
      ${section("Лимит пополнений в месяц")}
      <div class="progress-card"><small>${lim != null ? "Использовано в этом месяце" : "Лимит не задан"}</small>${lim != null ? `<strong>${money(w.month_deposited)} / ${money(lim)}</strong><div class="progress"><span style="width:${Math.min(100, (w.month_deposited / lim) * 100)}%"></span></div>` : `<strong>${money(w ? w.month_deposited : 0)}</strong>`}</div>
      <div class="input-box" style="margin-top:12px"><input id="limitInput" type="number" inputmode="numeric" placeholder="Новый лимит, ₽" value=""><div class="quick-inline"><button data-action="limit-save">Сохранить</button></div></div>
      <p class="form-help">Лимит можно только уменьшить. Для увеличения напишите в поддержку.</p>
      ${section("Перерыв в игре")}
      <div class="pills">${[[24, "24 часа"], [168, "7 дней"], [720, "30 дней"], [4320, "6 месяцев"]].map(([h, n]) => `<button class="pill" data-break="${h}">${n}</button>`).join("")}</div>
      <p class="form-help">Во время перерыва игры и пополнение заблокированы. Досрочно снять перерыв нельзя.</p>
      <p class="center-note" style="margin-top:30px">Игра — развлечение, а не способ заработка.<br>Не играйте на деньги, которые не можете потерять.</p>`;
  }
  function fair() {
    const f = S.fair;
    return `${head("Проверяемая честность", "Результаты нельзя подменить после ставки")}
      <div class="feature-card" style="text-align:left"><p>Перед игрой сервер фиксирует секретный сид и показывает его хеш. Результаты считаются как <b>HMAC-SHA256(server_seed, client_seed:nonce:блок)</b>. После смены сида секрет раскрывается — вы можете пересчитать любые свои раунды.</p></div>
      ${f ? `<div class="form-block"><label class="section-label">Хеш серверного сида (SHA-256)</label><p class="mono">${esc(f.seed_hash)}</p>
        <label class="section-label" style="margin-top:12px">Ваш client seed</label>
        <div class="input-box"><input id="clientSeed" maxlength="32" value="${esc(f.client_seed)}"><div class="quick-inline"><button data-action="seed-save">Сохранить</button></div></div>
        <p class="form-help">Следующий раунд: nonce ${f.nonce + 1}</p>
        <button class="secondary-btn" style="margin-top:10px" data-action="seed-rotate">Сменить сид и раскрыть текущий</button></div>
        ${f.revealed ? `<div class="check-card"><strong>Раскрытый сид</strong><small class="mono">${esc(f.revealed.server_seed)}</small></div>` : ""}
        ${section("Последние раунды")}
        ${f.rounds.map((r) => `<div class="list-card" style="display:block"><strong>#${r.id} · ${esc(r.game)} · ${r.status === "won" ? "выигрыш" : "проигрыш"}</strong><small class="mono" style="display:block">client: ${esc(r.client_seed)} · nonce ${r.nonce}<br>хеш сида: ${esc(r.seed_hash)}${r.server_seed ? `<br>server seed: ${esc(r.server_seed)}` : "<br>server seed будет раскрыт после смены сида"}</small></div>`).join("") || '<p class="minor-note">Раундов пока нет</p>'}`
        : '<p class="minor-note">Загрузка…</p>'}`;
  }
  async function fairLoad() { await act(async () => { const keep = S.fair && S.fair.revealed; S.fair = await api("/api/account", { action: "fair" }); if (keep) S.fair.revealed = keep; render(); }); }
  async function securityLoad() { await act(async () => { S.wal = await api("/api/wallet", { action: "summary" }); render(); }); }
  function support() {
    const m = S.me, link = m.support ? `https://t.me/${m.support.replace(/^@/, "")}` : m.admin_id ? `tg://user?id=${m.admin_id}` : null;
    return `${head("Поддержка", "Я рядом, если нужна помощь")}
      <div class="hero" style="min-height:124px"><h2 style="margin:0;font-size:24px">Разберёмся вместе</h2><p class="hero-caption" style="font-size:12px">Поддержка в Telegram</p></div>
      <button class="primary-btn" style="margin-top:20px" data-action="contact" ${link ? "" : "disabled"}>Написать в поддержку　↗</button>
      ${section("Частые вопросы")}
      <details class="faq" open><summary><strong>Сколько идёт вывод?</strong></summary><p>Заявки обрабатывает администратор вручную. Статус заявки виден в истории операций. Если заявку отклонят — сумма вернётся на баланс.</p></details>
      <details class="faq"><summary><strong>Не пришло пополнение</strong></summary><p>Нажмите «Проверить оплату» на экране пополнения. Если не помогло — напишите в поддержку, указав ID аккаунта и сумму.</p></details>
      <details class="faq"><summary><strong>Как проверить честность игры?</strong></summary><p>Раздел «Проверяемая честность»: хеш сида виден до игры, сам сид раскрывается после его смены.</p></details>
      <details class="faq"><summary><strong>Почему бонус нельзя вывести?</strong></summary><p>Бонус нужно отыграть ставками (вейджер). Прогресс — в разделе «Бонусы».</p></details>
      <p class="minor-note">При обращении укажите ваш ID: ${m.user_id}</p>`;
  }

  // ---------- вход / блокировки ----------
  function welcome() {
    return `<section class="welcome">
      <div class="welcome-top"><div class="brand"><img class="brand-mark" src="./marnusgrade-mark.png" alt=""><span class="brand-name">MagnusGrade</span></div><span class="age-chip">18+</span></div>
      <h1>Всё решает<br>твой ход.</h1><p class="lead">Чистая игра. Ничего лишнего.</p>
      ${dial(45, "MagnusGrade")}
      <div class="game-types">UPGRADE　/　CRASH　/　MINES　/　ROULETTE　/　SLOTS</div>
      <button class="primary-btn" data-action="age-confirm">Мне есть 18 — продолжить</button>
      <p class="minor-note">Нажимая кнопку, вы подтверждаете совершеннолетие<br>и принимаете правила и политику конфиденциальности.</p>
      <p class="minor-note">Играйте ответственно. Установите личные лимиты.</p>
      <div class="welcome-footer">MAGNUSGRADE　/　TELEGRAM MINI APP</div></section>`;
  }
  const gate = (title, text) => `<section class="gate"><h1>${title}</h1><p>${text}</p></section>`;

  // ---------- роутинг ----------
  const NAV = [["home", "Главная"], ["games", "Игры"], ["bonuses", "Бонусы"], ["wallet", "Кошелёк"], ["profile", "Профиль"]];
  const ICONS = {
    home: '<svg viewBox="0 0 24 24"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg>',
    games: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="6" height="6"/><rect x="15" y="3" width="6" height="6"/><rect x="3" y="15" width="6" height="6"/><rect x="15" y="15" width="6" height="6"/></svg>',
    bonuses: '<svg viewBox="0 0 24 24"><path d="M20 12v9H4v-9M2 7h20v5H2zM12 7v14"/><path d="M12 7H7.5a2.5 2.5 0 1 1 2.5-2.5C10 6 12 7 12 7Zm0 0h4.5A2.5 2.5 0 1 0 14 4.5C14 6 12 7 12 7Z"/></svg>',
    wallet: '<svg viewBox="0 0 24 24"><path d="M4 6.5h15a2 2 0 0 1 2 2V20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14v4"/><path d="M16 12h5v5h-5a2.5 2.5 0 0 1 0-5Z"/></svg>',
    profile: '<svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></svg>',
  };
  const PAGES = { home, games: gamesPage, upgrade, crash, mines, roulette, slots, wallet, deposit, withdraw, history, bonuses, friends, profile, security, fair, support };
  const TAB_OF = { upgrade: "games", crash: "games", mines: "games", roulette: "games", slots: "games", deposit: "wallet", withdraw: "wallet", history: "wallet", friends: "bonuses", security: "profile", support: "profile", fair: "profile" };

  function render() {
    const welcomeMode = S.route === "welcome";
    document.body.classList.toggle("welcome-mode", welcomeMode);
    const blocked = S.gate || !S.ready;
    $("#brandRow").style.display = welcomeMode || blocked ? "none" : "flex";
    $("#bottomNav").style.display = welcomeMode || blocked ? "none" : "grid";
    let html;
    if (welcomeMode) html = welcome();
    else if (S.gate) html = gate("Откройте через Telegram", "Это приложение работает только внутри Telegram. Откройте бота и нажмите «Играть».");
    else if (!S.ready) html = gate("Загрузка…", "Подключаем аккаунт");
    else if (S.me.banned) html = gate("Доступ закрыт", "Ваш аккаунт заблокирован. Обратитесь в поддержку.");
    else html = (PAGES[S.route] || home)();
    const showBack = !welcomeMode && !blocked && isSub(S.route);
    if (showBack) html = `<button class="back-btn" data-action="back" aria-label="Назад"><span aria-hidden="true">‹</span> Назад</button>` + html;
    try { if (tg && tg.BackButton) { if (showBack) tg.BackButton.show(); else tg.BackButton.hide(); } } catch (_) {}
    const keep = document.activeElement && document.activeElement.id;
    const val = keep && document.activeElement.value, pos = keep && document.activeElement.selectionStart;
    $("#screen").innerHTML = html;
    if (keep && ["betInput", "crAuto", "depositAmount", "recipient", "withdrawAmount", "promo", "limitInput", "clientSeed"].includes(keep) && $("#" + keep) && !$("#" + keep).disabled) {
      const el = $("#" + keep); el.focus(); try { el.setSelectionRange(pos, pos); } catch (_) {}
    }
    if (S.route === "games") applyGameFilter();
    $("#bottomNav").innerHTML = NAV.map(([id, label]) => `<button class="nav-item ${S.tab === id ? "active" : ""}" data-route="${id}"><span class="nav-icon">${ICONS[id]}</span><small>${label}</small></button>`).join("");
    crashDraw();
  }
  const PARENT = { upgrade: "games", crash: "games", mines: "games", roulette: "games", slots: "games", deposit: "wallet", withdraw: "wallet", history: "wallet", friends: "bonuses", security: "profile", support: "profile", fair: "profile" };
  const isSub = (r) => !!PARENT[r];
  /** opts.root — переход из нижнего меню (сбрасывает историю), opts.back — возврат, opts.replace — без записи в историю */
  function navigate(route, opts = {}) {
    if (!opts.back && !opts.replace && route !== S.route) {
      if (opts.root) S.stack = []; else { S.stack.push(S.route); if (S.stack.length > 20) S.stack.shift(); }
    }
    if (S.route === "crash" && route !== "crash") crashStopLoops();
    if (route === "deposit") S.dep.created = null;
    S.route = route; S.tab = TAB_OF[route] || (NAV.some(([k]) => k === route) ? route : S.tab);
    if (S.ready && GAME_ROUTES.includes(route)) clampBet();
    render(); window.scrollTo({ top: 0, behavior: "smooth" });
    if (!S.ready) return;
    const load = { crash: crashLoad, mines: mnLoad, wallet: walletLoad, deposit: async () => { await act(async () => { S.wal = await api("/api/wallet", { action: "summary" }); applySummary(S.wal); render(); }); },
      withdraw: async () => { await act(async () => { S.wal = await api("/api/wallet", { action: "summary" }); applySummary(S.wal); render(); }); },
      history: () => historyLoad(false), bonuses: bonusLoad, friends: friendsLoad, security: securityLoad, fair: fairLoad }[route];
    if (load) load();
  }

  function goBack() {
    if (S.route === "welcome" || !isSub(S.route)) return;
    let to = S.stack.pop();
    while (to === S.route) to = S.stack.pop(); // не возвращаемся на тот же экран
    navigate(to || PARENT[S.route] || "home", { back: true });
  }

  // ---------- события ----------
  document.addEventListener("click", (e) => {
    const t = e.target.closest("button, [data-route]");
    if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.route) return navigate(d.route, { root: !!t.closest("#bottomNav") });
    if (d.filter) { S.filter = d.filter; $$(".pills .pill").forEach((b) => b.classList.toggle("selected", b === t)); return applyGameFilter(); }
    if (d.mult) { S.up.mult = Number(d.mult); S.up.result = null; S.up.angle = null; return render(); }
    if (d.mines) { S.mn.count = Number(d.mines); return render(); }
    if (d.pick) { S.rl.pick = d.pick; return render(); }
    if (d.cell !== undefined) return mnReveal(Number(d.cell));
    if (d.method) { S.dep.method = d.method; return render(); }
    if (d.amount) { S.dep.amount = Number(d.amount); return render(); }
    if (d.wtype) { S.wd.type = d.wtype; return render(); }
    if (d.hf) { S.histFilter = d.hf; return historyLoad(false); }
    if (d.break) {
      const ok = window.confirm("Вы уверены? Досрочно снять перерыв нельзя: игры и пополнение будут недоступны.");
      if (!ok) return;
      return act(async () => { const r = await api("/api/account", { action: "take_break", hours: Number(d.break) }); S.me.excluded_until = r.excluded_until; toast("Перерыв включён"); render(); });
    }
    switch (d.action) {
      case "back": goBack(); break;
      case "age-confirm": localStorage.setItem("marnusgrade-age-ok", "1"); S.route = "home"; render(); break;
      case "upgrade": playUpgrade(); break;
      case "cr-start": crashStart(); break;
      case "cr-cash": crashCash(); break;
      case "mn-start": mnStart(); break;
      case "mn-cash": mnCash(); break;
      case "roulette": playRoulette(); break;
      case "slots": playSlots(); break;
      case "bet-half": S.bet = Math.max(cfg().min_bet, Math.floor(S.bet / 2)); render(); break;
      case "bet-double": S.bet = Math.min(cfg().max_bet, S.bet * 2); render(); break;
      case "bet-max": S.bet = Math.max(cfg().min_bet, Math.min(cfg().max_bet, S.balance)); render(); break;
      case "bonus-toggle": S.dep.bonus = !S.dep.bonus; render(); break;
      case "deposit-go": {
        const c = cfg(); if (!Number.isInteger(S.dep.amount) || S.dep.amount < c.min_deposit || S.dep.amount > c.max_deposit) return toast(`Сумма от ${money(c.min_deposit)} до ${money(c.max_deposit)}`);
        depositGo(); break;
      }
      case "dep-open": if (S.dep.created && S.dep.created.pay_url) openLink(S.dep.created.pay_url); break;
      case "dep-check": depositCheck(false); break;
      case "dep-reset": clearInterval(S.dep.poll); S.dep.created = null; render(); break;
      case "wd-max": S.wd.amount = S.withdrawable; render(); break;
      case "wd-go": withdrawGo(); break;
      case "hist-more": historyLoad(true); break;
      case "promo": promoGo(); break;
      case "copy-link":
        if (S.ref && S.ref.link) { (navigator.clipboard ? navigator.clipboard.writeText(S.ref.link) : Promise.reject()).then(() => toast("Ссылка скопирована")).catch(() => toast(S.ref.link)); }
        break;
      case "invite": openLink(`https://t.me/share/url?url=${encodeURIComponent(S.ref.link)}&text=${encodeURIComponent("Го играть в MagnusGrade!")}`); break;
      case "contact": { const m = S.me; openLink(m.support ? `https://t.me/${m.support.replace(/^@/, "")}` : `tg://user?id=${m.admin_id}`); break; }
      case "limit-save": {
        const v = $("#limitInput").value; if (!v) return toast("Введите сумму лимита");
        act(async () => { await api("/api/account", { action: "set_limit", limit: Number(v) }); toast("Лимит сохранён"); await securityLoad(); });
        break;
      }
      case "seed-save": act(async () => { await api("/api/account", { action: "client_seed", client_seed: $("#clientSeed").value }); toast("Client seed сохранён"); await fairLoad(); }); break;
      case "seed-rotate":
        if (!window.confirm("Сменить серверный сид? Текущий будет раскрыт.")) break;
        act(async () => { const r = await api("/api/account", { action: "rotate_seed" }); await fairLoad(); S.fair.revealed = r.revealed; toast("Сид сменён, прежний раскрыт"); render(); });
        break;
      default: break;
    }
  });
  document.addEventListener("input", (e) => {
    const t = e.target, k = t.dataset && t.dataset.input;
    if (t.id === "gameSearch") { S.search = t.value; applyGameFilter(); return; }
    if (!k) return;
    if (k === "bet") {
      S.bet = Math.floor(Number(t.value) || 0);
      const up = $("#upWin"); if (up) up.textContent = money(S.bet * S.up.mult);
      const rl = $("#rlWin"); if (rl) rl.textContent = money(S.bet * (cfg().roulette.find((p) => p.id === S.rl.pick) || { mult: 2 }).mult);
    } else if (k === "auto") S.cr.auto = t.value;
    else if (k === "deposit") {
      S.dep.amount = Math.max(0, Math.floor(Number(t.value) || 0));
      const w = S.wal, c = cfg(), elig = w ? w.bonus_eligible : true;
      const b = elig && S.dep.bonus ? Math.min(Math.floor((S.dep.amount * c.bonus.pct) / 100), c.bonus.max) : 0;
      $("#dpAmt").textContent = money(S.dep.amount); $("#dpTotal").textContent = money(S.dep.amount + b); $("#dpBtn").textContent = `Продолжить · ${money(S.dep.amount)}`;
      $$(".amount-presets .pill").forEach((p) => p.classList.toggle("selected", Number(p.dataset.amount) === S.dep.amount));
    } else if (k === "wd-details") S.wd.details = t.value;
    else if (k === "wd-amount") S.wd.amount = Math.floor(Number(t.value) || 0);
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && S.ready && S.route === "crash") crashLoad(); });

  // ---------- запуск ----------
  async function init() {
    render();
    if (!tg || !tg.initData) { S.gate = true; return render(); }
    try { tg.ready(); tg.expand(); } catch (_) {}
    try { tg.BackButton.onClick(goBack); } catch (_) {}
    try {
      const me = await api("/api/me");
      S.me = me; S.cfg = me.config; S.ready = true;
      setBalance(me.balance); S.withdrawable = me.withdrawable; S.bonusLocked = me.bonus_locked;
      S.bet = Math.max(me.config.min_bet, 100);
      if (S.route === "welcome" && localStorage.getItem("marnusgrade-age-ok") === "1") S.route = "home";
      render();
      // продолжение незавершённых раундов
      const [c, m] = await Promise.allSettled([api("/api/game", { game: "crash", action: "state" }), api("/api/game", { game: "mines", action: "state" })]);
      if (c.status === "fulfilled" && c.value.round && c.value.round.status === "active") { toast("У вас есть незавершённый раунд Crash"); }
      if (m.status === "fulfilled" && m.value.round && m.value.round.status === "active") { toast("У вас есть незавершённый раунд Mines"); }
    } catch (e) {
      if (e.status === 401) S.gate = true; else toast(e.message);
      render();
    }
  }
  init();
})();

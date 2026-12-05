// FUTCHY's dashboard drill-downs (Chen, 2026-11-23): /admin/installs (the installs tile), /admin/today (the "played
// today" tile) and /admin/live (the "playing now" tile: who is connected right now, refreshed every 30 seconds). The same sign-in as /admin (admin-auth.js); the numbers come from public.admin_installs(p_days) and
// public.admin_played_day(p_day) / public.admin_live_now(), which answer only the owners (analytics.is_admin, else 'forbidden'). Every raw id is
// shown in the game's own Hebrew (admin-labels.js). Everything from the server is written as text, never as HTML.
// On the local preview only (localhost/admin/installs?demo): the fixtures in tools/fixtures - the real functions' output
// on a synthetic database - served by tools/serve.mjs at /__mock/.
const { BACKEND, ANON, KEY, stored, token } = window.FutchyAuth;
const L = window.FutchyLabels;
const PAGE = document.body.dataset.page;
const DEMO = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has("demo");

const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat("he-IL");
const kNum = (n) => { const a = Math.abs(n); if (a < 10000) return nf.format(Math.round(n)); const [d, s] = a >= 1e6 ? [1e6, "M"] : [1e3, "k"]; const v = Math.round(n / d * 10) / 10; return `${v.toLocaleString("en-US", { maximumFractionDigits: 1 })}${s}`; };
const num = (v) => (v === null || v === undefined || Number.isNaN(+v)) ? "–" : kNum(+v);
const pct = (v) => (v === null || v === undefined || !Number.isFinite(+v)) ? "–" : `${(+v).toLocaleString("he-IL", { maximumFractionDigits: 1 })}%`;
const share = (a, b) => b > 0 ? 100 * a / b : null;
const dayOf = (s) => new Date(s + "T12:00:00");
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (s, k) => { const d = dayOf(s); d.setDate(d.getDate() + k); return iso(d); };
const shortDate = (s) => dayOf(s).toLocaleDateString("he-IL", { day: "numeric", month: "numeric" });
const longDate = (s) => dayOf(s).toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "long" });

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = String(text);
  return e;
}
function duration(sec) {
  if (sec === null || sec === undefined) return "–";
  sec = Math.round(+sec);
  if (sec < 60) return `${sec} שנ׳`;
  const m = Math.floor(sec / 60), s = sec % 60;
  if (m < 60) return `${m}:${String(s).padStart(2, "0")} דק׳`;
  const h = Math.floor(m / 60);
  return `${h}:${String(m % 60).padStart(2, "0")} שע׳`;
}
const hours = (sec) => sec ? kNum(sec / 3600) : "–";
// A length for a big tile: "13:18" (the unit goes in the line under it, so the display font shows digits only).
function clock(sec) {
  if (sec === null || sec === undefined) return ["–", ""];
  sec = Math.round(+sec);
  if (sec < 60) return [String(sec), "שניות"];
  const m = Math.floor(sec / 60);
  if (m < 60) return [`${m}:${String(sec % 60).padStart(2, "0")}`, "דקות"];
  return [`${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`, "שעות"];
}
// A number with its sign, kept left-to-right inside Hebrew text ("+13.3%").
const signed = (v) => `\u2066${v >= 0 ? "+" : "−"}${pct(Math.abs(v))}\u2069`;
// A version as Chen reads it: "1.0.3" - never its build (Chen 2026-12-04); the build stays in the store filter (L.store).
const version = (v) => !v || v === "?" ? "לא ידוע" : v;
const countryName = (c) => `${L.flag(c)} ${L.country(c)}`.trim();

// ---- sign-in, loading ---------------------------------------------------------------------------------------------

function gate(note) {
  $("board").hidden = true; $("tools").hidden = true; $("gate").hidden = false;
  $("gate-note").textContent = note || "";
  $("status").textContent = "";
}
$("signin").addEventListener("click", () => window.FutchyAuth.signIn(location.pathname + location.hash).catch(e => gate(e.message)));

let loading = false, retried = false;
async function rpc(fn, args) {
  if (DEMO) return demo(fn, args);
  const t = await token();
  if (!t) { gate(""); return null; }
  const r = await fetch(`${BACKEND}/rest/v1/rpc/${fn}`, {
    method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
    body: JSON.stringify(args) });
  const j = await r.json().catch(() => null);
  if (r.status === 401 || r.status === 403 || (j && /forbidden/.test(j.message || ""))) {
    const who = stored()?.email || "";
    localStorage.removeItem(KEY);
    gate(`לחשבון ${who} אין גישה ללוח הזה.`);
    return null;
  }
  if (!r.ok || !j) throw new Error(j?.message || `שגיאה ${r.status}`);
  return j;
}
async function load(fn, args, draw, quiet = false) {
  if (loading) return;
  loading = true;
  if (!quiet) $("status").textContent = "טוען…";
  try {
    const d = await rpc(fn, args);
    if (!d) return;
    $("gate").hidden = true; $("board").hidden = false; $("tools").hidden = false;
    draw(d);
    $("status").textContent = "";
    const at = new Date(d.generated_at).toLocaleTimeString("he-IL", PAGE === "live" ? { hour: "2-digit", minute: "2-digit", second: "2-digit" } : { hour: "2-digit", minute: "2-digit" });
    $("stamp").textContent = DEMO ? "נתוני דוגמה" : PAGE === "live" ? `עודכן ${at} · מתרענן כל 30 שניות` : `עודכן ${at}`;
    retried = false;
  } catch (e) {
    if (!retried && /timeout/i.test(e.message || "")) {   // a cold server cache: the second try loads
      retried = true; loading = false;
      $("status").textContent = "טוען…";
      setTimeout(() => load(fn, args, draw), 3000);
      return;
    }
    retried = false;
    $("status").textContent = `לא הצלחנו לטעון: ${e.message}`;
  } finally { loading = false; }
}

// The local preview's fixtures (the real functions' output on a synthetic database).
let demoToday = null;
async function demo(fn, args) {
  const get = async (name) => (await fetch(`/__mock/${name}.json`)).json();
  if (fn === "admin_installs") return get(`admin_installs_${args.p_days >= 90 ? 90 : 30}`);
  if (fn === "admin_live_now") return { ...(await get("admin_live_now")), generated_at: new Date().toISOString() };
  if (fn === "admin_online_today") {   // no fixture (?demo=noonline) = the function not on the server yet: the line hides
    const r = await fetch(`/__mock/${new URLSearchParams(location.search).get("demo") === "noonline" ? "none" : fn}.json`);
    if (!r.ok) throw Object.assign(new Error("missing"), { missing: true });
    return { ...(await r.json()), generated_at: new Date().toISOString() };
  }
  if (!demoToday) demoToday = (await get("admin_played_day_0")).today;
  const want = args.p_day || demoToday;
  const back = Math.round((dayOf(demoToday) - dayOf(want)) / 864e5);
  if (fn === "admin_online_day") {   // today and yesterday have matches; older days are before mp_matches (covered false)
    const r = await fetch(`/__mock/${new URLSearchParams(location.search).get("demo") === "noonline" ? "none" : `${fn}_${Math.min(2, Math.max(0, back))}`}.json`);
    if (!r.ok) throw Object.assign(new Error("missing"), { missing: true });
    return { ...(await r.json()), day: want, is_today: back === 0 };
  }
  const d = await get(`admin_played_day_${Math.min(6, Math.max(0, back))}`);
  return back > 6 ? { ...d, day: want, is_today: false } : d;
}

// ---- drawing: tiles, tables, a stacked bar chart -----------------------------------------------------------------

function tile(label, value, sub, opts = {}) {
  const t = el("div", "tile" + (opts.accent ? " tile--accent" : "") + (opts.live ? " tile--live" : ""));
  const head = el("div", "tile__label");
  if (opts.live) head.append(el("span", "pulse"));
  head.append(document.createTextNode(label));
  t.append(head, el("div", "tile__value", value));
  if (sub) t.append(el("div", "tile__sub", sub));
  if (opts.meter !== undefined && opts.meter !== null) {
    const m = el("div", "tile__meter"); const f = el("span"); f.style.width = `${Math.max(0, Math.min(100, opts.meter))}%`; m.append(f); t.append(m);
  }
  if (opts.hint) t.title = opts.hint;
  return t;
}

// A header cell: the label, or with c.short both forms - the short one shown at phone width instead (admin.css .th-short).
function headCell(cls, c) {
  const th = el("th", cls, c.short ? null : c.label);
  if (c.short) { th.append(el("span", "th-long", c.label), el("span", "th-short", c.short)); th.title = c.label; }
  return th;
}

// A table: columns {label, get, fmt, num, bar, raw}; opts {wide, empty, onRow, max (rows shown before "more")}.
function table(title, sub, cols, rows, opts = {}) {
  const card = el("article", "card" + (opts.wide ? " wide" : ""));
  card.append(el("h2", null, title));
  if (sub) card.append(el("p", "sub", sub));
  if (!rows?.length) { card.append(el("p", "empty", opts.empty || "אין נתונים ליום הזה.")); return card; }
  const t = el("table");
  const head = el("tr");
  const cls = (c) => [c.num ? "n" : "", c.wideOnly ? "ph-hide" : ""].filter(Boolean).join(" ") || null;
  for (const c of cols) head.append(headCell(cls(c), c));
  const thead = el("thead"); thead.append(head); t.append(thead);
  const body = el("tbody");
  const maxes = cols.map(c => c.bar ? Math.max(1, ...rows.map(r => +c.get(r) || 0)) : 0);
  for (const r of rows) {
    const tr = el("tr");
    if (opts.onRow) { tr.classList.add("clickable"); tr.tabIndex = 0; tr.addEventListener("click", () => opts.onRow(r));
                      tr.addEventListener("keydown", (e) => { if (e.key === "Enter") opts.onRow(r); }); }
    cols.forEach((c, i) => {
      const v = c.get(r);
      const td = el("td", cls(c));
      if (c.bar) {
        if (+v > 0) { const meter = el("span", "meter"); meter.style.setProperty("--w", `${Math.round(100 * (+v || 0) / maxes[i])}%`); td.append(meter); }
        td.append(el("span", "meter__v", (c.fmt || num)(v)));
        td.classList.add("has-meter");
      } else td.textContent = (c.fmt || (c.num ? num : ((x) => x ?? "–")))(v);
      const raw = c.raw ? c.raw(r) : null;
      if (raw && String(raw) !== td.textContent) { td.append(el("span", "raw", raw)); td.title = String(raw); }
      tr.append(td);
    });
    body.append(tr);
  }
  t.append(body);
  const wrap = el("div", "scroll"); wrap.append(t);
  card.append(wrap);
  return card;
}

const SVGNS = "http://www.w3.org/2000/svg";
function svg(tag, attrs) { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }

function legend(box, series) {
  box.replaceChildren(...series.map(s => { const i = el("span", "legend__i"); i.append(el("span", `sw ${s.cls}`), document.createTextNode(s.label)); return i; }));
}

// Stacked bars: rows [{...}], series [{key, label, cls}], opts {label(row), every, tip(row) -> [lines], ghost(row), mark(row)}.
function stacked(box, rows, series, opts) {
  box.replaceChildren();
  const total = (r) => series.reduce((s, x) => s + (+r[x.key] || 0), 0);
  if (!rows.length || !rows.some(r => total(r) > 0)) { box.append(el("p", "empty", "אין נתונים.")); }
  // drawn at the box's own width (CSS pixels): crisp text and bars on a phone and on a desktop alike
  const W = Math.max(300, Math.round(box.clientWidth || 760)), H = W < 520 ? Math.round((opts.height || 240) * 0.9) : (opts.height || 240);
  const top = 14, bottom = 26, left = 4, right = 36;
  const every = Math.max(opts.every || 1, Math.ceil(rows.length / Math.max(4, Math.floor((W - left - right) / 46))));
  const max = Math.max(1, ...rows.map(total)) * 1.1;
  const step = (W - left - right) / rows.length, bw = Math.max(2, step * 0.72);
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": opts.aria || "" });
  const y = (v) => top + (H - top - bottom) * (1 - v / max);
  for (const f of [0, 0.25, 0.5, 0.75, 1]) {
    s.append(svg("line", { x1: left, x2: W - right, y1: y(max * f), y2: y(max * f), class: "gridline" }));
    if (f % 0.5 === 0) { const lab = svg("text", { x: W - right + 6, y: y(max * f) + 4, class: "axis", "text-anchor": "start" }); lab.textContent = num(max * f); s.append(lab); }
  }
  const tip = el("div", "tip"); tip.hidden = true;
  let on = null;
  rows.forEach((r, i) => {
    const x = left + i * step + (step - bw) / 2;
    const g = svg("g", { class: "stack" + (opts.ghost?.(r) ? " stack--ghost" : "") + (opts.mark?.(r) ? " stack--mark" : "") });
    let acc = 0;
    for (const ser of series) {
      const v = +r[ser.key] || 0;
      if (v <= 0) continue;
      const h = Math.max(1.5, (H - top - bottom) * v / max);
      g.append(svg("rect", { x, y: y(acc) - h, width: bw, height: h, class: `seg ${ser.cls}` }));
      acc += v;
    }
    const caps = g.querySelectorAll("rect");
    if (caps.length) caps[caps.length - 1].setAttribute("rx", Math.min(3, bw / 3));
    const hit = svg("rect", { x: left + i * step, y: top, width: step, height: H - top - bottom, class: "hit" });
    const show = () => {
      tip.replaceChildren(...opts.tip(r).map((line, k) => el(k ? "span" : "strong", null, line)));
      tip.hidden = false;
      const bx = box.getBoundingClientRect(), hx = hit.getBoundingClientRect();
      const tw = Math.min(200, bx.width - 8);
      tip.style.width = `${tw}px`;
      tip.style.left = `${Math.min(bx.width - tw, Math.max(0, hx.left - bx.left + hx.width / 2 - tw / 2))}px`;
      if (on) on.classList.remove("stack--on");
      g.classList.add("stack--on"); on = g;
    };
    const hide = () => { tip.hidden = true; g.classList.remove("stack--on"); };
    hit.addEventListener("pointerenter", show); hit.addEventListener("pointerleave", hide); hit.addEventListener("pointerdown", show);
    s.append(g, hit);
    if ((rows.length - 1 - i) % every === 0) {
      const t = svg("text", { x: x + bw / 2, y: H - 8, class: "axis", "text-anchor": "middle" });
      t.textContent = opts.label(r);
      s.append(t);
    }
  });
  box.append(s, tip);
}

// ================================================================================================================
// /admin/installs
// ================================================================================================================

let days = 30, filter = "", inst = null;
const PLAT = [{ key: "ios", label: "אייפון", cls: "s-ios" }, { key: "android", label: "אנדרואיד", cls: "s-android" }];
const platKey = (p) => p === "iOS" ? "ios" : p === "Android" ? "android" : "other";

// Only the stores' phones (Chen, 2026-12-03: only the store versions on the admin pages): the team's dev builds and test
// bots (LinuxServer-dev, iOS-dev, WindowsPlayer-dev...) leave every number on this page. The server counts them in its
// totals, so the tiles are counted again here from the per-day rows (cells) and the per-phone totals (platforms).
function storeInstalls(d) {
  const cells = d.cells.filter(c => L.store.platform(c.platform));
  const off = d.platforms.filter(p => !L.store.platform(p.value));
  const offTotal = off.reduce((s, p) => s + (+p.total || 0), 0), offPeriod = off.reduce((s, p) => s + (+p.period || 0), 0);
  const sum = (test) => cells.reduce((s, c) => s + (test(c.day) ? c.installs : 0), 0);
  const t = { ...d.totals, installs_total: d.totals.installs_total - offTotal, tracked_total: d.totals.tracked_total - offTotal,
              period: d.totals.period - offPeriod };
  const r = { ...d.recent, today: sum(x => x === d.today), yesterday: sum(x => x === addDays(d.today, -1)),
              last_7: sum(x => x > addDays(d.today, -7)), prev_7: sum(x => x <= addDays(d.today, -7) && x > addDays(d.today, -14)) };
  return { ...d, cells, totals: t, recent: r, platforms: d.platforms.filter(p => L.store.platform(p.value)) };
}

function drawInstalls(raw) {
  const d = inst = storeInstalls(raw);
  const t = d.totals, r = d.recent;
  const wk = r.prev_7 > 0 ? 100 * (r.last_7 - r.prev_7) / r.prev_7 : null;
  $("tiles").replaceChildren(
    tile("סך הכול התקנות", num(t.installs_total), `${num(t.tracked_total)} נמדדו · ${num(t.pre_analytics_estimate)} לפני המדידה*`, { accent: true }),
    tile("היום", num(r.today), `אתמול ${num(r.yesterday)}`),
    tile("7 הימים האחרונים", num(r.last_7), wk === null ? "אין עדיין שבוע קודם להשוואה" : `${signed(wk)} לעומת 7 הימים שלפני`),
    tile(`ב-${d.days} הימים`, num(t.period), `ממוצע ${num(t.period / d.days)} ביום`),
    tile("מחוברים לחשבון", pct(share(t.signed_in_total, t.tracked_total)), `${num(t.signed_in_total)} התקנות עם חשבון`, { meter: share(t.signed_in_total, t.tracked_total) }),
    tile("חזרו למחרת", pct(share(r.d1, r.d1_base)), `${num(r.d1)} מתוך ${num(r.d1_base)} שעבר להן יום`, { meter: share(r.d1, r.d1_base), hint: "שיחקו שוב ביום שאחרי יום ההתקנה (D1)" }),
    tile("חזרו אחרי שבוע", pct(share(r.d7, r.d7_base)), `${num(r.d7)} מתוך ${num(r.d7_base)} שעבר להן שבוע`, { meter: share(r.d7, r.d7_base), hint: "שיחקו ביום השביעי אחרי ההתקנה (D7)" }),
    tile("חזרו ביום אחר", pct(share(r.returned, t.period)), `${num(r.returned)} התקנות שנראו גם אחרי יום ההתקנה`, { meter: share(r.returned, t.period) }));
  $("estimate").textContent = `* הסך הכול כולל כ-${num(t.pre_analytics_estimate)} הורדות מה-App Store בין 24 ל-27.10.2026, לפני שהמשחק התחיל למדוד. הן לא מופיעות בפירוט לפי יום, מדינה או מכשיר. ימים לפי שעון ישראל. רק אייפון ואנדרואיד מהחנויות (${L.store.text}): בלי גרסאות הפיתוח והבוטים של הצוות.`;

  // the country filter: a select with every country, chips for the biggest
  const countries = d.countries.filter(c => c.period > 0);
  const sel = $("country");
  sel.replaceChildren(el("option", null, "כל המדינות"));
  sel.firstChild.value = "";
  for (const c of countries) { const o = el("option", null, `${countryName(c.country)} (${num(c.period)})`); o.value = c.country; sel.append(o); }
  if (filter && !countries.some(c => c.country === filter)) filter = "";
  sel.value = filter;
  const chips = $("chips");
  chips.replaceChildren(...[{ country: "" }, ...countries.slice(0, 6)].map(c => {
    const b = el("button", "chip", c.country ? countryName(c.country) : "הכל");
    b.type = "button"; b.dataset.country = c.country;
    b.setAttribute("aria-pressed", String(c.country === filter));
    b.addEventListener("click", () => setFilter(c.country));
    return b;
  }));
  drawDaily();
  drawInstallTables(d);
}

function setFilter(c) {
  filter = c || "";
  $("country").value = filter;
  for (const b of $("chips").children) b.setAttribute("aria-pressed", String(b.dataset.country === filter));
  drawDaily();
}
$("country")?.addEventListener("change", (e) => setFilter(e.target.value));

function drawDaily() {
  const d = inst;
  const byDay = new Map();
  for (let k = 0; k < d.days; k++) { const day = addDays(d.first_day, k); byDay.set(day, { day, ios: 0, android: 0, signed: 0 }); }
  for (const c of d.cells) {
    if (filter && c.country !== filter) continue;
    const r = byDay.get(c.day);
    if (!r) continue;
    r[platKey(c.platform)] += c.installs;
    r.signed += c.signed_in || 0;
  }
  const cohorts = new Map(d.cohorts.map(c => [c.day, c]));
  const rows = [...byDay.values()];
  const sum = rows.reduce((s, r) => s + r.ios + r.android, 0);
  $("daily-sub").textContent = `${filter ? countryName(filter) : "כל המדינות"} · ${num(sum)} התקנות ב-${d.days} ימים · לפי יום בשעון ישראל`;
  legend($("legend"), PLAT);
  stacked($("daily"), rows, PLAT, {
    aria: "התקנות חדשות בכל יום", height: 260, every: d.days > 40 ? 10 : 5, label: (r) => shortDate(r.day),
    mark: (r) => r.day === d.today,
    tip: (r) => {
      const n = r.ios + r.android, c = cohorts.get(r.day);
      const lines = [longDate(r.day), `${num(n)} התקנות`];
      if (r.ios) lines.push(`אייפון ${num(r.ios)}`);
      if (r.android) lines.push(`אנדרואיד ${num(r.android)}`);
      if (n) lines.push(`מחוברים לחשבון ${pct(share(r.signed, n))}`);
      if (!filter && c?.d1_base) lines.push(`חזרו למחרת ${pct(share(c.d1, c.d1_base))}`);
      return lines;
    },
  });
}

// Android against iPhone (Chen, 2026-12-01, the Play launch): a real table, from the same rows as the chart
// (analytics.installs.platform "iOS" / "Android" - the dev builds and the team's test bots are already out, storeInstalls),
// so the totals add up to the installs tile. All time also counts the App Store downloads before analytics (iPhone, the * line).
function platformTables(d) {
  const zero = () => ({ ios: 0, android: 0 });
  const byDay = new Map();
  for (const c of d.cells) {
    const r = byDay.get(c.day) || zero();
    r[platKey(c.platform)] += c.installs;
    byDay.set(c.day, r);
  }
  const span = Math.min(30, d.days);
  const sumSince = (back) => {
    const t = zero();
    for (const [day, r] of byDay) if (day > addDays(d.today, -back)) { t.ios += r.ios; t.android += r.android; }
    return t;
  };
  const all = zero();
  for (const p of d.platforms) all[platKey(p.value)] += p.total;
  all.ios += d.totals.pre_analytics_estimate || 0;
  const summary = [
    { label: "היום", ...sumSince(1) },
    { label: "7 הימים האחרונים", ...sumSince(7) },
    { label: `${span} הימים האחרונים`, ...sumSince(span) },
    { label: "מאז ומעולם*", ...all }];
  const days = [];
  for (let k = 0; k < span; k++) { const day = addDays(d.today, -k); days.push({ day, ...(byDay.get(day) || zero()) }); }
  const total = r => r.ios + r.android;
  const androidShare = r => (r.ios + r.android) ? 100 * r.android / (r.ios + r.android) : null;
  const cols = (first) => [first,
    { label: "אייפון", get: r => r.ios, num: true },
    { label: "אנדרואיד", get: r => r.android, num: true, bar: true },
    { label: "חלק אנדרואיד", short: "% אנדר׳", get: androidShare, fmt: pct, num: true },
    { label: "סך הכול", get: total, num: true }];
  return [
    table("הורדות: אנדרואיד מול אייפון", "התקנות חדשות לפי סוג הטלפון · כל המדינות · ימים לפי שעון ישראל · * כולל ההורדות מה-App Store לפני המדידה",
          cols({ label: "", get: r => r.label }), summary, { wide: true }),
    table(`לפי יום · ${span} הימים האחרונים`, "החדש למעלה",
          cols({ label: "יום", get: r => shortDate(r.day), raw: r => r.day === d.today ? "היום" : null }), days, { wide: true, empty: "אין התקנות בתקופה הזאת." })];
}

function drawInstallTables(d) {
  const per = `ב-${d.days} הימים`;
  const os = L.groupBy(d.os, r => L.os(r.value), ["total", "period"]).sort((a, b) => b.total - a.total);
  const rawOf = (r) => r.raws.length === 1 ? r.raws[0].value : `${r.raws.length} גרסאות: ${r.raws.slice(0, 3).map(x => x.value).join(", ")}${r.raws.length > 3 ? "…" : ""}`;
  const cohorts = [...d.cohorts].reverse().slice(0, 21);
  // the store's versions only, their builds together (first_versions has an env per row: TestFlight and dev copies leave)
  const first = L.store.byVersion(d.first_versions, ["installs"]);
  const current = L.store.byVersion(d.versions, ["total", "period"], r => r.value);
  $("tables").replaceChildren(
    ...platformTables(d),
    table("מדינות", `כל ההתקנות שנמדדו · לחיצה על מדינה מסננת את הגרף · לפי הגדרת האזור בטלפון`, [
      { label: "מדינה", get: r => countryName(r.country), raw: r => r.country === "?" ? null : r.country },
      { label: "סך הכול", get: r => r.total, num: true, bar: true },
      { label: per, get: r => r.period, num: true, wideOnly: true },
      { label: "מחוברים", short: "חשבון", get: r => share(r.signed_in, r.period), fmt: pct, num: true },
      { label: "למחרת", get: r => share(r.d1, r.d1_base), fmt: pct, num: true },
      { label: "אחרי שבוע", get: r => share(r.d7, r.d7_base), fmt: pct, num: true, wideOnly: true }],
      d.countries, { wide: true, onRow: (r) => { setFilter(r.country); document.querySelector(".card.wide").scrollIntoView({ behavior: "smooth", block: "start" }); } }),
    table("חזרו לשחק, לפי יום ההתקנה", "מכל יום: כמה חזרו למחרת, אחרי שבוע, ובכלל", [
      { label: "יום", get: r => shortDate(r.day) },
      { label: "התקנות", get: r => r.installs, num: true, bar: true },
      { label: "למחרת", get: r => r.d1_base ? share(r.d1, r.d1_base) : null, fmt: pct, num: true },
      { label: "אחרי שבוע", short: "שבוע", get: r => r.d7_base ? share(r.d7, r.d7_base) : null, fmt: pct, num: true },
      { label: "חזרו", get: r => share(r.returned, r.installs), fmt: pct, num: true }], cohorts),
    table("סוג טלפון", null, [
      { label: "סוג", get: r => L.platform(r.value), raw: r => r.value },
      { label: "סך הכול", get: r => r.total, num: true, bar: true },
      { label: per, get: r => r.period, num: true }], d.platforms),
    table("הגרסה שבה התקינו", `${per} · מהחנות בלבד`, [
      { label: "גרסה", get: r => r.app_version },
      { label: "התקנות", get: r => r.installs, num: true, bar: true }], first),
    table("הגרסה שיש להם עכשיו", "הגרסה האחרונה שכל התקנה דיווחה · רק הגרסאות שבחנות", [
      { label: "גרסה", get: r => r.value },
      { label: "סך הכול", get: r => r.total, num: true, bar: true },
      { label: per, get: r => r.period, num: true }], current),
    table("מכשירים", null, [
      { label: "דגם", get: r => L.device(r.value), raw: r => r.value },
      { label: "סך הכול", get: r => r.total, num: true, bar: true },
      { label: per, get: r => r.period, num: true }], d.devices.filter(r => L.store.device(r.value))),
    table("גרסת מערכת", null, [
      { label: "מערכת", get: r => r.label, raw: rawOf },
      { label: "סך הכול", get: r => r.total, num: true, bar: true },
      { label: per, get: r => r.period, num: true }], os));
}

// ================================================================================================================
// /admin/today
// ================================================================================================================

let day = null, dayInfo = null;
const HOURS = [{ key: "back", label: "חוזרים", cls: "s-ios" }, { key: "new", label: "חדשים (התקינו באותו יום)", cls: "s-new" }];

function drawDay(d) {
  dayInfo = d;
  day = d.day;
  const t = d.totals;
  $("page-title").textContent = d.is_today ? "שיחקו היום" : `שיחקו ב${longDate(d.day)}`;
  document.title = `${$("page-title").textContent} — FUTCHY`;
  const pick = $("day");
  pick.min = d.min_day; pick.max = d.today; pick.value = d.day;
  $("next").disabled = d.day >= d.today; $("prev").disabled = d.day <= d.min_day; $("to-today").hidden = d.is_today;
  const sess = clock(t.avg_session_seconds), per = clock(t.avg_player_seconds);
  const peak = d.hours.reduce((a, b) => (b.players > (a?.players ?? -1) ? b : a), null);
  $("tiles").replaceChildren(
    tile(d.is_today ? "שיחקו היום" : "שיחקו ביום הזה", num(t.players), `${num(t.signed_in)} מחוברים לחשבון`, { accent: true, live: d.is_today }),
    tile("חדשים", num(t.new), `${pct(share(t.new, t.players))} מהשחקנים · התקינו באותו יום`, { meter: share(t.new, t.players) }),
    tile("חוזרים", num(t.returning), `${pct(share(t.returning, t.players))} מהשחקנים`, { meter: share(t.returning, t.players) }),
    tile("כניסות למשחק", num(t.sessions), t.players ? `${(t.sessions / t.players).toLocaleString("he-IL", { maximumFractionDigits: 1 })} לשחקן` : null),
    tile("כניסה ממוצעת", sess[0], `${sess[1]} · מפתיחה עד יציאה`),
    tile("זמן משחק לשחקן", per[0], `${per[1]} ביום, בממוצע`),
    tile("סך כל זמן המשחק", hours(t.total_play_seconds), `שעות · ${num(t.events)} פעולות נרשמו`),
    tile("שעת השיא", peak && peak.players ? `${String(peak.hour).padStart(2, "0")}:00` : "–", peak && peak.players ? `${num(peak.players)} שחקנים באותה שעה` : null));

  const nowHour = d.is_today ? new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Jerusalem" })).getHours() : 24;
  const rows = d.hours.map(h => ({ ...h, back: h.players - h.new }));
  $("hours-sub").textContent = `שעון ישראל · ${num(t.players)} שחקנים ביום · שחקן שהיה בכמה שעות נספר בכל אחת`;
  legend($("legend"), HOURS);
  stacked($("hours"), rows, HOURS, {
    aria: "שחקנים בכל שעה", height: 230, every: 3, label: (r) => `${String(r.hour).padStart(2, "0")}:00`,
    ghost: (r) => r.hour > nowHour, mark: (r) => peak && r.hour === peak.hour && r.players > 0,
    tip: (r) => [`${String(r.hour).padStart(2, "0")}:00–${String(r.hour).padStart(2, "0")}:59`, `${num(r.players)} שחקנים`,
                 `${num(r.new)} חדשים · ${num(r.back)} חוזרים`, `${num(r.sessions)} כניסות למשחק`],
  });
  drawDayTables(d);
  loadOnlineDay(d.day);
}

// The online rows of "מה שיחקו" in MATCHES (Chen, 2026-12-04: "אונליין" read "התחילו 0 · סיימו 8" - the game sends no
// mode_start for online, and online_end comes once per phone, so 4 matches of 2 phones read as 8). public.admin_online_day
// (tools/sql/, not applied yet) counts analytics.mp_matches, one row per online match, for the same day and the same
// store filter as admin_played_day: one row for footvolley and one for circles. Until it is on the server, on any failure,
// and on days before mp_matches has data (covered false) the page keeps the phone-based row, labelled as phones.
let onlineDay = null, onlineDayOff = false, onlineDayWant = null;
async function loadOnlineDay(want) {
  if (onlineDayOff || onlineDay?.day === want || onlineDayWant === want) return;
  onlineDayWant = want;
  let data = null;
  try {
    const r = DEMO ? await demo("admin_online_day", { p_day: want }) : await quietRpc("admin_online_day", { p_day: want, p_store: L.store.server });
    data = r && Array.isArray(r.modes) && r.day === want ? r : null;
  } catch (e) {
    if (e.missing) onlineDayOff = true;   // not on the server: no more asking until the page is opened again
  }
  if (onlineDayWant !== want) return;   // another day was picked meanwhile
  onlineDayWant = null;
  onlineDay = { day: want, data };
  if (data && dayInfo?.day === want) drawDayTables(dayInfo);
}

function drawDayTables(d) {
  // modes: started (mode_start) beside finished (circle_end / match_end / online_end), one row each
  const od = onlineDay?.day === d.day && onlineDay.data?.covered ? onlineDay.data : null;
  const modes = new Map();
  const row = (k, label) => modes.get(k) || modes.set(k, { k, label, starts: k === "online|" ? null : 0, plays: 0, players: 0, avg: null, wins: null }).get(k);
  for (const m of d.mode_starts) {
    if (od && m.mode === "online") continue;
    const r = row(`${m.mode}|${m.mode === "footvolley" ? m.venue : ""}`, L.mode(m.mode, m.venue)); r.starts = (r.starts || 0) + m.starts; r.players = Math.max(r.players, m.players);
  }
  for (const m of d.mode_ends) {
    if (od && m.event === "online_end") continue;   // the matches below replace the phones
    const k = m.event === "circle_end" ? "circle|" : m.event === "match_end" ? `footvolley|${m.venue}` : `online|`;
    const r = row(k, k === "online|" ? "אונליין (טלפונים)" : L.ended(m.event, m.venue));
    if (k === "online|") r.note = "כל טלפון שסיים נספר · לא נשלחות התחלות";
    r.plays += m.plays; r.players = Math.max(r.players, m.players); r.avg = m.avg_seconds; r.wins = m.event === "circle_end" ? null : m.wins;
  }
  for (const m of od ? od.modes : []) {
    if (m.mode !== "footvolley" && m.mode !== "circles" && !m.started) continue;
    const open = (+m.started || 0) - (+m.finished || 0);
    modes.set(`online-match|${m.mode}`, { k: `online-match|${m.mode}`, label: `אונליין · ${L.mode(m.mode)}`, starts: m.started, plays: m.finished,
      players: m.players, avg: m.avg_seconds, wins: null, note: open > 0 ? `${num(open)} לא הסתיימו` : null });
  }
  const modesSub = od ? "התחילו מול סיימו · משך ממוצע של משחק שהסתיים · אונליין: משחקים, לא טלפונים"
    : "התחילו מול סיימו · משך ממוצע של משחק שהסתיים" + (modes.has("online|") ? " · אונליין (טלפונים): כל טלפון שסיים משחק נספר לבד" : "");
  const coins = d.coins || {};
  const econ = el("article", "card");
  econ.append(el("h2", null, "הכסף של המשחק"), el("p", "sub", "כסף שהרוויחו וכסף שהוציאו בחנויות, באותו יום"));
  const kv = el("div", "kv");
  for (const [k, v, cls] of [["הרוויחו", num(coins.earned), "kv__v--in"], ["הוציאו", num(coins.spent), "kv__v--out"], ["שחקנים קנו משהו", num(coins.spenders), ""]]) {
    const c = el("div", "kv__c"); c.append(el("div", `kv__v ${cls}`, v), el("div", "kv__k", k)); kv.append(c);
  }
  econ.append(kv);
  $("tables").replaceChildren(
    table("מה שיחקו", modesSub, [
      { label: "מצב", get: r => r.label, raw: r => r.note || null },
      { label: "התחילו", get: r => r.starts, num: true, bar: true },
      { label: "סיימו", get: r => r.plays, num: true },
      { label: "שחקנים", get: r => r.players, num: true, wideOnly: true },
      { label: "משך", get: r => r.avg, fmt: duration, num: true },
      { label: "ניצחונות", short: "ניצ׳", get: r => r.wins, num: true }], [...modes.values()].sort((a, b) => ((+b.starts || 0) + (+b.plays || 0)) - ((+a.starts || 0) + (+a.plays || 0))), { wide: true }),
    table("מדינות", "לפי הגדרת האזור בטלפון", [
      { label: "מדינה", get: r => countryName(r.country) },
      { label: "שחקנים", get: r => r.players, num: true, bar: true },
      { label: "חדשים", get: r => r.new, num: true },
      { label: "מחוברים", get: r => share(r.signed_in, r.players), fmt: pct, num: true }], d.countries),
    table("סוג טלפון", null, [
      { label: "סוג", get: r => L.platform(r.value), raw: r => r.value },
      { label: "שחקנים", get: r => r.players, num: true, bar: true },
      { label: "חדשים", get: r => r.new, num: true }], d.platforms.filter(r => L.store.platform(r.value))),
    table("גרסאות", `רק הגרסאות שבחנות: ${L.store.text}`, [
      { label: "גרסה", get: r => r.app_version },
      { label: "שחקנים", get: r => r.players, num: true, bar: true }], L.store.byVersion(d.versions, ["players"])),
    table("מאיפה הורידו", "מהחנות בלבד · גרסאות ישנות לא מסמנות מאיפה", [
      { label: "", get: r => L.env(r.value) },
      { label: "שחקנים", get: r => r.players, num: true, bar: true }], d.envs.filter(r => L.store.env(r.value))),
    table("מסכים", null, [
      { label: "מסך", get: r => L.screen(r.screen), raw: r => r.screen },
      { label: "כניסות", get: r => r.views, num: true, bar: true },
      { label: "שחקנים", get: r => r.players, num: true }], d.screens),
    table("חנויות", null, [
      { label: "חנות", get: r => L.shop(r.shop), raw: r => r.shop },
      { label: "כניסות", get: r => r.opens, num: true, bar: true },
      { label: "שחקנים", get: r => r.players, num: true }], d.shops),
    table("הישגים", null, [
      { label: "", get: r => L.progress(r.type), raw: r => r.type },
      { label: "פעמים", get: r => r.times, num: true, bar: true },
      { label: "שחקנים", get: r => r.players, num: true }], d.progress),
    econ,
    table("מה עשו במשחק", "הפעולות הנפוצות באותו יום", [
      { label: "פעולה", get: r => L.event(r.event), raw: r => r.event },
      { label: "פעמים", get: r => r.events, num: true, bar: true },
      { label: "שחקנים", get: r => r.players, num: true }], d.top_events, { wide: true }));
}

function goDay(target) {
  if (!target) return;
  if (dayInfo) target = target < dayInfo.min_day ? dayInfo.min_day : target > dayInfo.today ? dayInfo.today : target;
  history.replaceState(null, "", `${location.pathname}${location.search}${target === dayInfo?.today ? "" : `#day=${target}`}`);
  load("admin_played_day", { p_day: target, p_store: L.store.server }, drawDay);
}

// ================================================================================================================
// /admin/live
// ================================================================================================================

// One row per connected person (Chen, 2026-11-30), with chips that keep only one kind of activity (kept across refreshes).
const PEOPLE_FILTERS = [
  { key: "all", label: "הכל", test: () => true },
  { key: "online", label: "אונליין", test: p => p.activity === "online" },
  { key: "game", label: "משחק לבד", test: p => p.activity === "footvolley" || p.activity === "circle" },
  { key: "beach", label: "חוף חופשי", test: p => p.activity === "beach" },
  { key: "menus", label: "תפריטים", test: p => p.activity === "screen" },
  { key: "other", label: "אחר", test: p => p.activity === "unknown" || p.activity === "left" }];
let peopleFilter = "all";
const ENV_SHORT = { production: "חנות", testflight: "TestFlight", dev: "פיתוח", "?": "כנראה חנות" };

function peopleCard(d) {
  const all = d.people || [];
  const f = PEOPLE_FILTERS.find(x => x.key === peopleFilter) || PEOPLE_FILTERS[0];
  const people = all.filter(f.test);
  const more = (d.people_total || 0) > all.length ? ` · מוצגים ${num(all.length)} מתוך ${num(d.people_total)}` : "";
  const who = (p) => p.username || "אורח";
  const whoRaw = (p) => [p.short_id ? `${p.short_id}…` : null, p.level ? `רמה ${p.level}` : null, p.new ? "חדש היום" : null]
    .filter(Boolean).join(" · ") || null;
  const card = table("מי משחק עכשיו", `שם משתמש, מדינה וטלפון · משחקי אונליין קודם, אחר כך מי שבפנים הכי הרבה זמן · מתעדכן כל 30 שניות${more}`, [
    { label: "שחקן", get: who, raw: whoRaw },
    { label: "מדינה", get: r => countryName(r.country), raw: r => r.country === "?" ? null : r.country },
    { label: "טלפון", get: r => r.platform === "LinuxServer-dev" ? L.platform(r.platform) : L.device(r.device), raw: r => L.os(r.os) },
    { label: "מה עושה עכשיו", short: "מה עושה", get: r => L.personActivity(r) },
    { label: "כמה זמן בפנים", short: "בפנים", get: r => r.session_seconds, fmt: duration, num: true,
      raw: r => r.session_known ? null : "לפחות" },
    { label: "גרסה", get: r => version(r.app_version), raw: r => ENV_SHORT[r.env] || r.env }],
    people, { wide: true, empty: all.length ? "אין כרגע שחקנים בסוג הזה." : "אף אחד לא מחובר עכשיו." });
  const chips = el("div", "chips");
  for (const x of PEOPLE_FILTERS) {
    const n = all.filter(x.test).length;
    const b = el("button", "chip", `${x.label} · ${num(n)}`);
    b.type = "button"; b.setAttribute("aria-pressed", String(x.key === f.key));
    b.addEventListener("click", () => { peopleFilter = x.key; if (live) drawLive(live); });
    chips.append(b);
  }
  card.querySelector(".sub").after(chips);
  const today = el("p", "online-today"); today.id = "online-today";
  chips.after(today);
  fillOnlineToday(today);
  card.classList.add("people");
  return card;
}

// "אונליין היום: X משחקים · Y חיפשו" (Chen, 2026-12-04): the "אונליין" chip is almost always 0 - a few online matches a
// day, 3-7 minutes each - so the card also says what today held. public.admin_online_today (tools/sql/, not applied yet):
// since midnight Israel time, store copies only (the same L.store.server filter as admin_played_day). Until the function
// is on the server - or on any failure - the line stays hidden and the page is unchanged. Asked at most once a minute.
let onlineToday = null, onlineTodayAt = 0, onlineTodayOff = false;
async function loadOnlineToday() {
  if (onlineTodayOff || Date.now() - onlineTodayAt < 60e3) return;
  onlineTodayAt = Date.now();
  try {
    const d = DEMO ? await demo("admin_online_today", {}) : await quietRpc("admin_online_today", { p_store: L.store.server });
    onlineToday = d && Number.isFinite(+d.matches) && Number.isFinite(+d.searched) && d.matches !== null && d.searched !== null ? d : null;
  } catch (e) {
    onlineToday = null;
    if (e.missing) onlineTodayOff = true;   // not on the server: no more asking until the page is opened again
  }
  const line = $("online-today");
  if (line) fillOnlineToday(line);
}
function fillOnlineToday(line) {
  const d = onlineToday;
  line.hidden = !d;
  if (!d) { line.replaceChildren(); return; }
  const m = +d.matches, s = +d.searched;
  line.replaceChildren("אונליין היום: ", el("b", null, num(m)), m === 1 ? " משחק · " : " משחקים · ", el("b", null, num(s)), s === 1 ? " חיפש" : " חיפשו");
  line.title = "מחצות, שעון ישראל · רק עותקים מהחנות · משחקים = משחקי אונליין שהתחילו היום · חיפשו = טלפונים שחיפשו יריב היום";
}
// A call that never shows the sign-in gate or an error line (for an extra that may not exist on the server yet).
async function quietRpc(fn, args) {
  const t = await token();
  if (!t) return null;
  const r = await fetch(`${BACKEND}/rest/v1/rpc/${fn}`, {
    method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
    body: JSON.stringify(args) });
  if (r.status === 404) throw Object.assign(new Error("missing"), { missing: true });   // PostgREST: no such function
  if (!r.ok) throw new Error(`שגיאה ${r.status}`);
  return r.json();
}

let live = null;
const MINUTES = [{ key: "players", label: "מחוברים", cls: "s-ios" }];

// Only the store versions (Chen, 2026-12-03): the server sends one row per connected person (up to 500), so every number
// on this page is counted again here from the people from the store (L.store) - the tiles, the chips and every card. Only
// the per-minute chart stays the server's (it has no per-person rows); with more than 500 connected the cards are filtered
// as they are and the tiles stay the server's.
function storeLive(d) {
  const all = d.people || [];
  const people = all.filter(L.store.is);
  if ((d.people_total || 0) > all.length) {
    return { ...d, people, people_total: d.people_total - (all.length - people.length),
             platforms: d.platforms.filter(r => L.store.platform(r.value)), versions: d.versions.filter(L.store.is),
             envs: d.envs.filter(r => L.store.env(r.value)) };
  }
  // people -> rows of {...fields(p), players, ...extra counts}; fields(p) is an object, or one value (-> {value})
  const count = (rows, fields, extra = {}) => {
    const m = new Map();
    for (const p of rows) {
      const f = fields(p), row = (f !== null && typeof f === "object") ? f : { value: f }, k = JSON.stringify(row);
      const o = m.get(k) || m.set(k, { ...row, players: 0, ...Object.fromEntries(Object.keys(extra).map(x => [x, 0])) }).get(k);
      o.players++;
      for (const [x, test] of Object.entries(extra)) if (test(p)) o[x]++;
    }
    return [...m.values()].sort((a, b) => b.players - a.players);
  };
  const known = (rows) => rows.filter(p => p.session_known && p.activity !== "left").map(p => +p.session_seconds).sort((a, b) => a - b);
  const avg = (xs) => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  const median = (xs) => { if (!xs.length) return null; const i = (xs.length - 1) / 2; return Math.round((xs[Math.floor(i)] + xs[Math.ceil(i)]) / 2); };
  const secs = known(people);
  const totals = { connected: people.length, playing: people.filter(p => p.playing).length, signed_in: people.filter(p => p.signed_in).length,
    new: people.filter(p => p.new).length, returning: people.filter(p => !p.new).length, online: people.filter(p => p.activity === "online").length,
    in_game: people.filter(p => ["online", "circle", "footvolley", "beach"].includes(p.activity)).length,
    avg_session_seconds: avg(secs), median_session_seconds: median(secs), sessions_known: secs.length };
  // activity + detail: one row each, as the server groups them
  const acts = new Map();
  for (const p of people) {
    const k = `${p.activity}|${p.detail ?? ""}`;
    const o = acts.get(k) || acts.set(k, { activity: p.activity, detail: p.detail ?? null, players: 0, playing: 0, new: 0, _s: [] }).get(k);
    o.players++; if (p.playing) o.playing++; if (p.new) o.new++; if (p.session_known) o._s.push(+p.session_seconds);
  }
  const activities = [...acts.values()].map(({ _s, ...o }) => ({ ...o, avg_session_seconds: avg(_s) })).sort((a, b) => b.players - a.players);
  const bucket = (p) => !p.session_known ? "unknown" : p.session_seconds < 300 ? "0-5" : p.session_seconds < 900 ? "5-15"
                      : p.session_seconds < 1800 ? "15-30" : p.session_seconds < 3600 ? "30-60" : "60+";
  const lengths = ["0-5", "5-15", "15-30", "30-60", "60+", "unknown"].map(b => ({ bucket: b, players: people.filter(p => p.activity !== "left" && bucket(p) === b).length }));
  return { ...d, people, people_total: people.length, totals, activities, session_lengths: lengths,
    countries: count(people, p => ({ country: p.country }), { playing: p => p.playing, signed_in: p => p.signed_in, new: p => p.new }),
    platforms: count(people, p => p.platform, { new: p => p.new }),
    os: count(people, p => p.os), devices: count(people, p => p.device).slice(0, 25),
    versions: count(people, p => ({ app_version: p.app_version, build_number: p.build })),
    envs: count(people, p => p.env) };
}

function drawLive(raw) {
  live = raw;
  const d = storeLive(raw);
  const t = d.totals;
  const med = clock(t.median_session_seconds), avg = clock(t.avg_session_seconds);
  $("tiles").replaceChildren(
    tile("מחוברים עכשיו", num(t.connected), `שלחו משהו מהמשחק ב-${num(d.window_minutes)} הדקות האחרונות`, { accent: true, live: true }),
    tile("משחקים עכשיו", num(t.playing), "במסך המשחק ב-3 הדקות האחרונות", { meter: share(t.playing, t.connected) }),
    tile("באמצע משחק", num(t.in_game), `${num(t.online)} מהם באונליין · חוף, מעגלים, פוצ׳יוולי`, { meter: share(t.in_game, t.connected) }),
    tile("חדשים היום", num(t.new), `${pct(share(t.new, t.connected))} מהמחוברים · ${num(t.returning)} חוזרים`, { meter: share(t.new, t.connected) }),
    tile("מחוברים לחשבון", pct(share(t.signed_in, t.connected)), `${num(t.signed_in)} מתוך ${num(t.connected)}`, { meter: share(t.signed_in, t.connected) }),
    tile("כמה זמן בפנים", med[0], `${med[1]} · חציון הכניסה הנוכחית · ממוצע ${avg[0]} ${avg[1]}`,
         { hint: `מתחילת הכניסה הנוכחית למשחק (ידוע ל-${num(t.sessions_known)} מהמחוברים)` }));

  const rows = d.minutes.map(m => ({ ...m, label: m.minutes_ago === 0 ? "עכשיו" : `לפני ${m.minutes_ago}` }));
  stacked($("minutes"), rows, MINUTES, {
    aria: "מחוברים בכל דקה", height: 170, every: 1, label: (r) => r.minutes_ago === 0 ? "עכשיו" : `-${r.minutes_ago}`,
    mark: (r) => r.minutes_ago === 0,
    tip: (r) => [r.minutes_ago === 0 ? "הדקה הנוכחית" : `לפני ${r.minutes_ago} דקות`, `${num(r.players)} מחוברים`],
  });

  const os = L.groupBy(d.os, r => L.os(r.value), ["players"]).sort((a, b) => b.players - a.players);
  const rawOf = (r) => r.raws.length === 1 ? r.raws[0].value : `${r.raws.length} גרסאות: ${r.raws.slice(0, 3).map(x => x.value).join(", ")}${r.raws.length > 3 ? "…" : ""}`;
  const known = d.session_lengths.filter(b => b.bucket !== "unknown" || b.players > 0);
  $("people").replaceChildren(peopleCard(d));
  loadOnlineToday();
  $("tables").replaceChildren(
    table("מה עושים עכשיו", "לפי האירועים האחרונים של כל שחקן · משך = מתחילת הכניסה הנוכחית", [
      { label: "פעילות", get: r => L.activity(r.activity, r.detail), raw: r => r.detail || null },
      { label: "שחקנים", get: r => r.players, num: true, bar: true },
      { label: "במסך המשחק", short: "במשחק", get: r => r.playing, num: true, wideOnly: true },
      { label: "חדשים", get: r => r.new, num: true, wideOnly: true },
      { label: "בפנים", get: r => r.avg_session_seconds, fmt: duration, num: true }], d.activities, { wide: true, empty: "אף אחד לא מחובר עכשיו." }),
    table("כמה זמן בפנים", "מתחילת הכניסה הנוכחית למשחק", [
      { label: "", get: r => L.sessionBucket(r.bucket) },
      { label: "שחקנים", get: r => r.players, num: true, bar: true }], known, { empty: "אף אחד לא מחובר עכשיו." }),
    table("מדינות", "לפי הגדרת האזור בטלפון", [
      { label: "מדינה", get: r => countryName(r.country), raw: r => r.country === "?" ? null : r.country },
      { label: "מחוברים", get: r => r.players, num: true, bar: true },
      { label: "במשחק", get: r => r.playing, num: true, wideOnly: true },
      { label: "חדשים", get: r => r.new, num: true },
      { label: "חשבון", get: r => share(r.signed_in, r.players), fmt: pct, num: true }], d.countries, { empty: "אף אחד לא מחובר עכשיו." }),
    table("סוג טלפון", null, [
      { label: "סוג", get: r => L.platform(r.value), raw: r => r.value },
      { label: "מחוברים", get: r => r.players, num: true, bar: true },
      { label: "חדשים", get: r => r.new, num: true }], d.platforms, { empty: "אף אחד לא מחובר עכשיו." }),
    table("גרסת מערכת", null, [
      { label: "מערכת", get: r => r.label, raw: rawOf },
      { label: "מחוברים", get: r => r.players, num: true, bar: true }], os, { empty: "אף אחד לא מחובר עכשיו." }),
    table("מכשירים", null, [
      { label: "דגם", get: r => L.device(r.value), raw: r => r.value },
      { label: "מחוברים", get: r => r.players, num: true, bar: true }], d.devices, { empty: "אף אחד לא מחובר עכשיו." }),
    table("גרסאות", `רק הגרסאות שבחנות: ${L.store.text}`, [
      { label: "גרסה", get: r => r.app_version },
      { label: "מחוברים", get: r => r.players, num: true, bar: true }], L.store.byVersion(d.versions, ["players"]), { empty: "אף אחד לא מחובר עכשיו." }),
    table("מאיפה הורידו", "מהחנות בלבד · גרסאות ישנות לא מסמנות מאיפה", [
      { label: "", get: r => L.env(r.value) },
      { label: "מחוברים", get: r => r.players, num: true, bar: true }], d.envs, { empty: "אף אחד לא מחובר עכשיו." }));
}

let resizeTimer;
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (PAGE === "installs" && inst) drawDaily(); else if (PAGE === "live" && live) drawLive(live); else if (dayInfo) drawDay(dayInfo); }, 150);
});

// ---- start ------------------------------------------------------------------------------------------------------

(async () => {
  if (DEMO) $("back").search = "?demo";
  if (!DEMO && !stored()) { gate(""); return; }
  if (PAGE === "installs") {
    for (const b of document.querySelectorAll("[data-days]")) {
      b.addEventListener("click", () => {
        days = +b.dataset.days;
        for (const o of document.querySelectorAll("[data-days]")) o.setAttribute("aria-pressed", String(o === b));
        load("admin_installs", { p_days: days }, drawInstalls);
      });
    }
    await load("admin_installs", { p_days: days }, drawInstalls);
  } else if (PAGE === "live") {
    // every 30 seconds while the page is in front; at once when it comes back to the front
    const refresh = () => { if (document.visibilityState === "visible") load("admin_live_now", {}, drawLive, true); };
    setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    await load("admin_live_now", {}, drawLive);
  } else {
    $("prev").addEventListener("click", () => day && goDay(addDays(day, -1)));
    $("next").addEventListener("click", () => day && goDay(addDays(day, 1)));
    $("to-today").addEventListener("click", () => dayInfo && goDay(dayInfo.today));
    $("day").addEventListener("change", (e) => goDay(e.target.value));
    const m = /day=(\d{4}-\d{2}-\d{2})/.exec(location.hash);
    await load("admin_played_day", m ? { p_day: m[1], p_store: L.store.server } : { p_store: L.store.server }, drawDay);
  }
})();

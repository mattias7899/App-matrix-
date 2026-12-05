/* HQ dashboard: live gegevens. In de Claude-versie via je connectors (Shopify, Google Sheets, Google Agenda),
   overal het weer via Open-Meteo als de pagina het internet op mag. */
(() => {
'use strict';
const HQ = window.HQ;
const {esc, ymd, addDays, today, toNum} = HQ.u;

const SERVERS = {shop: 'Shopify', taken: 'Google Sheets', projecten: 'Google Sheets', cal: 'Google Calendar'};
const blank = () => ({st: 'off', data: null, at: 0, msg: '', code: '', act: ''});
const L = HQ.live = {mcp: null, ready: false, shop: blank(), taken: blank(), projecten: blank(), cal: blank(), weather: blank()};
const watches = {};
let sig = '';

/* ---------- foutmeldingen per soort fout ---------- */
const AUTHZ = ['needs_reauth', 'server_not_connected', 'selection_required', 'not_in_manifest', 'blocked_by_policy', 'approval_required', 'consent_required', 'server_not_found'];
const OFF = ['not_granted', 'capability_disabled', 'capability_removed'];
function errInfo(e, server) {
  const c = (e && e.code) || 'upstream_error';
  const m = {
    needs_reauth: [`Verbind ${server} opnieuw: claude.ai, Instellingen, Connectors.`, ''],
    server_not_connected: [`${server} is niet gekoppeld. Voeg het toe via claude.ai, Instellingen, Connectors.`, ''],
    selection_required: [`Kies welke ${server}-koppeling dit dashboard mag gebruiken. Claude vraagt dit bij het openen.`, ''],
    not_in_manifest: [`${server} is voor dit dashboard uitgezet of geweigerd.`, 'allow'],
    blocked_by_policy: [`Je organisatie blokkeert ${server} hier.`, ''],
    approval_required: [`${server} wacht op je toestemming.`, 'allow'],
    consent_required: [`${server} wacht op je toestemming.`, 'allow'],
    server_not_found: [`De ${server}-koppeling bestaat niet meer. Koppel ze opnieuw in claude.ai.`, ''],
    server_unavailable: [`${server} reageert even niet. Je ziet de laatst geladen gegevens.`, 'retry'],
    rate_limited: [`Even te veel vragen aan ${server}. Probeer het zo meteen opnieuw.`, 'retry'],
    tool_error: [`${server} gaf een fout${e && e.message ? ': ' + String(e.message).slice(0, 160) : ''}.`, 'retry'],
    cancelled: [`Het ophalen bij ${server} werd afgebroken.`, 'retry']
  }[c] || (OFF.includes(c) ? ['Live koppelingen werken alleen in de Claude-versie van dit dashboard.', ''] : [`Ophalen bij ${server} lukte niet.`, 'retry']);
  return {code: c, msg: m[0], act: m[1], authz: AUTHZ.includes(c) || OFF.includes(c)};
}

/* ---------- omzetten van wat de connectors teruggeven ---------- */
const money = n => toNum(n);
function parseShop(p) {
  const d = (p && p.data) || p || {};
  const rows = q => (d[q] && d[q].tableData && d[q].tableData.rows) || [];
  const order = o => ({
    name: o.name, date: ymd(new Date(o.createdAt)), status: o.displayFulfillmentStatus || '', fin: o.displayFinancialStatus || '',
    total: money(o.totalPriceSet && o.totalPriceSet.shopMoney && o.totalPriceSet.shopMoney.amount),
    items: ((o.lineItems && o.lineItems.nodes) || []).map(li => ({title: li.title, qty: li.quantity}))
  });
  const y = rows('ytd')[0] || {};
  return {
    name: (d.shop && d.shop.name) || '', currency: (d.shop && d.shop.currencyCode) || 'EUR',
    domain: (d.shop && d.shop.myshopifyDomain) || '', url: HQ.u.safeUrl(d.shop && d.shop.primaryDomain && d.shop.primaryDomain.url),
    products: (d.productsCount && d.productsCount.count) || 0,
    open: ((d.open && d.open.nodes) || []).map(order),
    recent: ((d.recent && d.recent.nodes) || []).map(order),
    months: rows('months').map(r => ({m: String(r.month || '').slice(0, 7), sales: money(r.total_sales), orders: toNum(r.orders)})).filter(r => r.m),
    ytd: {sales: money(y.total_sales), orders: toNum(y.orders), aov: money(y.average_order_value)},
    top: rows('top').map(r => ({title: r.product_title || 'Losse verkoop (kassa)', qty: toNum(r.net_items_sold), sales: money(r.total_sales)})),
    errors: ['months', 'ytd', 'top'].flatMap(q => (d[q] && d[q].parseErrors) || [])
  };
}
const SHOP_Q = `{
  shop { name currencyCode myshopifyDomain primaryDomain { url } }
  productsCount(query: "status:active") { count }
  open: orders(first: 25, query: "fulfillment_status:unfulfilled AND status:open", sortKey: CREATED_AT, reverse: true) { nodes { name createdAt displayFulfillmentStatus displayFinancialStatus totalPriceSet { shopMoney { amount } } lineItems(first: 5) { nodes { title quantity } } } }
  recent: orders(first: 8, sortKey: CREATED_AT, reverse: true) { nodes { name createdAt displayFulfillmentStatus displayFinancialStatus totalPriceSet { shopMoney { amount } } lineItems(first: 3) { nodes { title quantity } } } }
  months: shopifyqlQuery(query: "FROM sales SHOW total_sales, orders TIMESERIES month SINCE -365d UNTIL today") { parseErrors tableData { rows } }
  ytd: shopifyqlQuery(query: "FROM sales SHOW total_sales, orders, average_order_value SINCE startOfYear(0y) UNTIL today") { parseErrors tableData { rows } }
  top: shopifyqlQuery(query: "FROM sales SHOW net_items_sold, total_sales GROUP BY product_title SINCE -90d UNTIL today ORDER BY total_sales DESC LIMIT 5") { parseErrors tableData { rows } }
}`;

/* Google Sheets: eerste rij = kolomnamen. We zoeken kolommen op naam, zodat een extra kolom niets breekt. */
function table(p) {
  const v = (p && p.values) || [];
  const head = (v[0] || []).map(h => HQ.u.norm(h).trim());
  return {rows: v.slice(1).filter(r => r.some(x => String(x || '').trim())), col: re => head.findIndex(h => re.test(h))};
}
const isoDate = s => {
  s = String(s || '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  m = /^(\d{4})-(\d{2})$/.exec(s);
  return m ? s : '';
};
function parseTaken(p) {
  const t = table(p);
  const c = {id: t.col(/^id$/), pid: t.col(/project/), title: t.col(/^taak|titel|omschrijving/), who: t.col(/uitvoerder|wie|eigenaar/), type: t.col(/^type/),
    status: t.col(/^status/), due: t.col(/deadline|datum|tegen/), hours: t.col(/tijd|uren/), place: t.col(/locatie|waar/), note: t.col(/notitie|opmerking|note/)};
  const g = (r, k) => (c[k] >= 0 ? String(r[c[k]] ?? '').trim() : '');
  return t.rows.map(r => ({id: g(r, 'id'), pid: g(r, 'pid'), title: g(r, 'title'), who: g(r, 'who'), type: g(r, 'type'), status: g(r, 'status'),
    due: isoDate(g(r, 'due')), hours: g(r, 'hours'), place: g(r, 'place'), note: g(r, 'note')})).filter(x => x.title);
}
function parseProjecten(p) {
  const t = table(p);
  const c = {id: t.col(/^id$/), brand: t.col(/bedrijf|merk|zaak/), title: t.col(/^project/), status: t.col(/^status/), prio: t.col(/prior/),
    next: t.col(/volgende|stap/), due: t.col(/deadline|datum/), drive: t.col(/drive|map|link/), updated: t.col(/bijgewerkt|update/)};
  const g = (r, k) => (c[k] >= 0 ? String(r[c[k]] ?? '').trim() : '');
  return t.rows.map(r => ({id: g(r, 'id'), brand: g(r, 'brand'), tab: brandTab(g(r, 'brand')), title: g(r, 'title'), status: g(r, 'status'), prio: g(r, 'prio'),
    next: g(r, 'next'), due: isoDate(g(r, 'due')), drive: HQ.u.safeUrl(g(r, 'drive')), updated: isoDate(g(r, 'updated'))})).filter(x => x.title);
}
function brandTab(b) {
  const n = HQ.u.norm(b);
  if (/speelkot/.test(n)) return 'speelkot';
  if (/hive/.test(n)) return 'hiveflow';
  if (/stadsspel|keycity|key city/.test(n)) return 'keycity';
  if (/atlas/.test(n)) return 'atlas';
  return 'overig';
}
HQ.brandTab = brandTab;
function parseCal(p) {
  const evs = (p && p.events) || [];
  return evs.filter(e => e && e.status !== 'cancelled').map(e => {
    const s = e.start || {}, en = e.end || {};
    const allDay = !s.dateTime;
    const sd = allDay ? s.date : ymd(new Date(s.dateTime));
    const time = allDay ? '' : new Date(s.dateTime).toLocaleTimeString('nl-BE', {hour: '2-digit', minute: '2-digit'});
    let endDate = allDay ? addDays(en.date || s.date, -1) : ymd(new Date(en.dateTime || s.dateTime));
    if (!endDate || endDate < sd) endDate = sd;
    return {id: e.id, title: e.summary || '(zonder titel)', date: sd, endDate, time, allDay, place: e.location || '', link: HQ.u.safeUrl(e.htmlLink)};
  }).filter(e => e.date);
}

/* ---------- gedeelde helpers voor tabbladen ---------- */
const OPEN_ST = /^(open|bezig|wacht|te bevestigen|)$/i;
HQ.ceoTasks = function (filter) {
  const t = L.taken.st === 'ok' || (L.taken.data && L.taken.st === 'fout') ? L.taken.data : null;
  if (!t) return null;
  const projects = (L.projecten.data || []);
  const pmap = Object.fromEntries(projects.map(p => [p.id, p]));
  return t.map(x => Object.assign({}, x, {project: pmap[x.pid] || null, tab: pmap[x.pid] ? pmap[x.pid].tab : 'overig', open: OPEN_ST.test(x.status)}))
    .filter(x => !filter || filter(x));
};
HQ.ceoProjects = function (filter) {
  const p = L.projecten.st === 'ok' || (L.projecten.data && L.projecten.st === 'fout') ? L.projecten.data : null;
  return p ? p.filter(x => !filter || filter(x)) : null;
};
HQ.ceoUrl = () => {
  const s = HQ.S.settings || {};
  return s.ceoSheetId ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(s.ceoSheetId)}/edit` : '';
};
HQ.liveOn = key => L[key] && (L[key].st === 'ok' || (L[key].st === 'fout' && L[key].data));

const tFmt = ms => new Date(ms).toLocaleTimeString('nl-BE', {hour: '2-digit', minute: '2-digit'});
HQ.liveLine = function (key, label) {
  const x = L[key];
  if (!x || x.st === 'off') return '';
  if (x.st === 'laden') return `<p class="note" role="status">${esc(label)} laden…</p>`;
  if (x.st === 'ok') return `<p class="note">${esc(label)}: live, bijgewerkt om ${tFmt(x.at)} <button class="btn ghost sm" data-live-act="refresh" data-live="${key}">${HQ.icon('refresh')} Vernieuwen</button></p>`;
  const btn = x.act === 'allow' ? `<button class="btn sm" data-live-act="allow" data-live="${key}">Toestaan</button>`
    : x.act === 'retry' ? `<button class="btn sm" data-live-act="retry" data-live="${key}">Opnieuw proberen</button>` : '';
  return `<div class="err-box">${esc(x.msg)}${x.data && x.at ? ` <span class="note">(gegevens van ${tFmt(x.at)})</span>` : ''} ${btn}</div>`;
};

/* ---------- registreren van live bronnen ---------- */
function set(key, patch) { Object.assign(L[key], patch); HQ.emit('live', {key}); }
function inputs() {
  const s = HQ.S.settings || {}, live = s.live || {};
  const start = today();
  return {
    shop: live.shopify !== false ? {query: SHOP_Q} : null,
    taken: live.sheets !== false && s.ceoSheetId ? {spreadsheetId: s.ceoSheetId, range: 'Taken!A1:J300'} : null,
    projecten: live.sheets !== false && s.ceoSheetId ? {spreadsheetId: s.ceoSheetId, range: 'Projecten!A1:I80'} : null,
    cal: live.calendar !== false ? {startTime: start + 'T00:00:00', endTime: addDays(start, 20) + 'T23:59:59', orderBy: 'startTime', pageSize: 100} : null
  };
}
const TOOLS = {shop: 'graphql_query', taken: 'get_values', projecten: 'get_values', cal: 'list_events'};
const PARSE = {shop: parseShop, taken: parseTaken, projecten: parseProjecten, cal: parseCal};
const EVERY = {shop: 10 * 60e3, taken: 5 * 60e3, projecten: 10 * 60e3, cal: 10 * 60e3};
const curInput = {};

function onData(key, result) {
  try {
    const data = PARSE[key](result && result.payload !== undefined ? result.payload : result);
    set(key, {st: 'ok', data, at: (result && result.cache && result.cache.storedAt) || Date.now(), msg: '', code: '', act: ''});
  } catch (e) {
    console.error(e);
    set(key, {st: 'fout', msg: 'De gegevens van ' + SERVERS[key] + ' hadden een onverwachte vorm.', code: 'parse', act: 'retry'});
  }
}
function onError(key, err) {
  const i = errInfo(err, SERVERS[key]);
  if (i.authz) set(key, {st: 'fout', data: null, at: 0, msg: i.msg, code: i.code, act: i.act});
  else set(key, {st: 'fout', msg: i.msg, code: i.code, act: i.act});
}
function register() {
  if (!L.mcp) return;
  const inp = inputs();
  const nsig = JSON.stringify(inp);
  if (nsig === sig) return;
  sig = nsig;
  for (const key of Object.keys(TOOLS)) {
    if (watches[key]) { try { watches[key](); } catch (e) { /* niets */ } watches[key] = null; }
    curInput[key] = inp[key];
    if (!inp[key]) { L[key] = blank(); continue; }
    if (L[key].st !== 'ok') L[key].st = 'laden';
    watches[key] = L.mcp.watchTool(SERVERS[key], TOOLS[key], inp[key], ev => {
      if (ev.type === 'data') onData(key, ev.result);
      else onError(key, ev.error);
    }, {refetchInterval: EVERY[key], cache: {staleTime: 60e3, gcTime: 24 * 3600e3}});
  }
  HQ.emit('live', {});
}
async function callOnce(key) {
  if (!L.mcp || !curInput[key]) return;
  set(key, {st: L[key].data ? L[key].st : 'laden'});
  try {
    const r = await L.mcp.callTool(SERVERS[key], TOOLS[key], curInput[key], {cache: {refresh: true, staleTime: 60e3, gcTime: 24 * 3600e3}});
    onData(key, r);
  } catch (e) { onError(key, e); }
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-live-act]');
  if (!b) return;
  const key = b.dataset.live, act = b.dataset.liveAct;
  if (key === 'weather') { weather(true); return; }
  if (act === 'refresh' && L.mcp) {
    const srv = SERVERS[key];
    L.mcp.invalidate(srv, TOOLS[key]).catch(() => callOnce(key));
    HQ.toast(srv + ' wordt vernieuwd.');
  } else callOnce(key);
});

/* ---------- het weer (alleen buiten Claude, de Claude-versie mag niet zelf op het internet) ---------- */
const WMO = c => c === 0 ? 'Helder' : c <= 2 ? 'Licht bewolkt' : c === 3 ? 'Bewolkt' : c <= 48 ? 'Mist' : c <= 57 ? 'Motregen'
  : c <= 67 ? 'Regen' : c <= 77 ? 'Sneeuw' : c <= 82 ? 'Buien' : c <= 86 ? 'Sneeuwbuien' : 'Onweer';
HQ.wmo = WMO;
async function weather(force) {
  if (HQ.IN_CLAUDE) { L.weather = blank(); return; }
  const s = HQ.S.settings || {};
  if (!isFinite(s.lat) || !isFinite(s.lng)) return;
  const key = `hq.weer.${(+s.lat).toFixed(2)},${(+s.lng).toFixed(2)}`;
  const cached = HQ.lsGet(key);
  if (!force && cached && Date.now() - cached.at < 30 * 60e3) { L.weather = {st: 'ok', data: cached.data, at: cached.at, msg: '', code: '', act: ''}; HQ.emit('live', {key: 'weather'}); return; }
  if (!navigator.onLine && cached) { L.weather = {st: 'ok', data: cached.data, at: cached.at}; HQ.emit('live', {key: 'weather'}); return; }
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${(+s.lat).toFixed(3)}&longitude=${(+s.lng).toFixed(3)}&current=temperature_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Europe%2FBrussels&forecast_days=4`;
    const r = await fetch(u);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const data = {
      now: {t: j.current.temperature_2m, code: j.current.weather_code, wind: j.current.wind_speed_10m},
      days: j.daily.time.map((d, i) => ({d, code: j.daily.weather_code[i], max: j.daily.temperature_2m_max[i], min: j.daily.temperature_2m_min[i], rain: j.daily.precipitation_probability_max[i]}))
    };
    HQ.lsSet(key, {at: Date.now(), data});
    L.weather = {st: 'ok', data, at: Date.now(), msg: '', code: '', act: ''};
  } catch (e) {
    L.weather = cached ? {st: 'ok', data: cached.data, at: cached.at} : {st: 'fout', data: null, msg: 'Het weer kon niet laden.', act: 'retry', code: ''};
  }
  HQ.emit('live', {key: 'weather'});
}

HQ.liveInit = async function () {
  weather();
  if (!HQ.IN_CLAUDE) return;
  let mcp = null;
  try { mcp = await window.claude.use('mcp'); } catch (e) { mcp = null; }
  L.mcp = mcp;
  L.ready = true;
  if (!mcp) { HQ.emit('live', {}); return; }
  register();
  HQ.on('change', ({doc}) => { if (doc === 'settings') register(); });
};
HQ.on('change', ({doc}) => { if (doc === 'settings' && !HQ.IN_CLAUDE) weather(); });
})();

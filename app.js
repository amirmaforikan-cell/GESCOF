/* GESCOF – Gestion légère de restaurant
 * Application 100 % navigateur : les données sont stockées dans le localStorage.
 * Pensez à faire des sauvegardes régulières (Paramètres > Exporter).
 */
'use strict';

const STORAGE_KEY = 'gescof-data-v1';
const PAYMENTS = ['Espèces', 'Mobile Money', 'Carte bancaire', 'Autre'];
const EXPENSE_CATS = ['Achats marchandises', 'Salaires', 'Loyer', 'Électricité / Eau', 'Gaz / Charbon', 'Transport', 'Entretien', 'Autre'];

/* ================= Utilitaires ================= */
const $ = (sel) => document.querySelector(sel);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sum = (arr, fn) => arr.reduce((s, x) => s + (fn(x) || 0), 0);
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : 0; };
const money = (n) => Math.round(n || 0).toLocaleString('fr-FR') + ' ' + db.settings.currency;
const qtyFmt = (n) => (Math.round(n * 100) / 100).toLocaleString('fr-FR');
const localDate = (d) => { d = new Date(d); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const today = () => localDate(new Date());
const timeFmt = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const dateTimeFmt = (iso) => new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const dateFmt = (d) => new Date(d + 'T00:00:00').toLocaleDateString('fr-FR');

function defaults() {
  const stock = [
    { id: uid(), name: 'Eau minérale 1,5 L', unit: 'bouteille', qty: 48, min: 12 },
    { id: uid(), name: 'Soda 33 cl', unit: 'bouteille', qty: 48, min: 12 },
    { id: uid(), name: 'Bière 65 cl', unit: 'bouteille', qty: 36, min: 12 },
    { id: uid(), name: 'Riz', unit: 'kg', qty: 25, min: 5 },
    { id: uid(), name: 'Poulet', unit: 'pièce', qty: 10, min: 3 },
  ];
  const m = (name, category, price, stockIdx, stockQty) => ({
    id: uid(), name, category, price, available: true,
    stockId: stockIdx != null ? stock[stockIdx].id : '', stockQty: stockQty || 0,
  });
  return {
    settings: { name: 'Mon Restaurant', address: '', phone: '', currency: 'FCFA', footer: 'Merci de votre visite !' },
    menu: [
      m('Riz au gras', 'Plats', 1500, 3, 0.2),
      m('Pâte rouge + poulet', 'Plats', 2500, 4, 0.25),
      m('Amiwo + poulet', 'Plats', 2500, 4, 0.25),
      m('Poisson braisé + alloco', 'Plats', 3500),
      m('Attiéké poisson', 'Plats', 2500),
      m('Igname pilée sauce arachide', 'Plats', 2000),
      m('Salade composée', 'Entrées', 1000),
      m('Eau minérale', 'Boissons', 500, 0, 1),
      m('Soda', 'Boissons', 600, 1, 1),
      m('Bière', 'Boissons', 800, 2, 1),
      m('Jus de bissap', 'Boissons', 500),
      m('Salade de fruits', 'Desserts', 700),
    ],
    tables: ['Table 1', 'Table 2', 'Table 3', 'Table 4', 'Table 5', 'Table 6', 'Terrasse 1', 'Terrasse 2'].map((name) => ({ id: uid(), name })),
    orders: [],
    stock,
    expenses: [],
    seq: 1,
  };
}

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (d && Array.isArray(d.menu)) {
      const base = defaults();
      return { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) } };
    }
  } catch (e) { /* stockage indisponible ou corrompu */ }
  return defaults();
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); }
  catch (e) { if (!sync.on) toast('Impossible d\'enregistrer les données dans ce navigateur', true); }
  if (sync.on) scheduleSync();
}

let db = load();
let view = 'dashboard';
try { view = localStorage.getItem('gescof-view') || 'dashboard'; } catch (e) { /* ignore */ }

/* ================= Synchronisation multi-appareils =================
 * Actif uniquement quand l'application est servie par server.js.
 * Chaque appareil garde une copie locale (utilisable hors connexion) et
 * envoie/reçoit les modifications enregistrement par enregistrement.
 * L'empreinte de chaque enregistrement tel que connu du serveur est gardée
 * dans sync.snap pour détecter ce qui a changé localement.
 */
const SYNC_KEY = 'gescof-sync-v1';
const SYNC_COLS = ['menu', 'tables', 'orders', 'stock', 'expenses'];
const POLL_MS = 3000;
const sync = { on: false, ready: false, online: false, needCode: false, rev: 0, serverId: '', snap: null,
  busy: null, again: false, timer: null, pendingBatch: null, renderPending: false };
let accessCode = '';
try { accessCode = localStorage.getItem('gescof-code') || ''; } catch (e) { /* ignore */ }

const clone = (x) => JSON.parse(JSON.stringify(x));
const round3 = (n) => Math.round(n * 1000) / 1000;
const onum = (o) => (o && o.number) || '…';

function fingerprint(obj) {
  const s = JSON.stringify(obj);
  let x = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); }
  return (x >>> 0).toString(36) + '.' + s.length.toString(36);
}
function emptySnap() { const s = { settings: '', qty: {} }; SYNC_COLS.forEach((c) => { s[c] = {}; }); return s; }
function emptyDb() { const d = defaults(); SYNC_COLS.forEach((c) => { d[c] = []; }); return d; }
function setSnap(col, rec) { sync.snap[col][rec.id] = fingerprint(rec); if (col === 'stock') sync.snap.qty[rec.id] = num(rec.qty); }
function dropSnap(col, id) { delete sync.snap[col][id]; if (col === 'stock') delete sync.snap.qty[id]; }

function persistLocal() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); } catch (e) { /* les données sont sur le serveur */ }
  try { localStorage.setItem(SYNC_KEY, JSON.stringify({ rev: sync.rev, serverId: sync.serverId, snap: sync.snap })); } catch (e) { /* ignore */ }
}

function collectChanges() {
  const s = sync.snap, out = [];
  if (fingerprint(db.settings) !== s.settings) out.push({ col: 'settings', id: 'main', rec: clone(db.settings) });
  SYNC_COLS.forEach((c) => {
    const seen = new Set();
    db[c].forEach((r) => {
      seen.add(r.id);
      if (s[c][r.id] === fingerprint(r)) return;
      const ch = { col: c, id: r.id, rec: clone(r) };
      if (c === 'stock') ch.delta = round3(num(r.qty) - (s.qty[r.id] || 0));
      out.push(ch);
    });
    Object.keys(s[c]).forEach((id) => { if (!seen.has(id)) out.push({ col: c, id, deleted: true }); });
  });
  return out;
}

/* Considère les changements envoyés comme connus du serveur. */
function markSent(changes) {
  changes.forEach((ch) => {
    if (ch.col === 'settings') sync.snap.settings = fingerprint(ch.rec);
    else if (ch.deleted) dropSnap(ch.col, ch.id);
    else setSnap(ch.col, ch.rec);
  });
}

/* Intègre les changements reçus du serveur sans écraser ce qui n'a pas encore été envoyé. */
function applyRemote(changes) {
  let touched = false;
  changes.forEach(({ col, id, rec }) => {
    if (col === 'settings') {
      if (fingerprint(db.settings) === sync.snap.settings) { db.settings = clone(rec); touched = true; sync.snap.settings = fingerprint(db.settings); }
      else sync.snap.settings = fingerprint(rec);
      return;
    }
    const list = db[col];
    if (!list) return;
    const idx = list.findIndex((r) => r.id === id);
    const local = idx >= 0 ? list[idx] : null;
    if (rec._deleted) {
      if (local) { list.splice(idx, 1); touched = true; }
      dropSnap(col, id);
      return;
    }
    const pending = local ? sync.snap[col][id] !== fingerprint(local) : id in sync.snap[col];
    if (!pending) {
      if (local) list[idx] = clone(rec); else list.push(clone(rec));
      setSnap(col, rec); touched = true;
      return;
    }
    if (local && col === 'stock') { local.qty = round3(num(rec.qty) + (num(local.qty) - (sync.snap.qty[id] || 0))); touched = true; }
    if (local && col === 'orders' && rec.number && !local.number) { local.number = rec.number; touched = true; }
    setSnap(col, rec);
  });
  return touched;
}

async function api(method, url, body) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url, {
      method, cache: 'no-store', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'X-Gescof-Code': accessCode },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || 'Erreur ' + r.status), { status: r.status });
    return data;
  } finally { clearTimeout(t); }
}

function scheduleSync() {
  clearTimeout(sync.timer);
  sync.timer = setTimeout(syncNow, 150);
}

function syncNow() {
  if (!sync.ready) return Promise.resolve();
  if (sync.busy) { sync.again = true; return sync.busy; }
  sync.busy = (async () => {
    do {
      sync.again = false;
      const changes = collectChanges();
      const prevSnap = changes.length ? clone(sync.snap) : null;
      let batchId = '';
      if (changes.length) {
        const key = fingerprint(changes);
        batchId = sync.pendingBatch && sync.pendingBatch.key === key ? sync.pendingBatch.id : uid();
        sync.pendingBatch = { key, id: batchId };
        markSent(changes);
      }
      try {
        const res = changes.length
          ? await api('POST', '/api/sync', { since: sync.rev, batchId, changes })
          : await api('GET', '/api/changes?since=' + sync.rev);
        sync.pendingBatch = null;
        if (res.serverId !== sync.serverId) { // serveur réinstallé ou données remplacées
          sync.serverId = ''; sync.ready = false;
          setTimeout(connect, 0);
          break;
        }
        const touched = applyRemote(res.changes);
        sync.rev = res.rev;
        setOnline(true);
        if (changes.length || res.changes.length) persistLocal();
        if (touched) afterRemote();
      } catch (e) {
        if (prevSnap) sync.snap = prevSnap;
        syncError(e);
        break;
      }
    } while (sync.again);
    sync.busy = null;
    updateSyncStatus();
  })();
  return sync.busy;
}

function syncError(e) {
  if (e.status === 401) { sync.ready = false; sync.needCode = true; updateSyncStatus(); askCode(e.message); return; }
  if (e.status === 429) toast(e.message, true);
  setOnline(false);
}

function setOnline(v) {
  if (sync.online !== v && sync.serverId) toast(v ? 'Connexion au serveur rétablie' : 'Serveur injoignable : les modifications seront envoyées au retour de la connexion', !v);
  sync.online = v;
  updateSyncStatus();
}

/* Après réception de modifications d'un autre appareil. */
function afterRemote() {
  if (cur.id) {
    const o = db.orders.find((x) => x.id === cur.id);
    if (!o || o.status !== 'open') { toast(`La commande #${onum(o || cur)} a été ${o && o.status === 'paid' ? 'encaissée' : 'fermée'} sur un autre appareil`); cur = newDraft(); }
    else if (!cur.number && o.number) cur.number = o.number;
  }
  const a = document.activeElement;
  if (a && $('#main').contains(a) && a.matches('input, textarea, select')) { sync.renderPending = true; return; }
  render();
}

function updateSyncStatus() {
  const el = $('#sync-status');
  if (!el) return;
  if (!sync.on) { el.innerHTML = '💾 Données sur cet appareil'; el.className = ''; return; }
  if (sync.needCode) { el.innerHTML = '<button data-action="ask-code">🔒 Code d\'accès requis</button>'; el.className = 'err'; return; }
  if (!sync.serverId) { el.textContent = '⏳ Connexion au serveur…'; el.className = 'warn'; return; }
  const pending = collectChanges().length;
  if (sync.online) { el.textContent = pending ? `🔄 Envoi de ${pending} modif.…` : '🟢 Synchronisé'; el.className = 'ok'; }
  else { el.textContent = `🟠 Hors ligne${pending ? ` · ${pending} modif. en attente` : ''}`; el.className = 'warn'; }
}

function askCode(msg) {
  if (!$('#modal').hidden && $('#codeform')) return;
  openModal(`<h2>🔒 Code d'accès</h2>
    <form id="codeform">
      <p class="muted small">Saisissez le code affiché dans la fenêtre du serveur GESCOF. Il ne sera demandé qu'une fois sur cet appareil.</p>
      ${msg && accessCode ? `<p class="small" style="color:var(--danger)">${esc(msg)}</p>` : ''}
      <label>Code<input name="code" inputmode="numeric" autocomplete="off" required></label>
      <div class="actions"><button class="btn primary">Valider</button></div>
    </form>`);
  $('#codeform').onsubmit = (e) => {
    e.preventDefault();
    accessCode = e.target.elements.code.value.trim();
    try { localStorage.setItem('gescof-code', accessCode); } catch (err) { /* ignore */ }
    sync.needCode = false;
    closeModal();
    if (sync.serverId) { sync.ready = true; syncNow(); } else connect();
  };
}

/* Première connexion d'un appareil (ou serveur réinitialisé). */
async function connect() {
  updateSyncStatus();
  try {
    let data = await api('GET', '/api/changes?since=0');
    if (!data.initialized) {
      // Serveur neuf : on lui envoie les données de cet appareil comme point de départ.
      try { data = await api('POST', '/api/init', { db }); }
      catch (e) { if (e.status !== 409) throw e; data = await api('GET', '/api/changes?since=0'); }
    }
    db = emptyDb();
    sync.snap = emptySnap();
    applyRemote(data.changes);
    sync.serverId = data.serverId;
    sync.rev = data.rev;
    sync.ready = true;
    cur = newDraft();
    persistLocal();
    setOnline(true);
    render();
  } catch (e) {
    syncError(e);
    if (e.status !== 401) setTimeout(connect, 5000);
  }
}

async function startSync() {
  if (!/^https?:$/.test(location.protocol)) { updateSyncStatus(); return; }
  try {
    const p = await api('GET', '/api/ping');
    if (p.app !== 'gescof') throw new Error();
  } catch (e) { updateSyncStatus(); return; } // simple hébergement de fichiers : mode local
  sync.on = true;
  let meta = {};
  try { meta = JSON.parse(localStorage.getItem(SYNC_KEY)) || {}; } catch (e) { /* ignore */ }
  setInterval(() => { if (!document.hidden) syncNow(); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
  document.addEventListener('focusout', () => setTimeout(() => {
    if (sync.renderPending && !(document.activeElement && $('#main').contains(document.activeElement) && document.activeElement.matches('input, textarea, select'))) {
      sync.renderPending = false; render();
    }
  }, 0));
  if (meta.serverId && meta.snap) {
    Object.assign(sync, { serverId: meta.serverId, rev: meta.rev || 0, snap: { ...emptySnap(), ...meta.snap }, ready: true });
    render();
    syncNow();
  } else {
    render();
    connect();
  }
}

/* ================= Helpers métier ================= */
const subtotal = (o) => sum(o.items, (i) => i.price * i.qty);
const orderTotal = (o) => Math.max(0, subtotal(o) - (o.discount || 0));
const tableName = (id) => (db.tables.find((t) => t.id === id) || {}).name || 'À emporter';
const stockItem = (id) => db.stock.find((s) => s.id === id);
const openOrders = () => db.orders.filter((o) => o.status === 'open');
const paidBetween = (from, to) => db.orders.filter((o) => o.status === 'paid' && localDate(o.paidAt) >= from && localDate(o.paidAt) <= to);
const expensesBetween = (from, to) => db.expenses.filter((x) => x.date >= from && x.date <= to);
const categories = () => [...new Set(db.menu.map((m) => m.category).filter(Boolean))];

function topItems(orders) {
  const map = {};
  orders.forEach((o) => o.items.forEach((i) => {
    const r = map[i.name] || (map[i.name] = { name: i.name, category: i.category || '', qty: 0, total: 0 });
    r.qty += i.qty; r.total += i.qty * i.price;
  }));
  return Object.values(map).sort((a, b) => b.qty - a.qty || b.total - a.total);
}

function groupBy(list, keyFn, valFn) {
  const map = {};
  list.forEach((x) => { const k = keyFn(x); map[k] = (map[k] || 0) + valFn(x); });
  return Object.entries(map).sort((a, b) => b[1] - a[1]);
}

function consumeStock(order) {
  order.items.forEach((i) => {
    const m = db.menu.find((x) => x.id === i.menuId);
    if (!m || !m.stockId || !m.stockQty) return;
    const s = stockItem(m.stockId);
    if (s) s.qty = Math.round((s.qty - m.stockQty * i.qty) * 1000) / 1000;
  });
}

/* ================= UI générique ================= */
let toastTimer;
function toast(msg, err) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 2600);
}

function openModal(html) {
  $('#modal-body').innerHTML = html;
  $('#modal').hidden = false;
  const f = $('#modal-body').querySelector('input:not([type=checkbox]),select,textarea');
  if (f) f.focus();
}
function closeModal() { $('#modal').hidden = true; $('#modal-body').innerHTML = ''; }

function fieldHtml(f, value) {
  const v = value ?? f.default ?? '';
  const req = f.required ? 'required' : '';
  if (f.type === 'checkbox') {
    return `<label class="check"><input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
  }
  if (f.type === 'select') {
    return `<label>${esc(f.label)}<select name="${f.name}" ${req}>${f.options.map((o) => {
      const [val, txt] = Array.isArray(o) ? o : [o, o];
      return `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(txt)}</option>`;
    }).join('')}</select></label>`;
  }
  if (f.type === 'textarea') {
    return `<label>${esc(f.label)}<textarea name="${f.name}" rows="2">${esc(v)}</textarea></label>`;
  }
  const list = f.list ? `list="dl-${f.name}"` : '';
  const dl = f.list ? `<datalist id="dl-${f.name}">${f.list.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>` : '';
  const extra = f.type === 'number' ? `step="${f.step || 'any'}" min="${f.min ?? 0}"` : '';
  return `<label>${esc(f.label)}<input type="${f.type || 'text'}" name="${f.name}" value="${esc(v)}" ${req} ${list} ${extra} autocomplete="off">${dl}</label>`;
}

function formModal({ title, fields, values = {}, submit = 'Enregistrer', onSubmit }) {
  openModal(`<h2>${esc(title)}</h2><form id="mform">${fields.map((f) => fieldHtml(f, values[f.name])).join('')}
    <div class="actions"><button type="button" class="btn" data-action="close-modal">Annuler</button>
    <button class="btn primary">${esc(submit)}</button></div></form>`);
  const form = $('#mform');
  form.onsubmit = (e) => {
    e.preventDefault();
    const data = {};
    fields.forEach((f) => {
      const el = form.elements[f.name];
      data[f.name] = f.type === 'checkbox' ? el.checked : f.type === 'number' ? num(el.value) : el.value.trim();
    });
    if (onSubmit(data) === false) return;
    save(); closeModal(); render();
  };
}

function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function csv(rows) {
  const cell = (v) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
}

/* ================= Impression ================= */
function printHtml(body) {
  const frame = $('#print-frame');
  const doc = frame.contentDocument;
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><style>
    body{font-family:"Courier New",monospace;width:72mm;margin:0 auto;font-size:12px;color:#000}
    h1{font-size:16px;text-align:center;margin:4px 0}.c{text-align:center}
    table{width:100%;border-collapse:collapse}td{padding:2px 0;vertical-align:top}td.r{text-align:right;white-space:nowrap}
    hr{border:0;border-top:1px dashed #000;margin:6px 0}.t td{font-size:15px;font-weight:bold}.big{font-size:16px}
    @page{margin:4mm}</style></head><body>${body}</body></html>`);
  doc.close();
  setTimeout(() => { frame.contentWindow.focus(); frame.contentWindow.print(); }, 250);
}

function printReceipt(o) {
  const s = db.settings;
  const sub = subtotal(o);
  printHtml(`
    <h1>${esc(s.name)}</h1>
    ${s.address ? `<div class="c">${esc(s.address)}</div>` : ''}
    ${s.phone ? `<div class="c">Tél : ${esc(s.phone)}</div>` : ''}
    <hr><div>Ticket n° ${onum(o)}<br>${dateTimeFmt(o.paidAt || o.createdAt)}<br>${esc(tableName(o.tableId))}</div><hr>
    <table>${o.items.map((i) => `<tr><td>${i.qty} x ${esc(i.name)}</td><td class="r">${money(i.qty * i.price)}</td></tr>`).join('')}</table>
    <hr><table>
      ${o.discount ? `<tr><td>Sous-total</td><td class="r">${money(sub)}</td></tr><tr><td>Remise</td><td class="r">-${money(o.discount)}</td></tr>` : ''}
      <tr class="t"><td>TOTAL</td><td class="r">${money(orderTotal(o))}</td></tr>
      ${o.status === 'paid' ? `<tr><td>Paiement</td><td class="r">${esc(o.payment)}</td></tr>
        ${o.received ? `<tr><td>Reçu</td><td class="r">${money(o.received)}</td></tr><tr><td>Rendu</td><td class="r">${money(Math.max(0, o.received - orderTotal(o)))}</td></tr>` : ''}`
      : '<tr><td colspan="2" class="c">— NON PAYÉ —</td></tr>'}
    </table><hr>
    <div class="c">${esc(s.footer)}</div>`);
}

function printKitchen(o) {
  printHtml(`
    <h1>BON CUISINE</h1>
    <div class="c big">#${onum(o)} — ${esc(tableName(o.tableId))}</div>
    <div class="c">${timeFmt(o.updatedAt || o.createdAt)}</div><hr>
    <table>${o.items.map((i) => `<tr class="t"><td>${i.qty} x</td><td>${esc(i.name)}</td></tr>`).join('')}</table>
    ${o.note ? `<hr><div><b>Note :</b> ${esc(o.note)}</div>` : ''}`);
}

/* ================= Vues ================= */
const views = {};

/* ---------- Tableau de bord ---------- */
views.dashboard = () => {
  const t = today();
  const paid = paidBetween(t, t);
  const ca = sum(paid, orderTotal);
  const open = openOrders();
  const dep = sum(expensesBetween(t, t), (x) => x.amount);
  const low = db.stock.filter((s) => s.qty <= s.min);
  const days = [...Array(7)].map((_, i) => {
    const d = new Date(); d.setDate(d.getDate() - 6 + i);
    const k = localDate(d);
    return { label: d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }), v: sum(paidBetween(k, k), orderTotal) };
  });
  const max = Math.max(1, ...days.map((d) => d.v));
  const top = topItems(paid).slice(0, 5);
  const busy = new Set(open.map((o) => o.tableId));

  return `
  <header class="page-head"><h1>Tableau de bord</h1>
    <div class="tools"><span class="muted">${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
    <button class="btn primary" data-goto="pos">+ Nouvelle commande</button></div></header>
  <div class="cards">
    <div class="card kpi accent"><span>Chiffre d'affaires du jour</span><strong>${money(ca)}</strong></div>
    <div class="card kpi"><span>Commandes encaissées</span><strong>${paid.length}</strong></div>
    <div class="card kpi"><span>Commandes en cours</span><strong>${open.length}</strong></div>
    <div class="card kpi"><span>Panier moyen</span><strong>${money(paid.length ? ca / paid.length : 0)}</strong></div>
    <div class="card kpi"><span>Dépenses du jour</span><strong>${money(dep)}</strong></div>
    <div class="card kpi"><span>Tables occupées</span><strong>${db.tables.filter((x) => busy.has(x.id)).length} / ${db.tables.length}</strong></div>
  </div>
  <div class="two-col">
    <div class="card"><h2>Ventes des 7 derniers jours</h2>
      <div class="bars">${days.map((d) => `<div class="bar" title="${money(d.v)}"><b>${d.v ? Math.round(d.v / 1000) + 'k' : ''}</b><div style="height:${(d.v / max) * 100}%"></div><small>${esc(d.label)}</small></div>`).join('')}</div>
    </div>
    <div class="card"><h2>Plats les plus vendus aujourd'hui</h2>
      ${top.length ? `<table class="list"><tbody>${top.map((r) => `<tr><td>${esc(r.name)}</td><td class="num">${qtyFmt(r.qty)}</td><td class="num">${money(r.total)}</td></tr>`).join('')}</tbody></table>`
        : '<p class="empty">Aucune vente aujourd\'hui.</p>'}
    </div>
  </div>
  <div class="two-col">
    <div class="card"><h2>Commandes en cours</h2>
      ${open.length ? `<table class="list"><tbody>${open.map((o) => `<tr><td>#${onum(o)}</td><td>${esc(tableName(o.tableId))}</td><td class="muted">${timeFmt(o.createdAt)}</td><td class="num">${money(orderTotal(o))}</td><td class="act"><button class="btn sm" data-action="pos-resume" data-id="${o.id}">Ouvrir</button></td></tr>`).join('')}</tbody></table>`
        : '<p class="empty">Aucune commande en cours.</p>'}
    </div>
    <div class="card"><h2>Alertes stock</h2>
      ${low.length ? `<table class="list"><tbody>${low.map((s) => `<tr><td>${esc(s.name)}</td><td class="num">${qtyFmt(s.qty)} ${esc(s.unit)}</td><td class="num"><span class="badge ${s.qty <= 0 ? 'danger' : 'warn'}">${s.qty <= 0 ? 'Rupture' : 'Stock bas'}</span></td></tr>`).join('')}</tbody></table>`
        : '<p class="empty">Aucune alerte. ✅</p>'}
    </div>
  </div>`;
};

/* ---------- Caisse ---------- */
let cur = newDraft();
let posCat = 'Tous';
function newDraft(tableId = '') { return { id: null, number: null, tableId, items: [], note: '' }; }

views.pos = () => {
  const cats = ['Tous', ...categories()];
  if (!cats.includes(posCat)) posCat = 'Tous';
  const items = db.menu.filter((m) => posCat === 'Tous' || m.category === posCat);
  const open = openOrders();
  const sub = subtotal(cur);

  return `
  <header class="page-head"><h1>Caisse</h1>
    <div class="tools"><button class="btn" data-action="pos-new">+ Nouvelle commande</button></div></header>
  ${open.length ? `<div class="chips"><span class="muted small">En cours :</span>${open.map((o) =>
    `<button class="chip ${cur.id === o.id ? 'active' : ''}" data-action="pos-resume" data-id="${o.id}">#${onum(o)} · ${esc(tableName(o.tableId))} · ${money(orderTotal(o))}</button>`).join('')}</div>` : ''}
  <div class="pos">
    <section>
      <div class="tabs">${cats.map((c) => `<button class="tab ${c === posCat ? 'active' : ''}" data-action="pos-cat" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <div class="grid">${items.map((m) => {
        const s = m.stockId && stockItem(m.stockId);
        const out = s && s.qty < (m.stockQty || 0);
        const disabled = !m.available;
        return `<button class="item" data-action="pos-add" data-id="${m.id}" ${disabled ? 'disabled' : ''}>
          <span>${esc(m.name)}</span>
          ${disabled ? '<small>Indisponible</small>' : out ? '<small>⚠ Stock épuisé</small>' : ''}
          <strong>${money(m.price)}</strong></button>`;
      }).join('') || '<p class="empty">Aucun plat dans le menu. Ajoutez-en dans l\'onglet Menu.</p>'}</div>
    </section>
    <section class="card pos-ticket">
      <h2>${cur.id ? 'Commande #' + onum(cur) : 'Nouvelle commande'}</h2>
      <label>Table
        <select data-change="pos-table">
          <option value="">À emporter</option>
          ${db.tables.map((t) => {
            const other = open.find((o) => o.tableId === t.id && o.id !== cur.id);
            return `<option value="${t.id}" ${t.id === cur.tableId ? 'selected' : ''}>${esc(t.name)}${other ? ' (occupée #' + onum(other) + ')' : ''}</option>`;
          }).join('')}
        </select></label>
      <div class="lines">${cur.items.length ? cur.items.map((i, idx) => `
        <div class="line">
          <div class="name">${esc(i.name)}<small>${money(i.price)}</small></div>
          <div class="qty"><button data-action="pos-qty" data-idx="${idx}" data-d="-1" aria-label="Moins">−</button><span>${i.qty}</span><button data-action="pos-qty" data-idx="${idx}" data-d="1" aria-label="Plus">+</button></div>
          <div class="sub">${money(i.price * i.qty)}</div>
        </div>`).join('') : '<p class="empty">Touchez un plat pour l\'ajouter.</p>'}
      </div>
      <label>Note pour la cuisine<textarea rows="2" data-change="pos-note" placeholder="Ex. : sans piment, bien cuit…">${esc(cur.note)}</textarea></label>
      <div class="total-row"><span>Total</span><strong>${money(sub)}</strong></div>
      <div class="btn-row">
        <button class="btn" data-action="pos-save" ${cur.items.length ? '' : 'disabled'}>💾 Enregistrer</button>
        <button class="btn primary" data-action="pos-pay" ${cur.items.length ? '' : 'disabled'}>💰 Encaisser</button>
        <button class="btn" data-action="pos-kitchen" ${cur.items.length ? '' : 'disabled'}>🍳 Bon cuisine</button>
        <button class="btn danger" data-action="pos-cancel" ${cur.items.length || cur.id ? '' : 'disabled'}>${cur.id ? 'Annuler cmd' : 'Vider'}</button>
      </div>
    </section>
  </div>`;
};

function persistDraft() {
  const now = new Date().toISOString();
  let o = cur.id && db.orders.find((x) => x.id === cur.id);
  if (o) {
    Object.assign(o, { tableId: cur.tableId, items: cur.items.map((i) => ({ ...i })), note: cur.note, updatedAt: now });
  } else {
    o = { id: uid(), number: sync.on ? null : db.seq++, tableId: cur.tableId, items: cur.items.map((i) => ({ ...i })), note: cur.note,
      status: 'open', discount: 0, createdAt: now, updatedAt: now };
    db.orders.push(o);
    cur.id = o.id; cur.number = o.number;
  }
  save();
  return o;
}

function resumeOrder(id) {
  const o = db.orders.find((x) => x.id === id);
  if (!o) return;
  cur = { id: o.id, number: o.number, tableId: o.tableId, items: o.items.map((i) => ({ ...i })), note: o.note || '' };
  view = 'pos';
  render();
}

function payModal(o) {
  const sub = subtotal(o);
  openModal(`<h2>Encaisser la commande #${onum(o)}</h2>
    <form id="payform">
      <div class="muted small" style="text-align:center">${esc(tableName(o.tableId))} · ${o.items.reduce((s, i) => s + i.qty, 0)} article(s)</div>
      <div class="big-amount" id="pay-total">${money(sub)}</div>
      <div class="row2">
        ${fieldHtml({ name: 'discount', label: `Remise (${db.settings.currency})`, type: 'number' }, o.discount || 0)}
        ${fieldHtml({ name: 'payment', label: 'Mode de paiement', type: 'select', options: PAYMENTS }, o.payment || PAYMENTS[0])}
      </div>
      ${fieldHtml({ name: 'received', label: 'Montant reçu du client (facultatif)', type: 'number' }, '')}
      <div class="pay-summary"><span>Monnaie à rendre</span><strong id="pay-change">—</strong></div>
      <label class="check"><input type="checkbox" name="print" checked> Imprimer le ticket de caisse</label>
      <div class="actions"><button type="button" class="btn" data-action="close-modal">Annuler</button><button class="btn primary">Valider le paiement</button></div>
    </form>`);
  const f = $('#payform');
  const calc = () => {
    const discount = Math.min(sub, Math.max(0, num(f.elements.discount.value)));
    const total = sub - discount;
    const received = num(f.elements.received.value);
    $('#pay-total').textContent = money(total);
    $('#pay-change').textContent = received ? (received >= total ? money(received - total) : 'Insuffisant') : '—';
    return { discount, total, received };
  };
  f.oninput = calc;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const { discount, total, received } = calc();
    if (received && received < total) { toast('Le montant reçu est inférieur au total', true); return; }
    // L'objet a pu être remplacé par une synchronisation pendant que la fenêtre était ouverte.
    const order = findById(db.orders, o.id) || o;
    if (order.status !== 'open') { closeModal(); toast(`La commande #${onum(order)} n'est plus en cours (déjà encaissée ou annulée)`, true); render(); return; }
    Object.assign(order, { discount, payment: f.elements.payment.value, received: received || 0, status: 'paid', paidAt: new Date().toISOString() });
    if (!sync.on) consumeStock(order); // avec le serveur, le stock est déduit côté serveur
    save();
    const print = f.elements.print.checked;
    closeModal();
    if (cur.id === order.id) cur = newDraft();
    render();
    if (sync.on) await syncNow();
    const fresh = findById(db.orders, order.id) || order;
    toast(`Commande #${onum(fresh)} encaissée : ${money(total)}`);
    if (print) printReceipt(fresh);
  };
}

/* ---------- Commandes ---------- */
let ordersDate = today();
let ordersStatus = 'all';
views.orders = () => {
  const list = db.orders
    .filter((o) => localDate(o.createdAt) === ordersDate || (o.paidAt && localDate(o.paidAt) === ordersDate))
    .filter((o) => ordersStatus === 'all' || o.status === ordersStatus)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const badge = { open: '<span class="badge warn">En cours</span>', paid: '<span class="badge ok">Payée</span>', cancelled: '<span class="badge neutral">Annulée</span>' };
  const totalPaid = sum(list.filter((o) => o.status === 'paid'), orderTotal);

  return `
  <header class="page-head"><h1>Commandes</h1>
    <div class="tools">
      <input type="date" value="${ordersDate}" data-change="orders-date">
      <select data-change="orders-status">
        ${[['all', 'Tous les statuts'], ['open', 'En cours'], ['paid', 'Payées'], ['cancelled', 'Annulées']].map(([v, t]) => `<option value="${v}" ${v === ordersStatus ? 'selected' : ''}>${t}</option>`).join('')}
      </select>
    </div></header>
  <div class="card table-wrap"><table class="list">
    <thead><tr><th>N°</th><th>Heure</th><th>Table</th><th>Articles</th><th>Statut</th><th>Paiement</th><th class="num">Total</th><th></th></tr></thead>
    <tbody>${list.map((o) => `<tr>
      <td><b>#${onum(o)}</b></td>
      <td>${timeFmt(o.createdAt)}</td>
      <td>${esc(tableName(o.tableId))}</td>
      <td class="small">${o.items.map((i) => `${i.qty}× ${esc(i.name)}`).join(', ')}</td>
      <td>${badge[o.status]}</td>
      <td>${esc(o.payment || '')}</td>
      <td class="num">${money(orderTotal(o))}</td>
      <td class="act">
        ${o.status === 'open' ? `<button class="btn sm" data-action="pos-resume" data-id="${o.id}">Reprendre</button><button class="btn sm primary" data-action="order-pay" data-id="${o.id}">Encaisser</button>` : ''}
        ${o.status !== 'cancelled' ? `<button class="btn sm" data-action="order-print" data-id="${o.id}" title="Imprimer le ticket">🖨</button>` : ''}
      </td></tr>`).join('') || '<tr><td colspan="8" class="empty">Aucune commande pour cette date.</td></tr>'}
    </tbody>
    ${list.length ? `<tfoot><tr><td colspan="6">Total encaissé</td><td class="num">${money(totalPaid)}</td><td></td></tr></tfoot>` : ''}
  </table></div>`;
};

/* ---------- Tables ---------- */
views.tables = () => {
  const open = openOrders();
  return `
  <header class="page-head"><h1>Tables</h1>
    <div class="tools"><button class="btn primary" data-action="table-add">+ Ajouter une table</button></div></header>
  <p class="muted small">Touchez une table pour prendre ou reprendre sa commande.</p>
  <div class="tables-grid">${db.tables.map((t) => {
    const o = open.find((x) => x.tableId === t.id);
    return `<div class="table-card ${o ? 'busy' : ''}" data-action="table-open" data-id="${t.id}" role="button" tabindex="0">
      <h3>${esc(t.name)}</h3>
      <div class="meta">${o ? `Occupée · #${onum(o)} · depuis ${timeFmt(o.createdAt)}<br><b>${money(orderTotal(o))}</b>` : 'Libre'}</div>
      <div class="tools"><button class="btn sm" data-action="table-edit" data-id="${t.id}">Renommer</button><button class="btn sm danger" data-action="table-del" data-id="${t.id}">Suppr.</button></div>
    </div>`;
  }).join('') || '<p class="empty">Aucune table.</p>'}</div>`;
};

/* ---------- Menu ---------- */
views.menu = () => {
  const cats = categories();
  const rows = (cat) => db.menu.filter((m) => m.category === cat);
  const stockLabel = (m) => {
    const s = m.stockId && stockItem(m.stockId);
    return s ? `${qtyFmt(m.stockQty)} ${esc(s.unit)} de ${esc(s.name)}` : '<span class="muted">—</span>';
  };
  return `
  <header class="page-head"><h1>Menu</h1>
    <div class="tools"><button class="btn primary" data-action="menu-add">+ Ajouter un plat</button></div></header>
  ${cats.map((c) => `
    <h2 style="margin-top:18px">${esc(c)} <span class="muted small">(${rows(c).length})</span></h2>
    <div class="card table-wrap"><table class="list">
      <thead><tr><th>Plat</th><th class="num">Prix</th><th>Disponible</th><th>Déduit du stock</th><th></th></tr></thead>
      <tbody>${rows(c).map((m) => `<tr>
        <td>${esc(m.name)}</td>
        <td class="num">${money(m.price)}</td>
        <td><label class="check" style="margin:0"><input type="checkbox" data-change="menu-toggle" data-id="${m.id}" ${m.available ? 'checked' : ''}> ${m.available ? 'Oui' : 'Non'}</label></td>
        <td class="small">${stockLabel(m)}</td>
        <td class="act"><button class="btn sm" data-action="menu-edit" data-id="${m.id}">Modifier</button><button class="btn sm danger" data-action="menu-del" data-id="${m.id}">Suppr.</button></td>
      </tr>`).join('')}</tbody></table></div>`).join('') || '<p class="empty card">Le menu est vide.</p>'}`;
};

function menuForm(m) {
  formModal({
    title: m ? 'Modifier le plat' : 'Nouveau plat',
    values: m || { available: true, category: posCat !== 'Tous' ? posCat : '' },
    fields: [
      { name: 'name', label: 'Nom du plat', required: true },
      { name: 'category', label: 'Catégorie', required: true, list: [...new Set(['Entrées', 'Plats', 'Boissons', 'Desserts', ...categories()])] },
      { name: 'price', label: `Prix de vente (${db.settings.currency})`, type: 'number', required: true },
      { name: 'available', label: 'Disponible à la vente', type: 'checkbox' },
      { name: 'stockId', label: 'Article de stock à déduire à chaque vente (facultatif)', type: 'select', options: [['', '— Aucun —'], ...db.stock.map((s) => [s.id, `${s.name} (${s.unit})`])] },
      { name: 'stockQty', label: 'Quantité déduite par portion', type: 'number', default: 1 },
    ],
    onSubmit: (d) => {
      if (!d.name) return false;
      if (m) Object.assign(m, d); else db.menu.push({ id: uid(), ...d });
      toast(m ? 'Plat modifié' : 'Plat ajouté');
    },
  });
}

/* ---------- Stock ---------- */
views.stock = () => `
  <header class="page-head"><h1>Stock</h1>
    <div class="tools"><button class="btn primary" data-action="stock-add">+ Nouvel article</button></div></header>
  <div class="card table-wrap"><table class="list">
    <thead><tr><th>Article</th><th class="num">Quantité</th><th class="num">Seuil d'alerte</th><th>État</th><th></th></tr></thead>
    <tbody>${db.stock.map((s) => {
      const state = s.qty <= 0 ? '<span class="badge danger">Rupture</span>' : s.qty <= s.min ? '<span class="badge warn">Stock bas</span>' : '<span class="badge ok">OK</span>';
      return `<tr>
        <td>${esc(s.name)}</td>
        <td class="num"><b>${qtyFmt(s.qty)}</b> ${esc(s.unit)}</td>
        <td class="num">${qtyFmt(s.min)} ${esc(s.unit)}</td>
        <td>${state}</td>
        <td class="act">
          <button class="btn sm" data-action="stock-in" data-id="${s.id}">+ Entrée</button>
          <button class="btn sm" data-action="stock-out" data-id="${s.id}">− Sortie</button>
          <button class="btn sm" data-action="stock-edit" data-id="${s.id}">Modifier</button>
          <button class="btn sm danger" data-action="stock-del" data-id="${s.id}">Suppr.</button>
        </td></tr>`;
    }).join('') || '<tr><td colspan="5" class="empty">Aucun article en stock.</td></tr>'}</tbody>
  </table></div>
  <p class="muted small">Astuce : liez un plat à un article de stock (onglet Menu) pour que la quantité diminue automatiquement à chaque vente.</p>`;

/* ---------- Dépenses ---------- */
let expMonth = today().slice(0, 7);
views.expenses = () => {
  const list = db.expenses.filter((x) => x.date.startsWith(expMonth)).sort((a, b) => b.date.localeCompare(a.date));
  const byCat = groupBy(list, (x) => x.category, (x) => x.amount);
  return `
  <header class="page-head"><h1>Dépenses</h1>
    <div class="tools"><input type="month" value="${expMonth}" data-change="exp-month">
    <button class="btn primary" data-action="exp-add">+ Nouvelle dépense</button></div></header>
  <div class="cards">
    <div class="card kpi accent"><span>Total du mois</span><strong>${money(sum(list, (x) => x.amount))}</strong></div>
    ${byCat.slice(0, 4).map(([c, v]) => `<div class="card kpi"><span>${esc(c)}</span><strong>${money(v)}</strong></div>`).join('')}
  </div>
  <div class="card table-wrap"><table class="list">
    <thead><tr><th>Date</th><th>Libellé</th><th>Catégorie</th><th class="num">Montant</th><th></th></tr></thead>
    <tbody>${list.map((x) => `<tr>
      <td>${dateFmt(x.date)}</td><td>${esc(x.label)}</td><td>${esc(x.category)}</td><td class="num">${money(x.amount)}</td>
      <td class="act"><button class="btn sm" data-action="exp-edit" data-id="${x.id}">Modifier</button><button class="btn sm danger" data-action="exp-del" data-id="${x.id}">Suppr.</button></td>
    </tr>`).join('') || '<tr><td colspan="5" class="empty">Aucune dépense ce mois-ci.</td></tr>'}</tbody>
  </table></div>`;
};

function expenseForm(x, preset) {
  formModal({
    title: x ? 'Modifier la dépense' : 'Nouvelle dépense',
    values: x || { date: today(), category: EXPENSE_CATS[0], ...preset },
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true },
      { name: 'label', label: 'Libellé', required: true },
      { name: 'category', label: 'Catégorie', required: true, list: [...new Set([...EXPENSE_CATS, ...db.expenses.map((e) => e.category)])] },
      { name: 'amount', label: `Montant (${db.settings.currency})`, type: 'number', required: true },
    ],
    onSubmit: (d) => {
      if (!d.amount) { toast('Indiquez un montant', true); return false; }
      if (x) Object.assign(x, d); else db.expenses.push({ id: uid(), ...d });
      toast('Dépense enregistrée');
    },
  });
}

/* ---------- Rapports ---------- */
let repFrom = today().slice(0, 8) + '01';
let repTo = today();
views.reports = () => {
  const paid = paidBetween(repFrom, repTo);
  const ca = sum(paid, orderTotal);
  const remises = sum(paid, (o) => o.discount || 0);
  const exp = expensesBetween(repFrom, repTo);
  const dep = sum(exp, (x) => x.amount);
  const top = topItems(paid);
  const byPay = groupBy(paid, (o) => o.payment || 'Autre', orderTotal);
  const byCat = groupBy(paid.flatMap((o) => o.items), (i) => i.category || 'Sans catégorie', (i) => i.qty * i.price);
  const cancelled = db.orders.filter((o) => o.status === 'cancelled' && localDate(o.createdAt) >= repFrom && localDate(o.createdAt) <= repTo).length;
  const result = ca - dep;

  return `
  <header class="page-head"><h1>Rapports</h1>
    <div class="tools">
      Du <input type="date" value="${repFrom}" data-change="rep-from"> au <input type="date" value="${repTo}" data-change="rep-to">
      <button class="btn" data-action="rep-period" data-p="today">Aujourd'hui</button>
      <button class="btn" data-action="rep-period" data-p="month">Ce mois</button>
      <button class="btn" data-action="rep-csv">⬇ Export CSV</button>
    </div></header>
  <div class="cards">
    <div class="card kpi accent"><span>Chiffre d'affaires</span><strong>${money(ca)}</strong></div>
    <div class="card kpi"><span>Dépenses</span><strong>${money(dep)}</strong></div>
    <div class="card kpi"><span>Résultat (CA − dépenses)</span><strong style="color:${result >= 0 ? 'var(--ok)' : 'var(--danger)'}">${money(result)}</strong></div>
    <div class="card kpi"><span>Commandes encaissées</span><strong>${paid.length}</strong></div>
    <div class="card kpi"><span>Panier moyen</span><strong>${money(paid.length ? ca / paid.length : 0)}</strong></div>
    <div class="card kpi"><span>Remises accordées</span><strong>${money(remises)}</strong></div>
  </div>
  <div class="two-col">
    <div class="card"><h2>Par mode de paiement</h2>
      ${byPay.length ? `<table class="list"><tbody>${byPay.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${money(v)}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">Aucune vente.</p>'}
    </div>
    <div class="card"><h2>Par catégorie <span class="muted small">(hors remises)</span></h2>
      ${byCat.length ? `<table class="list"><tbody>${byCat.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${money(v)}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">Aucune vente.</p>'}
    </div>
  </div>
  <div class="card table-wrap"><h2>Ventes par plat</h2>
    <table class="list"><thead><tr><th>Plat</th><th>Catégorie</th><th class="num">Quantité</th><th class="num">Montant</th></tr></thead>
    <tbody>${top.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.category)}</td><td class="num">${qtyFmt(r.qty)}</td><td class="num">${money(r.total)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">Aucune vente sur la période.</td></tr>'}</tbody></table>
  </div>
  ${cancelled ? `<p class="muted small">${cancelled} commande(s) annulée(s) sur la période.</p>` : ''}`;
};

/* ---------- Paramètres ---------- */
views.settings = () => {
  const s = db.settings;
  return `
  <header class="page-head"><h1>Paramètres</h1></header>
  <div class="two-col">
    <form class="card" id="settings-form"><h2>Restaurant</h2>
      ${fieldHtml({ name: 'name', label: 'Nom du restaurant', required: true }, s.name)}
      ${fieldHtml({ name: 'address', label: 'Adresse' }, s.address)}
      ${fieldHtml({ name: 'phone', label: 'Téléphone' }, s.phone)}
      ${fieldHtml({ name: 'currency', label: 'Devise', required: true }, s.currency)}
      ${fieldHtml({ name: 'footer', label: 'Message en bas du ticket' }, s.footer)}
      <button class="btn primary">Enregistrer</button>
    </form>
    <div class="card"><h2>Sauvegarde des données</h2>
      <p class="muted small">Les données sont enregistrées uniquement dans ce navigateur, sur cet appareil.
      Exportez régulièrement une sauvegarde (par ex. chaque soir) et conservez-la en lieu sûr (clé USB, e-mail…).</p>
      <p><button class="btn primary" data-action="backup">⬇ Exporter une sauvegarde</button></p>
      <p><label class="btn" style="display:inline-block;color:var(--text);margin:0">⬆ Restaurer une sauvegarde
        <input type="file" accept=".json,application/json" data-change="restore" hidden></label></p>
      <hr style="border:0;border-top:1px solid var(--line);margin:18px 0">
      <h2>Zone sensible</h2>
      <p class="muted small">Efface toutes les commandes, dépenses, le menu et le stock.</p>
      <button class="btn danger" data-action="reset">Tout réinitialiser</button>
    </div>
  </div>`;
};

/* ================= Actions ================= */
const findById = (list, id) => list.find((x) => x.id === id);

const actions = {
  'close-modal': closeModal,

  /* Caisse */
  'pos-new': () => { cur = newDraft(); view = 'pos'; render(); },
  'pos-resume': (d) => resumeOrder(d.id),
  'pos-cat': (d) => { posCat = d.cat; render(); },
  'pos-add': (d) => {
    const m = findById(db.menu, d.id);
    if (!m) return;
    const line = cur.items.find((i) => i.menuId === m.id && i.price === m.price);
    if (line) line.qty++;
    else cur.items.push({ menuId: m.id, name: m.name, category: m.category, price: m.price, qty: 1 });
    render();
  },
  'pos-qty': (d) => {
    const i = cur.items[+d.idx];
    if (!i) return;
    i.qty += +d.d;
    if (i.qty <= 0) cur.items.splice(+d.idx, 1);
    render();
  },
  'ask-code': () => askCode(),
  'pos-save': async () => {
    const o = persistDraft();
    cur = newDraft();
    render();
    if (sync.on) await syncNow();
    toast(`Commande #${onum(findById(db.orders, o.id) || o)} enregistrée`);
  },
  'pos-kitchen': async () => {
    const o = persistDraft();
    render();
    if (sync.on) await syncNow();
    printKitchen(findById(db.orders, o.id) || o);
  },
  'pos-pay': () => { const o = persistDraft(); render(); payModal(o); },
  'pos-cancel': () => {
    if (cur.id) {
      if (!confirm(`Annuler la commande #${onum(cur)} ?`)) return;
      const o = findById(db.orders, cur.id);
      if (o) { o.status = 'cancelled'; o.updatedAt = new Date().toISOString(); }
      save();
      toast('Commande annulée');
    }
    cur = newDraft();
    render();
  },

  /* Commandes */
  'order-pay': (d) => { const o = findById(db.orders, d.id); if (o) payModal(o); },
  'order-print': (d) => { const o = findById(db.orders, d.id); if (o) printReceipt(o); },

  /* Tables */
  'table-open': (d) => {
    const o = openOrders().find((x) => x.tableId === d.id);
    if (o) resumeOrder(o.id);
    else { cur = newDraft(d.id); view = 'pos'; render(); }
  },
  'table-add': () => formModal({
    title: 'Nouvelle table', values: { name: 'Table ' + (db.tables.length + 1) },
    fields: [{ name: 'name', label: 'Nom de la table', required: true }],
    onSubmit: (v) => { db.tables.push({ id: uid(), name: v.name }); },
  }),
  'table-edit': (d) => {
    const t = findById(db.tables, d.id);
    formModal({ title: 'Renommer la table', values: t, fields: [{ name: 'name', label: 'Nom de la table', required: true }], onSubmit: (v) => { t.name = v.name; } });
  },
  'table-del': (d) => {
    if (openOrders().some((o) => o.tableId === d.id)) { toast('Cette table a une commande en cours', true); return; }
    const t = findById(db.tables, d.id);
    if (!confirm(`Supprimer « ${t.name} » ?`)) return;
    db.tables = db.tables.filter((x) => x.id !== d.id);
    save(); render();
  },

  /* Menu */
  'menu-add': () => menuForm(null),
  'menu-edit': (d) => menuForm(findById(db.menu, d.id)),
  'menu-del': (d) => {
    const m = findById(db.menu, d.id);
    if (!confirm(`Supprimer « ${m.name} » du menu ?`)) return;
    db.menu = db.menu.filter((x) => x.id !== d.id);
    save(); render();
  },

  /* Stock */
  'stock-add': () => stockForm(null),
  'stock-edit': (d) => stockForm(findById(db.stock, d.id)),
  'stock-in': (d) => {
    const s = findById(db.stock, d.id);
    formModal({
      title: `Entrée de stock – ${s.name}`, submit: 'Ajouter',
      fields: [
        { name: 'qty', label: `Quantité reçue (${s.unit})`, type: 'number', required: true },
        { name: 'cost', label: `Coût d'achat total (${db.settings.currency}) – facultatif, sera ajouté aux dépenses`, type: 'number' },
      ],
      onSubmit: (v) => {
        if (v.qty <= 0) { toast('Quantité invalide', true); return false; }
        s.qty = Math.round((s.qty + v.qty) * 1000) / 1000;
        if (v.cost > 0) db.expenses.push({ id: uid(), date: today(), label: `Achat ${s.name} (${qtyFmt(v.qty)} ${s.unit})`, category: 'Achats marchandises', amount: v.cost });
        toast('Stock mis à jour');
      },
    });
  },
  'stock-out': (d) => {
    const s = findById(db.stock, d.id);
    formModal({
      title: `Sortie de stock – ${s.name}`, submit: 'Retirer',
      fields: [{ name: 'qty', label: `Quantité retirée (${s.unit}) – perte, casse, consommation…`, type: 'number', required: true }],
      onSubmit: (v) => {
        if (v.qty <= 0) { toast('Quantité invalide', true); return false; }
        s.qty = Math.round((s.qty - v.qty) * 1000) / 1000;
        toast('Stock mis à jour');
      },
    });
  },
  'stock-del': (d) => {
    const s = findById(db.stock, d.id);
    if (!confirm(`Supprimer « ${s.name} » du stock ?`)) return;
    db.stock = db.stock.filter((x) => x.id !== d.id);
    db.menu.forEach((m) => { if (m.stockId === d.id) m.stockId = ''; });
    save(); render();
  },

  /* Dépenses */
  'exp-add': () => expenseForm(null),
  'exp-edit': (d) => expenseForm(findById(db.expenses, d.id)),
  'exp-del': (d) => {
    if (!confirm('Supprimer cette dépense ?')) return;
    db.expenses = db.expenses.filter((x) => x.id !== d.id);
    save(); render();
  },

  /* Rapports */
  'rep-period': (d) => {
    repTo = today();
    repFrom = d.p === 'today' ? today() : today().slice(0, 8) + '01';
    render();
  },
  'rep-csv': () => {
    const rows = [['N° commande', 'Date encaissement', 'Table', 'Plat', 'Catégorie', 'Quantité', 'Prix unitaire', 'Montant', 'Remise commande', 'Mode de paiement']];
    paidBetween(repFrom, repTo).forEach((o) => o.items.forEach((i, idx) => rows.push([
      o.number, dateTimeFmt(o.paidAt), tableName(o.tableId), i.name, i.category || '', i.qty, i.price, i.qty * i.price,
      idx === 0 ? (o.discount || 0) : '', o.payment,
    ])));
    rows.push([], ['Dépenses'], ['Date', 'Libellé', 'Catégorie', 'Montant']);
    expensesBetween(repFrom, repTo).forEach((x) => rows.push([dateFmt(x.date), x.label, x.category, x.amount]));
    download(`gescof-rapport-${repFrom}_${repTo}.csv`, csv(rows), 'text/csv;charset=utf-8');
  },

  /* Paramètres */
  backup: () => {
    download(`gescof-sauvegarde-${today()}.json`, JSON.stringify(db, null, 2), 'application/json');
    toast('Sauvegarde téléchargée');
  },
  reset: () => {
    if (!confirm(`Effacer TOUTES les données${sync.on ? ' sur TOUS les appareils connectés' : ''} ? Cette action est irréversible.`)) return;
    if (prompt('Tapez EFFACER pour confirmer') !== 'EFFACER') return;
    db = defaults(); cur = newDraft(); save(); render();
    toast('Données réinitialisées');
  },
};

function stockForm(s) {
  formModal({
    title: s ? 'Modifier l\'article' : 'Nouvel article de stock',
    values: s || { unit: 'pièce', min: 0 },
    fields: [
      { name: 'name', label: 'Nom de l\'article', required: true },
      { name: 'unit', label: 'Unité', required: true, list: ['pièce', 'bouteille', 'casier', 'kg', 'g', 'L', 'sac', 'paquet', 'boîte'] },
      { name: 'qty', label: 'Quantité en stock', type: 'number', required: true, min: -1e9 },
      { name: 'min', label: 'Seuil d\'alerte (stock bas)', type: 'number' },
    ],
    onSubmit: (d) => {
      if (s) Object.assign(s, d); else db.stock.push({ id: uid(), ...d });
      toast('Article enregistré');
    },
  });
}

const changes = {
  'pos-table': (el) => { cur.tableId = el.value; },
  'pos-note': (el) => { cur.note = el.value; },
  'orders-date': (el) => { ordersDate = el.value || today(); render(); },
  'orders-status': (el) => { ordersStatus = el.value; render(); },
  'menu-toggle': (el) => { const m = findById(db.menu, el.dataset.id); if (m) { m.available = el.checked; save(); render(); } },
  'exp-month': (el) => { expMonth = el.value || today().slice(0, 7); render(); },
  'rep-from': (el) => { repFrom = el.value || today(); render(); },
  'rep-to': (el) => { repTo = el.value || today(); render(); },
  'restore': (el) => {
    const file = el.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data || !Array.isArray(data.menu) || !Array.isArray(data.orders)) throw new Error('format');
        if (!confirm(`Remplacer toutes les données actuelles${sync.on ? ' (sur tous les appareils connectés)' : ''} par cette sauvegarde ?`)) return;
        const base = defaults();
        db = { ...base, ...data, settings: { ...base.settings, ...(data.settings || {}) } };
        cur = newDraft(); save(); render();
        toast('Sauvegarde restaurée');
      } catch (e) { toast('Fichier de sauvegarde invalide', true); }
    };
    reader.readAsText(file);
    el.value = '';
  },
};

/* ================= Rendu & événements ================= */
function render() {
  if (!views[view]) view = 'dashboard';
  try { localStorage.setItem('gescof-view', view); } catch (e) { /* ignore */ }
  $('#main').innerHTML = sync.on && !sync.serverId
    ? `<div class="card empty" style="margin-top:40px"><h2>⏳ Connexion au serveur GESCOF…</h2>
       <p>Récupération des données partagées. Vérifiez que l'ordinateur serveur est allumé et sur le même réseau Wi-Fi.</p></div>`
    : views[view]();
  updateSyncStatus();
  $('#resto-name').textContent = db.settings.name;
  document.title = `${db.settings.name} – GESCOF`;
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  const sf = $('#settings-form');
  if (sf) sf.onsubmit = (e) => {
    e.preventDefault();
    ['name', 'address', 'phone', 'currency', 'footer'].forEach((k) => { db.settings[k] = sf.elements[k].value.trim(); });
    save(); render(); toast('Paramètres enregistrés');
  };
}

document.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-view], [data-goto]');
  if (nav) { view = nav.dataset.view || nav.dataset.goto; if (view === 'pos' && nav.dataset.goto) cur = newDraft(); render(); return; }
  const a = e.target.closest('[data-action]');
  if (a && actions[a.dataset.action]) { e.stopPropagation(); actions[a.dataset.action](a.dataset, a); return; }
  if (e.target.id === 'modal') closeModal();
});

document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (el && changes[el.dataset.change]) changes[el.dataset.change](el);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
  if (e.key === 'Enter' && e.target.matches('.table-card')) e.target.click();
});

window.addEventListener('beforeunload', (e) => {
  if (cur.items.length && !cur.id) { e.preventDefault(); e.returnValue = ''; }
});

render();
startSync();

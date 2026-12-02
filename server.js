#!/usr/bin/env node
/* GESCOF – serveur de partage des données entre plusieurs appareils.
 *
 * Lancement :  node server.js            (port 8080)
 *              node server.js --port 3000
 *              node server.js --code 1234  (change le code d'accès)
 *
 * Aucune dépendance : seul Node.js (version 18 ou plus) est nécessaire.
 * Les données sont enregistrées dans le fichier data/gescof.json,
 * avec une copie automatique chaque jour dans data/sauvegardes/.
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

/* ---------- Configuration ---------- */
const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : undefined; };
const PORT = parseInt(arg('port') || process.env.PORT || '8080', 10);
const ROOT = __dirname;
const DATA_DIR = path.resolve(arg('data') || process.env.GESCOF_DATA || path.join(ROOT, 'data'));
const DATA_FILE = path.join(DATA_DIR, 'gescof.json');
const BACKUP_DIR = path.join(DATA_DIR, 'sauvegardes');
const BACKUPS_KEPT = 60;
const COLLECTIONS = ['settings', 'menu', 'tables', 'orders', 'stock', 'expenses'];
const STATIC = { '/': 'index.html', '/index.html': 'index.html', '/style.css': 'style.css', '/app.js': 'app.js' };
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8' };

/* ---------- Stockage ---------- */
function emptyState() {
  const cols = {};
  COLLECTIONS.forEach((c) => { cols[c] = {}; });
  return {
    serverId: crypto.randomBytes(8).toString('hex'),
    code: String(crypto.randomInt(100000, 1000000)),
    initialized: false, rev: 0, seq: 0, cols, batches: [],
  };
}

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    COLLECTIONS.forEach((c) => { s.cols[c] = s.cols[c] || {}; });
    s.batches = s.batches || [];
    return s;
  } catch (e) {
    if (e.code !== 'ENOENT') {
      console.error(`\n✖ Impossible de lire ${DATA_FILE} : ${e.message}`);
      console.error('  Le fichier est peut-être abîmé. Restaurez une copie depuis data/sauvegardes/ puis relancez.\n');
      process.exit(1);
    }
    return emptyState();
  }
}

fs.mkdirSync(BACKUP_DIR, { recursive: true });
const state = loadState();
if (arg('code')) {
  if (!/^\S{4,32}$/.test(arg('code'))) { console.error('Le code doit faire entre 4 et 32 caractères, sans espace.'); process.exit(1); }
  state.code = arg('code');
}

function persist() {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, DATA_FILE);
  dailyBackup();
}

function dailyBackup() {
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const file = path.join(BACKUP_DIR, `gescof-${day}.json`);
  // Une copie par jour, prise à la première écriture de la journée
  // (= l'état à la fin de la journée précédente).
  if (fs.existsSync(file)) return;
  try {
    fs.copyFileSync(DATA_FILE, file);
    const files = fs.readdirSync(BACKUP_DIR).filter((f) => /^gescof-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    files.slice(0, Math.max(0, files.length - BACKUPS_KEPT)).forEach((f) => fs.unlinkSync(path.join(BACKUP_DIR, f)));
  } catch (e) { console.error('Sauvegarde quotidienne impossible :', e.message); }
}

persist();

/* ---------- Logique de synchronisation ---------- */
const round = (n) => Math.round(n * 1000) / 1000;
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
const validId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 64;

function put(col, id, rec) {
  rec.id = id;
  rec._rev = ++state.rev;
  delete rec._deleted;
  state.cols[col][id] = rec;
}

/* Une commande qui passe à « payée » déduit le stock une seule fois, côté serveur,
 * même si deux appareils l'encaissent en même temps. */
function consumeStock(order) {
  (order.items || []).forEach((i) => {
    const m = state.cols.menu[i.menuId];
    if (!m || m._deleted || !m.stockId || !m.stockQty) return;
    const s = state.cols.stock[m.stockId];
    if (!s || s._deleted) return;
    put('stock', s.id, { ...s, qty: round(num(s.qty) - num(m.stockQty) * num(i.qty)) });
  });
}

function applyChange(ch) {
  if (!ch || !COLLECTIONS.includes(ch.col) || !validId(ch.id)) return;
  const existing = state.cols[ch.col][ch.id];
  const alive = existing && !existing._deleted ? existing : null;

  if (ch.deleted) {
    if (alive) state.cols[ch.col][ch.id] = { id: ch.id, _deleted: true, _rev: ++state.rev };
    return;
  }
  if (!ch.rec || typeof ch.rec !== 'object' || Array.isArray(ch.rec)) return;
  const rec = { ...ch.rec };

  if (ch.col === 'stock') {
    // Les quantités sont transmises en écart (+/-) pour ne jamais écraser
    // une modification faite au même moment sur un autre appareil.
    rec.qty = alive ? round(num(alive.qty) + num(ch.delta)) : round(num(rec.qty));
  }

  if (ch.col === 'orders') {
    rec.number = (alive && alive.number) || (Number.isInteger(rec.number) && rec.number > 0 ? rec.number : ++state.seq);
    state.seq = Math.max(state.seq, rec.number);
    if (alive && alive.status === 'paid') {
      // Déjà encaissée ailleurs : on garde le premier encaissement.
      ['status', 'paidAt', 'payment', 'received', 'discount'].forEach((k) => { rec[k] = alive[k]; });
    }
    put('orders', ch.id, rec);
    if (rec.status === 'paid' && (!alive || alive.status !== 'paid')) consumeStock(rec);
    return;
  }

  put(ch.col, ch.id, rec);
}

function changesSince(since) {
  const out = [];
  COLLECTIONS.forEach((col) => {
    Object.values(state.cols[col]).forEach((rec) => {
      if (rec._rev > since && !(since === 0 && rec._deleted)) out.push({ col, id: rec.id, rec });
    });
  });
  return out.sort((a, b) => a.rec._rev - b.rec._rev);
}

function snapshotResponse(since) {
  return { serverId: state.serverId, initialized: state.initialized, rev: state.rev, changes: changesSince(since) };
}

/* ---------- Sécurité : code d'accès ---------- */
const failures = new Map(); // ip -> { count, until }
function checkCode(req, res) {
  const ip = req.socket.remoteAddress;
  const f = failures.get(ip);
  if (f && f.until > Date.now()) { send(res, 429, { error: 'Trop d\'essais. Réessayez dans une minute.' }); return false; }
  const given = String(req.headers['x-gescof-code'] || '');
  const a = Buffer.from(given), b = Buffer.from(state.code);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) { failures.delete(ip); return true; }
  const n = (f ? f.count : 0) + 1;
  failures.set(ip, { count: n, until: n >= 5 ? Date.now() + 60000 : 0 });
  send(res, 401, { error: 'Code d\'accès incorrect' });
  return false;
}

/* ---------- HTTP ---------- */
function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(data);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Requête trop volumineuse'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch (e) { reject(Object.assign(new Error('JSON invalide'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

async function handleApi(req, res, url) {
  if (url.pathname === '/api/ping') return send(res, 200, { ok: true, app: 'gescof', serverId: state.serverId });
  if (!checkCode(req, res)) return;

  if (req.method === 'GET' && url.pathname === '/api/changes') {
    return send(res, 200, snapshotResponse(Math.max(0, parseInt(url.searchParams.get('since'), 10) || 0)));
  }

  if (req.method === 'POST' && url.pathname === '/api/init') {
    const body = await readBody(req, 100 * 1024 * 1024);
    if (state.initialized) return send(res, 409, { error: 'Déjà initialisé' });
    const db = body.db || {};
    if (db.settings && typeof db.settings === 'object') applyChange({ col: 'settings', id: 'main', rec: db.settings });
    COLLECTIONS.filter((c) => c !== 'settings').forEach((col) => {
      (Array.isArray(db[col]) ? db[col] : []).forEach((rec) => {
        if (!rec || !validId(rec.id)) return;
        if (col === 'orders') {
          // Import tel quel : pas de nouvelle déduction de stock pour l'historique.
          const r = { ...rec };
          r.number = Number.isInteger(r.number) && r.number > 0 ? r.number : ++state.seq;
          state.seq = Math.max(state.seq, r.number);
          put('orders', rec.id, r);
        } else applyChange({ col, id: rec.id, rec, delta: rec.qty });
      });
    });
    state.seq = Math.max(state.seq, (parseInt(db.seq, 10) || 1) - 1);
    state.initialized = true;
    persist();
    console.log(`Données initialisées depuis un appareil (${Object.keys(state.cols.orders).length} commandes, ${Object.keys(state.cols.menu).length} plats).`);
    return send(res, 200, snapshotResponse(0));
  }

  if (req.method === 'POST' && url.pathname === '/api/sync') {
    const body = await readBody(req, 20 * 1024 * 1024);
    const since = Math.max(0, parseInt(body.since, 10) || 0);
    const batchId = String(body.batchId || '');
    const changes = Array.isArray(body.changes) ? body.changes : [];
    if (changes.length && !state.batches.includes(batchId)) {
      changes.forEach(applyChange);
      if (batchId) { state.batches.push(batchId); if (state.batches.length > 500) state.batches.splice(0, state.batches.length - 500); }
      state.initialized = true;
      persist();
    }
    return send(res, 200, snapshotResponse(since));
  }

  send(res, 404, { error: 'Introuvable' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    const file = STATIC[url.pathname];
    if (req.method !== 'GET' || !file) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Page introuvable'); }
    const content = fs.readFileSync(path.join(ROOT, file));
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)], 'Cache-Control': 'no-cache' });
    res.end(content);
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Erreur serveur' });
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`\n✖ Le port ${PORT} est déjà utilisé. GESCOF tourne peut-être déjà, ou lancez : node server.js --port 8081\n`);
  else console.error(e);
  process.exit(1);
});

server.listen(PORT, () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log('\n  🍽  GESCOF – serveur démarré\n');
  console.log(`  Sur cet ordinateur :      http://localhost:${PORT}`);
  ips.forEach((ip) => console.log(`  Sur les autres appareils : http://${ip}:${PORT}`));
  console.log(`\n  Code d'accès : ${state.code}`);
  console.log(`  Données : ${DATA_FILE}`);
  console.log('\n  Laissez cette fenêtre ouverte. Ctrl+C pour arrêter.\n');
});

const stop = () => { try { persist(); } catch (e) { /* ignore */ } process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

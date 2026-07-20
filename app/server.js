// Recall — Node/Express thin server.
//
// One process replaces the old nginx static host + Go sync store + Anki export.
//   - serves the client app (../app: index.html, fsrs.js, icons) verbatim
//   - GET /decks.json      assembled in memory from ../decks (no build step)
//   - GET /media/:file     served from each deck folder's media/
//   - POST /api/sync       owns state.json (last-write-wins, same protocol as the old Go store)
//   - GET /summary         live {due, streak, reviewedToday} for the iPhone widget
//
// Content (decks/) is read at startup. state.json is the single progress DB.
import express from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(APP_DIR, '..'); // repo root: holds decks/ and state.json
const PUBLIC_DIR = process.env.PUBLIC_DIR || path.join(APP_DIR, 'public');
const DECKS_DIR = process.env.DECKS_DIR || path.join(ROOT, 'decks');
const STATE_FILE = process.env.STATE_FILE || path.join(DECKS_DIR, 'state.json');
const PORT = parseInt(process.env.PORT || '8790', 10);
const DAY = 864e5;

// ---- content: load decks/ + index media, once at boot ----
const MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.bmp': 'image/bmp',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.wav': 'audio/wav',
  '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
};

function collectDeckFiles(dir) {
  // every *.json under decks/, except anything inside a media/ folder
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'media') continue;
      out.push(...collectDeckFiles(p));
    } else if (ent.name.endsWith('.json') && ent.name !== 'state.json') {
      out.push(p); // state.json is the progress DB, not a deck
    }
  }
  return out;
}

function loadDecks() {
  const decks = [];
  for (const f of collectDeckFiles(DECKS_DIR)) {
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (Array.isArray(data)) decks.push(...data);
    else decks.push(data);
  }
  return decks;
}

function indexMedia() {
  const idx = new Map(); // basename -> absolute path
  for (const ent of fs.readdirSync(DECKS_DIR, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const mdir = path.join(DECKS_DIR, ent.name, 'media');
    if (!fs.existsSync(mdir)) continue;
    for (const f of fs.readdirSync(mdir)) {
      if (f.startsWith('.')) continue;
      idx.set(f, path.join(mdir, f));
    }
  }
  return idx;
}

let DECKS = loadDecks();
let MEDIA = indexMedia();
console.log(`[recall] loaded ${DECKS.length} decks, ${DECKS.reduce((n, d) => n + d.cards.length, 0)} cards, ${MEDIA.size} media files`);

// ---- state.json: single-writer store, atomic + serialized writes ----
let state = {};
try { state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); }
catch { state = {}; }
console.log(`[recall] loaded ${Object.keys(state).length} state keys from ${STATE_FILE}`);

let saveChain = Promise.resolve();
function saveState() {
  saveChain = saveChain.then(async () => {
    const tmp = STATE_FILE + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(state));
    await fsp.rename(tmp, STATE_FILE);
  }).catch(err => console.error('[recall] save error:', err));
  return saveChain;
}

// ---- summary (for the widget): due / streak / reviewedToday from state + decks ----
const todayStr = (d = new Date()) => d.toISOString().slice(0, 10);
const val = k => state[k]?.v;
const groupOf = name => name.split('::')[0];
const ov = name => val('set.' + name) || {};
function excluded(name) {
  let p = '';
  for (const s of name.split('::')) { p = p ? p + '::' + s : s; if (ov(p).excluded) return true; }
  return false;
}
function groupLimit(group) {
  const o = ov(group);
  if (o.newPerDay != null) return Math.max(0, o.newPerDay);
  const d = DECKS.find(x => groupOf(x.name) === group);
  return d?.cfg?.newPerDay ?? 20;
}
function newUsed(group) { const q = val('nq.' + group); return (q && q.d === todayStr()) ? (q.n || 0) : 0; }
const dueMs = r => { const t = typeof r.due === 'number' ? r.due : Date.parse(r.due); return Number.isFinite(t) ? t : Infinity; };
const isLearning = r => r && (r.state === 1 || r.state === 3);

function computeSummary() {
  const now = Date.now();
  let due = 0, learn = 0;
  const unseenByGroup = new Map();
  for (const deck of DECKS) {
    if (excluded(deck.name)) continue;
    const group = groupOf(deck.name);
    for (const c of deck.cards) {
      if (val('sus.' + c.id)) continue; // manually suspended — out of all queues
      const r = val('c.' + c.id);
      if (isLearning(r)) { if (dueMs(r) <= now) learn++; }
      else if (val('b.' + c.n) === todayStr()) continue;
      else if (!r) unseenByGroup.set(group, (unseenByGroup.get(group) || 0) + 1);
      else if (dueMs(r) <= now) due++;
    }
  }
  let fresh = 0;
  for (const [group, unseen] of unseenByGroup) {
    fresh += Math.min(unseen, Math.max(0, groupLimit(group) - newUsed(group)));
  }
  // streak from h.<date>
  const done = new Set();
  for (const k of Object.keys(state)) if (k.startsWith('h.') && (state[k].v || 0) > 0) done.add(k.slice(2));
  let d = new Date(); if (!done.has(todayStr(d))) d = new Date(Date.now() - DAY);
  let streak = 0; while (done.has(todayStr(d))) { streak++; d = new Date(d.getTime() - DAY); }

  return {
    due: due + learn + fresh,
    streak,
    reviewedToday: val('h.' + todayStr()) || 0,
    updated: new Date().toTimeString().slice(0, 5),
  };
}

// ---- app ----
const app = express();
app.use(express.json({ limit: '4mb' }));

app.get('/health', (_req, res) => res.type('text').send('ok'));

app.get('/decks.json', (_req, res) => res.json(DECKS));

app.get('/summary', (_req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.json(computeSummary());
});

app.get('/media/:file', (req, res) => {
  const p = MEDIA.get(req.params.file);
  if (!p) return res.status(404).type('text').send('not found');
  res.type(MIME[path.extname(p).toLowerCase()] || 'application/octet-stream');
  res.sendFile(p);
});

// last-write-wins sync — same wire protocol as the old Go store
app.options('/api/sync', (_req, res) => {
  res.set('Access-Control-Allow-Origin', '*').set('Access-Control-Allow-Headers', 'Content-Type').end();
});
app.post('/api/sync', async (req, res) => {
  res.set('Access-Control-Allow-Origin', '*');
  const incoming = (req.body && req.body.keys) || {};
  let changed = false;
  for (const [k, e] of Object.entries(incoming)) {
    const cur = state[k];
    if (!cur || (e.t || 0) > (cur.t || 0)) { state[k] = { t: e.t || 0, v: e.v }; changed = true; }
  }
  if (changed) await saveState();
  // echo full state, with a live-computed anki.summary so the widget stays current
  res.json({ keys: { ...state, 'anki.summary': { t: Date.now(), v: computeSummary() } } });
});

// reload content without a restart (after editing decks/)
app.post('/reload', (_req, res) => {
  DECKS = loadDecks(); MEDIA = indexMedia();
  res.json({ decks: DECKS.length, media: MEDIA.size });
});

// static client app (index.html at /, fsrs.js, icons). Registered last so the
// routes above win; decks.json + media are served by the routes, not from disk.
app.use(express.static(PUBLIC_DIR));

app.listen(PORT, () => console.log(`[recall] listening on http://localhost:${PORT}`));

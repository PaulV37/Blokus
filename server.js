// Serveur Blokus : sert le site statique et gère les parties en ligne par WebSocket.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createGame, validateMove, applyMove, seatColors } from './public/js/shared/game.js';
import { chooseMove, AI_LEVELS, pickAiName } from './public/js/shared/ai.js';
import { EMOTE_SET } from './public/js/shared/emotes.js';
import { botSnapshot, botReactions, pickBotEmotes, SLOW_TURN_MS, slowEmote } from './public/js/shared/botchat.js';

const PORT = process.env.PORT || 3000;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const MAX_ROOMS = 500;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

// ---------- Serveur HTTP statique ----------
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') { res.writeHead(200); res.end('ok'); return; }
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) {
      // Toute route inconnue renvoie l'application (liens d'invitation).
      fs.readFile(path.join(ROOT, 'index.html'), (e2, html) => {
        if (e2) { res.writeHead(404); res.end('Not found'); return; }
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
        res.end(html);
      });
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

// ---------- Salons ----------
const rooms = new Map();
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
}
const newToken = () => crypto.randomBytes(12).toString('hex');
const cleanName = n => String(n || '').replace(/[<>]/g, '').trim().slice(0, 16) || 'Joueur';

// Transforme un siège en IA ; un nouveau prénom si le niveau change.
function makeAi(room, s, level) {
  level = AI_LEVELS[level] ? level : 'medium';
  if (s.type !== 'ai' || s.aiLevel !== level || !s.aiName) {
    s.aiName = pickAiName(level, room.seats.filter(o => o !== s && o.type === 'ai').map(o => o.aiName));
  }
  s.type = 'ai';
  s.aiLevel = level;
}

function makeSeat() {
  return { type: 'open', name: '', token: null, aiLevel: 'medium', ws: null, colorPref: -1 };
}

function publicRoom(room) {
  return {
    code: room.code,
    status: room.status,
    numPlayers: room.numPlayers,
    double: room.double,
    host: room.host,
    seats: room.seats.map(s => ({
      type: s.type,
      name: s.type === 'ai' ? (s.aiName || `IA ${AI_LEVELS[s.aiLevel]}`) : s.name,
      humanName: s.name,
      aiLevel: s.aiLevel,
      colorPref: s.colorPref,
      connected: s.type === 'ai' || !!(s.ws && s.ws.readyState === 1),
      wasHuman: !!s.token,
    })),
    game: room.game,
    now: Date.now(), // pour caler le chrono des navigateurs sur l'horloge du serveur
  };
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcast(room, msg) {
  for (const ws of room.sockets) send(ws, msg);
}

function sync(room) {
  room.lastActivity = Date.now();
  broadcast(room, { t: 'room', room: publicRoom(room) });
  scheduleAi(room);
  scheduleSlow(room);
}

const isAiSeat = room => seat => !!room.seats[seat] && room.seats[seat].type === 'ai';

// Les IA réagissent (smileys) aux coups marquants.
function botChat(room, snap, mover) {
  const g = room.game;
  room.botLast ||= {};
  for (const r of pickBotEmotes(botReactions(g, snap, mover), isAiSeat(room), room.botLast)) {
    setTimeout(() => { if (room.game === g) broadcast(room, { t: 'emote', seat: r.seat, e: r.e }); }, r.delay);
  }
}

// Une IA s'impatiente si un humain met trop longtemps à jouer.
function scheduleSlow(room) {
  const g = room.game;
  const key = g && !g.finished && room.status === 'playing' ? g.id + ':' + g.history.length : null;
  if (room.slowKey === key) return;
  room.slowKey = key;
  clearTimeout(room.slowTimer);
  if (!key) return;
  const turnSeat = room.seats[g.colorOwner[g.turn]];
  const ais = room.seats.map((s, i) => (s.type === 'ai' ? i : -1)).filter(i => i >= 0);
  if (!turnSeat || turnSeat.type !== 'human' || !ais.length) return;
  room.slowTimer = setTimeout(() => {
    if (room.slowKey === key) broadcast(room, { t: 'emote', seat: ais[Math.floor(Math.random() * ais.length)], e: slowEmote() });
  }, SLOW_TURN_MS);
}

function scheduleAi(room) {
  if (room.status !== 'playing' || !room.game || room.game.finished || room.aiTimer) return;
  const seat = room.seats[room.game.colorOwner[room.game.turn]];
  if (!seat || seat.type !== 'ai') return;
  room.aiTimer = setTimeout(() => {
    const g = room.game;
    const s = g && room.seats[g.colorOwner[g.turn]];
    if (room.status !== 'playing' || !g || g.finished || !s || s.type !== 'ai') { room.aiTimer = null; return; }
    const move = chooseMove(g, g.turn, s.aiLevel);
    if (!move) { room.aiTimer = null; return; }
    // L'IA « montre » sa pièce un instant avant de la poser.
    const seatIdx = g.colorOwner[g.turn];
    broadcast(room, { t: 'hover', seat: seatIdx, color: g.turn, cells: move.cells, valid: true });
    const hist = g.history.length;
    room.aiTimer = setTimeout(() => {
      room.aiTimer = null;
      if (room.game !== g || g.finished || g.history.length !== hist || room.status !== 'playing') return;
      const snap = botSnapshot(g);
      const mover = g.turn;
      applyMove(g, move);
      if (g.finished) room.status = 'finished';
      sync(room);
      botChat(room, snap, mover);
    }, 550);
  }, 400 + Math.random() * 500);
}

// Si l'hôte n'est plus là, un autre humain connecté prend la main.
function ensureHost(room) {
  const alive = s => s && s.type === 'human' && s.ws && s.ws.readyState === 1;
  if (alive(room.seats[room.host])) return;
  const h = room.seats.findIndex(alive);
  if (h >= 0) room.host = h;
}

function resizeSeats(room, n) {
  room.numPlayers = n;
  for (const s of room.seats) s.colorPref = -1;
  while (room.seats.length < n) room.seats.push(makeSeat());
  while (room.seats.length > n) {
    const s = room.seats.pop();
    if (s.ws) { s.ws.seat = -1; send(s.ws, { t: 'joined', code: room.code, token: s.ws.token, seat: -1 }); }
  }
}

function startGame(room) {
  if (room.seats.some(s => s.type === 'open')) return 'Tous les sièges doivent être occupés (ami ou IA).';
  clearTimeout(room.aiTimer); room.aiTimer = null;
  room.game = createGame(room.numPlayers, { double: room.double, shuffle: true, prefs: room.seats.map(s => s.colorPref) });
  room.status = 'playing';
  return null;
}

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

wss.on('connection', ws => {
  ws.isAlive = true;
  ws.room = null;
  ws.seat = -1;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    try { handle(ws, msg); } catch (e) {
      console.error(e);
      send(ws, { t: 'error', msg: 'Erreur serveur.' });
    }
  });

  ws.on('close', () => {
    const room = ws.room;
    if (!room) return;
    room.sockets.delete(ws);
    const seat = room.seats[ws.seat];
    if (seat && seat.ws === ws) seat.ws = null;
    ensureHost(room);
    sync(room);
  });
});

function attach(ws, room, seatIdx, token) {
  if (ws.room && ws.room !== room) ws.room.sockets.delete(ws);
  ws.room = room;
  ws.seat = seatIdx;
  ws.token = token;
  room.sockets.add(ws);
  send(ws, { t: 'joined', code: room.code, token, seat: seatIdx });
}

function handle(ws, msg) {
  const room = ws.room;
  const isHost = room && ws.seat === room.host;

  switch (msg.t) {
    case 'create': {
      if (rooms.size >= MAX_ROOMS) return send(ws, { t: 'error', msg: 'Serveur plein, réessaie plus tard.' });
      const n = [2, 3, 4].includes(msg.numPlayers) ? msg.numPlayers : 4;
      const r = {
        code: newCode(), status: 'lobby', numPlayers: n, double: !!msg.double, host: 0,
        seats: [], sockets: new Set(), game: null, aiTimer: null, lastActivity: Date.now(),
      };
      resizeSeats(r, n);
      const token = newToken();
      Object.assign(r.seats[0], { type: 'human', name: cleanName(msg.name), token, ws });
      rooms.set(r.code, r);
      attach(ws, r, 0, token);
      return sync(r);
    }

    case 'join': {
      const r = rooms.get(String(msg.code || '').toUpperCase());
      if (!r) return send(ws, { t: 'error', msg: 'Partie introuvable. Vérifie le code.', fatal: true });
      // Reconnexion avec un jeton connu.
      const idx = msg.token ? r.seats.findIndex(s => s.token === msg.token) : -1;
      if (idx >= 0) {
        const s = r.seats[idx];
        if (s.ws && s.ws !== ws) { s.ws.seat = -1; }
        s.ws = ws;
        s.type = 'human';
        if (msg.name) s.name = cleanName(msg.name);
        attach(ws, r, idx, msg.token);
        return sync(r);
      }
      const open = r.status === 'lobby' ? r.seats.findIndex(s => s.type === 'open') : -1;
      const token = newToken();
      if (open >= 0) {
        Object.assign(r.seats[open], { type: 'human', name: cleanName(msg.name), token, ws });
        attach(ws, r, open, token);
      } else {
        attach(ws, r, -1, token); // spectateur
        send(ws, { t: 'toast', msg: r.status === 'lobby' ? 'Partie complète : tu regardes en spectateur.' : 'Partie déjà lancée : tu regardes en spectateur.' });
      }
      return sync(r);
    }

    case 'setNumPlayers': {
      if (!isHost || room.status !== 'lobby') return;
      if (![2, 3, 4].includes(msg.n)) return;
      resizeSeats(room, msg.n);
      return sync(room);
    }

    case 'setDouble': {
      if (!isHost || room.status !== 'lobby') return;
      room.double = !!msg.double;
      for (const s of room.seats) s.colorPref = -1;
      return sync(room);
    }

    // Choix de couleur : chacun pour soi, l'hôte pour les IA. -1 = au hasard.
    case 'setColor': {
      if (!room || room.status !== 'lobby') return;
      const s = room.seats[msg.seat];
      if (!s) return;
      const mine = msg.seat === ws.seat && s.type === 'human';
      if (!mine && !(isHost && s.type === 'ai')) return;
      const nSets = seatColors(room.numPlayers, room.double).length;
      const k = Number.isInteger(msg.k) && msg.k >= 0 && msg.k < nSets ? msg.k : -1;
      if (k >= 0 && room.seats.some((o, i) => i !== msg.seat && o.colorPref === k)) {
        return send(ws, { t: 'toast', msg: 'Cette couleur est déjà prise.' });
      }
      s.colorPref = k;
      return sync(room);
    }

    case 'setSeat': {
      if (!room) return;
      const s = room.seats[msg.seat];
      if (!s || msg.seat === room.host) return;
      const connected = s.ws && s.ws.readyState === 1;
      if (room.status === 'lobby') {
        if (!isHost) return;
        if (s.type === 'human' && connected) {
          if (msg.type !== 'kick') return;
          send(s.ws, { t: 'kicked' });
          s.ws.room = null;
          room.sockets.delete(s.ws);
          Object.assign(s, makeSeat());
          return sync(room);
        }
        if (msg.type === 'ai') { makeAi(room, s, msg.aiLevel); s.token = null; }
        else if (msg.type === 'open' || msg.type === 'kick') Object.assign(s, makeSeat());
        return sync(room);
      }
      // En cours de partie : n'importe quel joueur peut remplacer un absent par une IA.
      if (ws.seat < 0) return;
      if (msg.type === 'ai' && s.type === 'human' && !connected) {
        makeAi(room, s, msg.aiLevel);
        broadcast(room, { t: 'toast', msg: `${s.name} est remplacé·e par une IA.` });
        return sync(room);
      }
      return;
    }

    case 'start': {
      if (!isHost || room.status === 'playing') return;
      const err = startGame(room);
      if (err) return send(ws, { t: 'error', msg: err });
      return sync(room);
    }

    case 'backToLobby': {
      if (!isHost) return;
      clearTimeout(room.aiTimer); room.aiTimer = null;
      room.status = 'lobby';
      room.game = null;
      return sync(room);
    }

    case 'move': {
      if (!room || room.status !== 'playing') return;
      const g = room.game;
      if (g.colorOwner[g.turn] !== ws.seat) return send(ws, { t: 'error', msg: "Ce n'est pas ton tour." });
      const err = validateMove(g, msg.move);
      if (err) return send(ws, { t: 'error', msg: err });
      const snap = botSnapshot(g);
      const mover = g.turn;
      applyMove(g, msg.move);
      if (g.finished) room.status = 'finished';
      sync(room);
      botChat(room, snap, mover);
      return;
    }

    // Position de la pièce que le joueur actif est en train de placer, relayée aux autres.
    case 'hover':
    case 'tap': {
      if (!room || room.status !== 'playing' || ws.seat < 0) return;
      const g = room.game;
      const myTurn = g.colorOwner[g.turn] === ws.seat;
      // Le ping est permis à tout moment ; la pièce en direct seulement pendant son tour.
      if (msg.t === 'hover' && !myTurn) return;
      const now = Date.now();
      const key = msg.t === 'tap' ? 'lastTap' : 'lastHover';
      if (ws[key] && now - ws[key] < (msg.t === 'tap' ? 90 : 35)) return;
      ws[key] = now;
      const okCell = c => Array.isArray(c) && c.length === 2 && Number.isInteger(c[0]) && Number.isInteger(c[1]) &&
        c[0] >= -5 && c[0] < 25 && c[1] >= -5 && c[1] < 25;
      const myColor = myTurn ? g.turn : g.colorOwner.indexOf(ws.seat);
      const out = { t: msg.t, seat: ws.seat, color: myColor };
      if (msg.t === 'tap') {
        if (!okCell(msg.cell)) return;
        out.cell = [msg.cell[0], msg.cell[1]];
      } else {
        const cells = Array.isArray(msg.cells) && msg.cells.length >= 1 && msg.cells.length <= 5 && msg.cells.every(okCell)
          ? msg.cells.map(c => [c[0], c[1]]) : null;
        out.cells = cells;
        out.valid = !!msg.valid;
      }
      for (const other of room.sockets) if (other !== ws) send(other, out);
      return;
    }

    case 'emote': {
      if (!room || ws.seat < 0) return;
      const now = Date.now();
      if (ws.lastEmote && now - ws.lastEmote < 40) return; // simple anti-flood, imperceptible
      ws.lastEmote = now;
      const e = EMOTE_SET.has(msg.e) ? msg.e : null;
      if (e) broadcast(room, { t: 'emote', seat: ws.seat, e });
      return;
    }

    // Un joueur pointe une pièce (la sienne ou celle d'un adversaire).
    case 'pingPiece': {
      if (!room || !room.game || ws.seat < 0) return;
      const now = Date.now();
      if (ws.lastPingPiece && now - ws.lastPingPiece < 120) return;
      ws.lastPingPiece = now;
      const color = msg.color, pieceId = msg.pieceId;
      if (![0, 1, 2, 3].includes(color) || !Number.isInteger(pieceId) || pieceId < 1 || pieceId > 21) return;
      for (const other of room.sockets) if (other !== ws) send(other, { t: 'pingPiece', seat: ws.seat, color, pieceId });
      return;
    }

    case 'leave': {
      if (!room) return;
      room.sockets.delete(ws);
      const s = room.seats[ws.seat];
      if (s && s.ws === ws) {
        s.ws = null;
        if (room.status === 'lobby' && ws.seat !== room.host) Object.assign(s, makeSeat());
        else if (room.status === 'playing') { makeAi(room, s, 'medium'); s.token = null; broadcast(room, { t: 'toast', msg: `${s.name} a quitté la partie, une IA prend le relais.` }); }
      }
      ws.room = null; ws.seat = -1;
      ensureHost(room);
      return sync(room);
    }
  }
}

// Ping pour garder les connexions actives derrière les proxys.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);

// Nettoyage des salons abandonnés.
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    if (r.sockets.size === 0 && now - r.lastActivity > 30 * 60 * 1000) {
      clearTimeout(r.aiTimer);
      clearTimeout(r.slowTimer);
      rooms.delete(code);
    }
  }
}, 5 * 60 * 1000);

server.listen(PORT, () => {
  console.log(`Blokus prêt sur http://localhost:${PORT}`);
});


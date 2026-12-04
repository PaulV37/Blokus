import { BOARD_SIZE as N, COLORS, PIECES, PIECE_BY_ID, transform, shapeKey } from './shared/pieces.js';
import {
  createGame, validateMove, applyMove, canPlace, getAnchors, generateMoves, seatColors, gameSeatColors, colorScore,
} from './shared/game.js';
import { chooseMove, AI_LEVELS } from './shared/ai.js';
import * as sfx from './audio.js';
import { BoardView, drawTile } from './board.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vibrate = p => { try { navigator.vibrate && navigator.vibrate(p); } catch { /* ignoré */ } };
const MEDALS = ['🥇', '🥈', '🥉', '🎖️'];

// ======================================================================
// État global
// ======================================================================
const S = {
  mode: null,            // 'local' | 'online'
  screen: 'home',
  game: null,
  serverGame: null,
  seats: [],             // [{type, name, aiLevel, connected}]
  mySeat: -1,
  room: null,
  pending: false,
  sel: null,             // {pieceId, rot, flip}
  ghostPos: null,        // origine {x, y} de la pièce fantôme
  seenHistory: 0,
  lastTurnSeat: null,
  resultsShown: false,
  aiTimer: null,
  animUntil: 0,
  pointerType: matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse',
  local: {
    numPlayers: 2,
    double: false,
    seats: [
      { type: 'human', name: '', aiLevel: 'medium' },
      { type: 'ai', name: '', aiLevel: 'medium' },
      { type: 'ai', name: '', aiLevel: 'medium' },
      { type: 'ai', name: '', aiLevel: 'medium' },
    ],
  },
};

const board = new BoardView($('#board'));

// Retient le dernier type de pointeur utilisé (souris ou doigt) pour adapter les contrôles.
document.addEventListener('pointerdown', e => { if (e.pointerType) S.pointerType = e.pointerType; }, true);

// ======================================================================
// Utilitaires d'interface
// ======================================================================
function show(screen) {
  S.screen = screen;
  document.querySelectorAll('.screen').forEach(el => el.classList.toggle('active', el.id === 'screen-' + screen));
  document.body.classList.toggle('in-game', screen === 'game');
  if (screen === 'game') requestAnimationFrame(fitBoard);
}

let toastTimer = null;
function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('err', err);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

function openModal(html, { closable = true } = {}) {
  $('#modal-body').innerHTML = html;
  $('#modal-close').hidden = !closable;
  $('#modal').hidden = false;
  $('#modal').dataset.closable = closable ? '1' : '';
}
function closeModal() { $('#modal').hidden = true; }
$('#modal-close').addEventListener('click', () => { sfx.click(); closeModal(); });
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' && $('#modal').dataset.closable) closeModal(); });

function showRules() { openModal($('#tpl-rules').innerHTML); }

let bannerTimer = null;
function banner(text, color) {
  const b = $('#turn-banner');
  b.textContent = text;
  b.style.setProperty('--banner-color', color != null ? COLORS[color].hex : '#fff');
  b.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => b.classList.remove('show'), 1300);
}

function myName() {
  return ($('#input-name').value.trim() || localStorage.getItem('blokus.name') || '').slice(0, 16);
}

function dotHTML(c, sm = false) {
  return `<span class="dot${sm ? ' sm' : ''}" style="background:linear-gradient(135deg,${COLORS[c].light},${COLORS[c].hex} 45%,${COLORS[c].dark})"></span>`;
}

// Vignette SVG d'une pièce.
function pieceSVG(cells, color) {
  const w = Math.max(...cells.map(c => c[0])) + 1;
  const h = Math.max(...cells.map(c => c[1])) + 1;
  const ox = (5 - w) / 2, oy = (5 - h) / 2;
  const rects = cells.map(([x, y]) =>
    `<rect x="${x + ox + 0.06}" y="${y + oy + 0.06}" width="0.88" height="0.88" rx="0.2" fill="url(#pg${color})" stroke="rgba(255,255,255,.35)" stroke-width="0.06"/>`
  ).join('');
  return `<svg viewBox="0 0 5 5">${rects}</svg>`;
}

// Dégradés partagés par toutes les vignettes.
(function injectDefs() {
  const defs = COLORS.map(c => `<linearGradient id="pg${c.id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.light}"/><stop offset=".45" stop-color="${c.hex}"/><stop offset="1" stop-color="${c.dark}"/></linearGradient>`).join('');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  svg.innerHTML = `<defs>${defs}</defs>`;
  document.body.prepend(svg);
})();

// ======================================================================
// Accueil
// ======================================================================
$('#input-name').value = localStorage.getItem('blokus.name') || '';
$('#input-name').addEventListener('change', () => localStorage.setItem('blokus.name', $('#input-name').value.trim()));

function requireName() {
  const n = myName();
  if (!n) {
    toast('Choisis d\'abord un pseudo 🙂', true);
    $('#input-name').focus();
    sfx.invalid();
    return null;
  }
  localStorage.setItem('blokus.name', n);
  return n;
}

$('#btn-local').addEventListener('click', () => {
  sfx.unlock(); sfx.select();
  S.mode = 'local';
  S.local.seats[0].name = myName();
  renderLobby();
  show('lobby');
});

$('#btn-create').addEventListener('click', () => {
  sfx.unlock();
  const name = requireName(); if (!name) return;
  sfx.select();
  S.mode = 'online';
  netOpen();
  netSend({ t: 'create', name, numPlayers: 4 });
});

function joinRoom(code) {
  const name = requireName(); if (!name) return;
  code = code.toUpperCase().replace(/[^A-Z]/g, '');
  if (code.length !== 4) { toast('Le code fait 4 lettres.', true); sfx.invalid(); return; }
  sfx.select();
  S.mode = 'online';
  netOpen();
  net.code = code;
  netSend({ t: 'join', code, name, token: localStorage.getItem('blokus.tok.' + code) || null });
}

$('#btn-join').addEventListener('click', () => { sfx.unlock(); joinRoom($('#input-code').value); });
$('#input-code').addEventListener('keydown', e => { if (e.key === 'Enter') { sfx.unlock(); joinRoom($('#input-code').value); } });
$('#input-code').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); });
$('#btn-rules').addEventListener('click', () => { sfx.unlock(); sfx.click(); showRules(); });

// ======================================================================
// Salon (local et en ligne)
// ======================================================================
const NP_HINTS = {
  2: 'Duel : bleu contre rouge, chacun part d\'un coin opposé.',
  '2x': 'Chaque joueur contrôle deux couleurs : bleu + rouge contre jaune + vert. Les scores s\'additionnent.',
  3: 'Bleu, jaune et rouge s\'affrontent ; le vert n\'est pas joué.',
  4: 'Une couleur par joueur.',
};

function aiOptions(sel) {
  return Object.entries(AI_LEVELS).map(([k, v]) => `<option value="ai:${k}"${sel === 'ai:' + k ? ' selected' : ''}>🤖 IA ${v}</option>`).join('');
}

function renderLobby() {
  const online = S.mode === 'online';
  const room = S.room;
  const n = online ? room.numPlayers : S.local.numPlayers;
  const double = n === 2 && !!(online ? room.double : S.local.double);
  const canEdit = !online || S.mySeat === room.host;

  $('#lobby-title').textContent = online ? 'Partie en ligne' : 'Partie sur cet appareil';
  $('#invite').hidden = !online;
  if (online) $('#invite-code').textContent = room.code;

  document.querySelectorAll('#np-select button').forEach(b => {
    b.classList.toggle('on', +b.dataset.n === n);
    b.disabled = !canEdit;
  });
  $('#double-block').hidden = n !== 2;
  document.querySelectorAll('#double-select button').forEach(b => {
    b.classList.toggle('on', (b.dataset.double === '1') === double);
    b.disabled = !canEdit;
  });
  $('#np-hint').textContent = NP_HINTS[double ? '2x' : n];

  const cols = seatColors(n, double);
  const list = $('#seat-list');
  list.innerHTML = '';
  for (let i = 0; i < n; i++) {
    const li = document.createElement('li');
    li.className = 'seat';
    li.style.animationDelay = i * 0.05 + 's';
    const dots = `<div class="dots">${cols[i].map(c => dotHTML(c)).join('')}</div>`;
    const colorNames = cols[i].map(c => COLORS[c].name).join(' + ');

    if (!online) {
      const s = S.local.seats[i];
      const val = s.type === 'human' ? 'human' : 'ai:' + s.aiLevel;
      li.innerHTML = `${dots}
        <div class="who">${s.type === 'human'
          ? `<input data-name="${i}" maxlength="16" placeholder="Joueur ${i + 1}" value="${esc(s.name)}">`
          : `<b>IA ${AI_LEVELS[s.aiLevel]}</b>`}
          <small>${colorNames}</small></div>
        <select data-seat="${i}"><option value="human"${val === 'human' ? ' selected' : ''}>👤 Humain</option>${aiOptions(val)}</select>`;
    } else {
      const s = room.seats[i];
      const isMe = i === S.mySeat;
      let label, sub = colorNames, control = '';
      if (s.type === 'human') {
        label = `${esc(s.name)}${isMe ? ' <span class="badge">toi</span>' : ''}${i === room.host ? ' <span class="badge">hôte</span>' : ''}`;
        if (!s.connected) sub += ' · déconnecté';
        if (canEdit && !isMe) control = `<select data-seat="${i}"><option value="keep" selected>👤 Ami</option><option value="kick">✕ Retirer</option></select>`;
      } else if (s.type === 'ai') {
        label = `🤖 ${esc(s.name)}`;
        if (canEdit) control = `<select data-seat="${i}"><option value="open">👤 Place pour un ami</option>${aiOptions('ai:' + s.aiLevel)}</select>`;
      } else {
        label = 'En attente d\'un ami';
        li.classList.add('waiting');
        if (canEdit) control = `<select data-seat="${i}"><option value="open" selected>👤 Place pour un ami</option>${aiOptions('')}</select>`;
      }
      li.innerHTML = `${dots}<div class="who"><b>${label}</b><small>${sub}</small></div>${control}`;
    }
    list.appendChild(li);
  }

  const start = $('#btn-start');
  if (online) {
    const openSeats = room.seats.filter(s => s.type === 'open').length;
    start.hidden = !canEdit;
    start.disabled = openSeats > 0;
    $('#lobby-wait').textContent = canEdit
      ? (openSeats ? `En attente de ${openSeats} joueur${openSeats > 1 ? 's' : ''}… Partage le code, ou mets une IA.` : 'Tout le monde est là !')
      : 'L\'hôte va lancer la partie…';
  } else {
    start.hidden = false;
    start.disabled = false;
    $('#lobby-wait').textContent = '';
  }
}

$('#np-select').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const n = +b.dataset.n;
  sfx.click();
  if (S.mode === 'online') netSend({ t: 'setNumPlayers', n });
  else { S.local.numPlayers = n; renderLobby(); }
});

$('#double-select').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const double = b.dataset.double === '1';
  sfx.click();
  if (S.mode === 'online') netSend({ t: 'setDouble', double });
  else { S.local.double = double; renderLobby(); }
});

$('#seat-list').addEventListener('change', e => {
  const sel = e.target.closest('select');
  if (sel) {
    const i = +sel.dataset.seat;
    const v = sel.value;
    sfx.click();
    if (S.mode === 'online') {
      if (v === 'kick') netSend({ t: 'setSeat', seat: i, type: 'kick' });
      else if (v === 'open') netSend({ t: 'setSeat', seat: i, type: 'open' });
      else if (v.startsWith('ai:')) netSend({ t: 'setSeat', seat: i, type: 'ai', aiLevel: v.slice(3) });
    } else {
      const s = S.local.seats[i];
      if (v === 'human') { s.type = 'human'; }
      else { s.type = 'ai'; s.aiLevel = v.slice(3); }
      renderLobby();
    }
  }
});
$('#seat-list').addEventListener('input', e => {
  const inp = e.target.closest('input[data-name]');
  if (inp) S.local.seats[+inp.dataset.name].name = inp.value.trim().slice(0, 16);
});

$('#btn-lobby-back').addEventListener('click', () => {
  sfx.click();
  if (S.mode === 'online') leaveOnline();
  else show('home');
});

$('#btn-start').addEventListener('click', () => {
  sfx.unlock();
  if (S.mode === 'online') { netSend({ t: 'start' }); return; }
  startLocal();
});

$('#btn-share').addEventListener('click', async () => {
  sfx.click();
  const url = `${location.origin}/?room=${S.room.code}`;
  const text = `Viens jouer au Blokus avec moi ! Code : ${S.room.code}`;
  if (navigator.share) {
    try { await navigator.share({ title: 'Blokus', text, url }); return; } catch { /* annulé */ }
  }
  try { await navigator.clipboard.writeText(url); toast('Lien copié ! Envoie-le à tes amis 📋'); }
  catch { prompt('Copie ce lien :', url); }
});

// ======================================================================
// Partie locale
// ======================================================================
function startLocal() {
  const n = S.local.numPlayers;
  S.seats = S.local.seats.slice(0, n).map((s, i) => ({
    type: s.type,
    aiLevel: s.aiLevel,
    connected: true,
    name: s.type === 'ai' ? `IA ${AI_LEVELS[s.aiLevel]}` : (s.name || `Joueur ${i + 1}`),
  }));
  S.game = createGame(n, { double: S.local.double });
  enterGame(true);
}

function scheduleLocalAi() {
  clearTimeout(S.aiTimer);
  const g = S.game;
  if (S.mode !== 'local' || !g || g.finished) return;
  const seat = S.seats[g.colorOwner[g.turn]];
  if (seat.type !== 'ai') return;
  const wait = Math.max(0, S.animUntil - performance.now()) + 450 + Math.random() * 500;
  S.aiTimer = setTimeout(() => {
    if (S.mode !== 'local' || S.game !== g || g.finished) return;
    const move = chooseMove(g, g.turn, seat.aiLevel);
    if (move) applyMove(g, move);
    onGameUpdate();
  }, wait);
}

// ======================================================================
// Écran de jeu
// ======================================================================
function enterGame(fresh) {
  closeModal();
  S.sel = null;
  S.ghostPos = null;
  S.resultsShown = false;
  S.lastTurnSeat = null;
  S.gameId = S.game.id;
  S.seenHistory = fresh ? 0 : S.game.history.length;
  board.setColorsInPlay(S.game.colorsInPlay);
  board.setBoard(S.game.board);
  board.setLastMove(null);
  board.setGhost(null);
  trayState.color = null;
  $('#emotes').hidden = S.mode !== 'online' || S.mySeat < 0;
  show('game');
  onGameUpdate();
}

function ownerSeat(color) { return S.game.colorOwner[color]; }

function controllable(color) {
  if (!S.game || color == null) return false;
  const seat = ownerSeat(color);
  if (S.mode === 'online') return seat === S.mySeat;
  return S.seats[seat] && S.seats[seat].type === 'human';
}

function isMyTurn() {
  return S.game && !S.game.finished && controllable(S.game.turn) && !S.pending;
}

// Couleur affichée dans la réserve de pièces.
function trayColor() {
  const g = S.game;
  if (!g) return null;
  if (controllable(g.turn) && !g.finished) return g.turn;
  const order = g.colorsInPlay;
  const start = order.indexOf(g.turn);
  for (let i = 1; i <= order.length; i++) {
    const c = order[(start + i) % order.length];
    if (controllable(c) && !g.out[c]) return c;
  }
  return order.find(c => controllable(c)) ?? null;
}

function seatScore(seat) {
  return gameSeatColors(S.game)[seat].reduce((s, c) => s + colorScore(S.game, c), 0);
}

function renderPlayers() {
  const g = S.game;
  const cols = gameSeatColors(g);
  const el = $('#players');
  const turnSeat = g.finished ? -1 : ownerSeat(g.turn);
  const existing = el.children.length === cols.length && el.dataset.gameId === g.id;
  el.dataset.gameId = g.id;
  if (!existing) el.innerHTML = '';
  cols.forEach((cs, i) => {
    let chip = el.children[i];
    if (!existing) { chip = document.createElement('div'); chip.className = 'pchip'; el.appendChild(chip); }
    const s = S.seats[i] || { name: '?' };
    const out = cs.every(c => g.out[c]);
    const sc = seatScore(i);
    chip.classList.toggle('turn', i === turnSeat);
    chip.classList.toggle('off', out && !g.finished);
    chip.classList.toggle('me', S.mode === 'online' && i === S.mySeat);
    if (i === turnSeat) chip.style.setProperty('--turn-color', COLORS[g.turn].hex);
    const badge = s.type === 'ai' ? '🤖 ' : (S.mode === 'online' && !s.connected ? '⚠️ ' : '');
    const html = `<div class="dots">${cs.map(c => dotHTML(c, cs.length > 1)).join('')}</div>
      <div class="meta"><span class="nm">${badge}${esc(s.name)}</span><span class="sc">${sc > 0 ? '+' : ''}${sc} pts${out && !g.finished ? ' · bloqué' : ''}</span></div>`;
    const inner = chip.querySelector('.inner');
    if (!inner) { chip.innerHTML = `<div class="inner" style="display:contents">${html}</div>`; }
    else if (inner.innerHTML !== html) inner.innerHTML = html;
  });
}

const trayState = { color: null, buttons: new Map(), stuckKey: '' };

function renderTray() {
  const g = S.game;
  const color = trayColor();
  const tray = $('#tray');
  const mine = isMyTurn();
  tray.classList.toggle('waiting', !mine);

  if (color !== trayState.color) {
    tray.innerHTML = '';
    trayState.buttons.clear();
    trayState.color = color;
    trayState.stuckKey = '';
  }
  if (color == null) return;
  const remaining = new Set(g.remaining[color]);

  // Retirer les pièces posées (avec animation).
  for (const [id, btn] of trayState.buttons) {
    if (!remaining.has(id)) {
      trayState.buttons.delete(id);
      btn.classList.add('gone');
      btn.disabled = true;
      setTimeout(() => btn.remove(), 400);
    }
  }
  // Ajouter les pièces manquantes, dans l'ordre.
  let k = 0;
  for (const p of PIECES) {
    if (!remaining.has(p.id) || trayState.buttons.has(p.id)) continue;
    const b = document.createElement('button');
    b.className = 'piece-btn';
    b.dataset.id = p.id;
    b.title = p.name;
    b.style.animationDelay = (k++ * 0.02) + 's';
    b.innerHTML = pieceSVG(p.cells, color);
    trayState.buttons.set(p.id, b);
    const next = [...trayState.buttons.keys()].filter(id => id > p.id).sort((a, b2) => a - b2)[0];
    const before = next != null ? trayState.buttons.get(next) : null;
    if (before && before.parentNode === tray) tray.insertBefore(b, before); else tray.appendChild(b);
  }

  // Griser les pièces impossibles à poser.
  const key = mine ? `${g.history.length}:${color}` : 'no';
  if (key !== trayState.stuckKey) {
    trayState.stuckKey = key;
    for (const [id, btn] of trayState.buttons) {
      const stuck = mine && generateMoves(g, color, { pieces: [id], any: true }).length === 0;
      btn.classList.toggle('stuck', stuck);
    }
  }
  for (const [id, btn] of trayState.buttons) {
    btn.classList.toggle('sel', !!S.sel && S.sel.pieceId === id);
    const p = PIECE_BY_ID[id];
    const cells = S.sel && S.sel.pieceId === id ? selCells() : p.cells;
    const svg = pieceSVG(cells, color);
    if (btn.dataset.svg !== svg) { btn.innerHTML = svg; btn.dataset.svg = svg; }
  }
}

function renderStatus() {
  const g = S.game;
  const el = $('#status');
  if (g.finished) { el.innerHTML = '<b>Partie terminée !</b>'; return; }
  const seat = S.seats[ownerSeat(g.turn)];
  const dot = dotHTML(g.turn, true);
  if (isMyTurn()) {
    if (g.placed[g.turn] === 0) el.innerHTML = `${dot} <b>À toi !</b> Ta 1<sup>re</sup> pièce doit couvrir ton coin.`;
    else if (!S.sel) el.innerHTML = `${dot} <b>À toi de jouer !</b> Choisis une pièce.`;
    else el.innerHTML = `${dot} Place ta pièce : un coin doit toucher ta couleur.`;
  } else if (S.pending) {
    el.innerHTML = `${dot} Envoi…`;
  } else {
    el.innerHTML = `${dot} <b>${esc(seat.name)}</b> ${seat.type === 'ai' ? 'réfléchit…' : 'joue…'}`;
  }
  $('#btn-place').disabled = !(isMyTurn() && ghostValid());
}

function renderAnchors() {
  const g = S.game;
  if (isMyTurn()) board.setAnchors(getAnchors(g, g.turn), g.turn);
  else board.setAnchors(null);
}

function refreshUI() {
  renderPlayers();
  renderTray();
  renderStatus();
  renderAnchors();
  updateGhost();
}

// Réagit à un nouvel état de partie : anime les nouveaux coups, sons, tours, fin.
function onGameUpdate() {
  const g = S.game;
  if (!g) return;
  const h = g.history;
  if (g.id !== S.gameId) {
    // Nouvelle partie (revanche).
    enterGame(true);
    return;
  }
  // Retour en arrière (coup refusé ou perdu pendant une coupure réseau).
  if (h.length < S.seenHistory) S.seenHistory = h.length;
  const events = h.slice(S.seenHistory);
  S.seenHistory = h.length;

  const animate = events.length <= 6;
  let delay = 0;
  const now = performance.now();
  for (const ev of events) {
    if (ev.pass) {
      const d = delay;
      setTimeout(() => {
        if (ev.done) { sfx.finishedColor(); toast(`🎉 ${COLORS[ev.c].name} a posé toutes ses pièces !`); }
        else { sfx.blocked(); toast(`${COLORS[ev.c].name} est bloqué et passe son tour.`); }
      }, d);
      delay += 250;
      continue;
    }
    if (animate) {
      const dur = board.animatePlacement(ev.cells, ev.c, { delay });
      const size = ev.cells.length;
      setTimeout(() => {
        sfx.place(size, ev.c);
        board.setLastMove(ev.cells);
      }, Math.max(0, delay + 380 - 120));
      setTimeout(() => vibrate(18), delay + 380 + (size - 1) * 45);
      delay += dur + 120;
    } else {
      board.setLastMove(ev.cells);
    }
  }
  board.setBoard(g.board);
  S.animUntil = now + delay;

  // Annonce de tour.
  if (!g.finished) {
    const seatIdx = ownerSeat(g.turn);
    const seat = S.seats[seatIdx];
    if (seatIdx !== S.lastTurnSeat) {
      S.lastTurnSeat = seatIdx;
      const humans = S.seats.filter(s => s.type === 'human').length;
      setTimeout(() => {
        if (!S.game || S.game.finished || S.game.turn !== g.turn) return;
        if (S.mode === 'online' && seatIdx === S.mySeat) { banner('À toi de jouer !', g.turn); sfx.yourTurn(); vibrate([30, 60, 30]); }
        else if (S.mode === 'local' && seat.type === 'human' && humans > 1) { banner(`Au tour de ${seat.name}`, g.turn); sfx.yourTurn(); }
        else if (S.mode === 'local' && seat.type === 'human') sfx.yourTurn();
      }, delay);
    }
  }

  if (S.sel && (!isMyTurn() || !g.remaining[g.turn].includes(S.sel.pieceId))) { S.sel = null; S.ghostPos = null; }
  refreshUI();

  if (g.finished && !S.resultsShown) {
    S.resultsShown = true;
    setTimeout(showResults, delay + 700);
  }
  if (S.mode === 'local') scheduleLocalAi();
}

function showResults() {
  const g = S.game;
  if (!g || !g.finished) return;
  const { ranking, colors } = g.scores;
  const cols = gameSeatColors(g);
  const winners = ranking.filter(r => r.rank === 1);
  const iWin = S.mode === 'online' ? winners.some(w => w.seat === S.mySeat) : true;
  const tie = winners.length > 1;
  const title = tie ? '🤝 Égalité !'
    : S.mode === 'online' ? (iWin ? '🏆 Victoire !' : `🏆 ${esc(S.seats[winners[0].seat].name)} gagne !`)
      : `🏆 ${esc(S.seats[winners[0].seat].name)} gagne !`;

  const rows = ranking.map((r, i) => {
    const s = S.seats[r.seat];
    const detail = cols[r.seat].map(c => {
      const left = g.remaining[c].length;
      return `${dotHTML(c, true)} ${colors[c] > 0 ? '+' : ''}${colors[c]}${left ? ` (${left} pièce${left > 1 ? 's' : ''})` : ' ✨'}`;
    }).join(' &nbsp; ');
    return `<li class="${r.rank === 1 ? 'first' : ''}" style="animation-delay:${0.15 + i * 0.12}s">
      <span class="medal">${MEDALS[r.rank - 1]}</span>
      <span class="who"><b>${esc(s.name)}</b><small>${detail}</small></span>
      <span class="pts">${r.score > 0 ? '+' : ''}${r.score}</span></li>`;
  }).join('');

  const isHost = S.mode === 'local' || (S.room && S.room.host === S.mySeat);
  openModal(`
    <h2 class="winner-title">${title}</h2>
    <ul class="results">${rows}</ul>
    <div class="btn-row">
      <button id="btn-again" class="btn primary"${isHost ? '' : ' disabled'}>${isHost ? '🔄 Rejouer' : 'L\'hôte peut relancer'}</button>
      <button id="btn-quit" class="btn secondary">🏠 Menu</button>
    </div>`, { closable: true });
  $('#btn-again').addEventListener('click', () => {
    sfx.select();
    if (S.mode === 'local') startLocal(); else netSend({ t: 'start' });
  });
  $('#btn-quit').addEventListener('click', () => { sfx.click(); quitGame(); });

  if (iWin || S.mode === 'local') { sfx.victory(true); confetti(); } else sfx.victory(false);
}

function quitGame() {
  closeModal();
  clearTimeout(S.aiTimer);
  if (S.mode === 'online') leaveOnline();
  else { S.game = null; show('home'); }
}

// ----------------------------------------------------------------------
// Sélection et placement
// ----------------------------------------------------------------------
function selCells() {
  const p = PIECE_BY_ID[S.sel.pieceId];
  return transform(p.cells, S.sel.rot, S.sel.flip);
}

function dims(cells) {
  return { w: Math.max(...cells.map(c => c[0])) + 1, h: Math.max(...cells.map(c => c[1])) + 1 };
}

function clampOrigin(x, y, cells) {
  const { w, h } = dims(cells);
  return { x: Math.max(0, Math.min(N - w, x)), y: Math.max(0, Math.min(N - h, y)) };
}

function ghostCells() {
  if (!S.sel || !S.ghostPos) return null;
  return selCells().map(([x, y]) => [x + S.ghostPos.x, y + S.ghostPos.y]);
}

function ghostValid() {
  const cells = ghostCells();
  return !!cells && canPlace(S.game, S.game.turn, cells);
}

function updateGhost() {
  const cells = ghostCells();
  if (!cells || !isMyTurn()) { board.setGhost(null); $('#btn-place').disabled = true; return; }
  const valid = canPlace(S.game, S.game.turn, cells);
  board.setGhost({ cells, color: S.game.turn, valid });
  $('#btn-place').disabled = !valid;
}

// Place automatiquement le fantôme sur un emplacement valide (pratique au doigt).
function autoPlaceGhost() {
  const g = S.game;
  const moves = generateMoves(g, g.turn, { pieces: [S.sel.pieceId] });
  if (!moves.length) return;
  // Préfère un emplacement proche du centre du plateau.
  const c = (N - 1) / 2;
  moves.sort((a, b) => dist(a) - dist(b));
  function dist(m) { return m.cells.reduce((s, [x, y]) => s + Math.abs(x - c) + Math.abs(y - c), 0); }
  const m = moves[0];
  const key = shapeKey(m.cells);
  const p = PIECE_BY_ID[S.sel.pieceId];
  for (const flip of [false, true]) {
    for (let rot = 0; rot < 4; rot++) {
      if (shapeKey(transform(p.cells, rot, flip)) === key) {
        S.sel.rot = rot; S.sel.flip = flip;
        S.ghostPos = { x: Math.min(...m.cells.map(q => q[0])), y: Math.min(...m.cells.map(q => q[1])) };
        return;
      }
    }
  }
}

function selectPiece(id) {
  if (!isMyTurn()) { toast('Patience, ce n\'est pas ton tour ⏳'); sfx.invalid(); return; }
  if (S.sel && S.sel.pieceId === id) { S.sel = null; S.ghostPos = null; sfx.click(); refreshUI(); return; }
  const keepPos = S.ghostPos;
  S.sel = { pieceId: id, rot: 0, flip: false };
  sfx.select();
  vibrate(8);
  if (S.pointerType !== 'mouse') autoPlaceGhost();
  else if (keepPos) S.ghostPos = clampOrigin(keepPos.x, keepPos.y, selCells());
  refreshUI();
}

$('#tray').addEventListener('click', e => {
  const b = e.target.closest('.piece-btn');
  if (!b || b.disabled) return;
  sfx.unlock();
  selectPiece(+b.dataset.id);
});

function changeOrientation(fn, sound) {
  if (!S.sel) { toast('Choisis d\'abord une pièce.'); return; }
  const before = selCells();
  const { w: w0, h: h0 } = dims(before);
  fn(S.sel);
  if (S.ghostPos) {
    // On garde la pièce centrée au même endroit.
    const after = selCells();
    const { w, h } = dims(after);
    const cx = S.ghostPos.x + (w0 - 1) / 2, cy = S.ghostPos.y + (h0 - 1) / 2;
    S.ghostPos = clampOrigin(Math.round(cx - (w - 1) / 2), Math.round(cy - (h - 1) / 2), after);
  }
  sound();
  vibrate(6);
  renderTray();
  renderStatus();
  updateGhost();
}
const rotR = () => changeOrientation(s => { s.rot = (s.rot + 1) % 4; }, sfx.rotate);
const rotL = () => changeOrientation(s => { s.rot = (s.rot + 3) % 4; }, sfx.rotate);
const flipP = () => changeOrientation(s => { s.flip = !s.flip; s.rot = (4 - s.rot) % 4; }, sfx.flip);

$('#btn-rot-r').addEventListener('click', rotR);
$('#btn-rot-l').addEventListener('click', rotL);
$('#btn-flip').addEventListener('click', flipP);
$('#btn-place').addEventListener('click', () => placeSelected());

function rejectFeedback(msg) {
  sfx.invalid();
  vibrate([25, 40, 25]);
  const wrap = $('#board-wrap');
  wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake');
  if (msg) toast(msg, true);
}

function placeSelected() {
  if (!isMyTurn() || !S.sel) return;
  const cells = ghostCells();
  if (!cells) return;
  const g = S.game;
  const move = { pieceId: S.sel.pieceId, cells };
  const err = validateMove(g, move);
  if (err) { rejectFeedback(err); return; }

  S.sel = null;
  S.ghostPos = null;
  if (S.mode === 'online') {
    // Application immédiate (optimiste), confirmée ensuite par le serveur.
    S.game = structuredClone(g);
    applyMove(S.game, move);
    S.pending = true;
    netSend({ t: 'move', move });
    onGameUpdate();
  } else {
    applyMove(g, move);
    onGameUpdate();
  }
}

// ----------------------------------------------------------------------
// Pointeur sur le plateau (souris, doigt, stylet)
// ----------------------------------------------------------------------
const canvas = $('#board');
let drag = null;

function originAt(pos, cells) {
  const { w, h } = dims(cells);
  return clampOrigin(Math.round(pos.x - w / 2), Math.round(pos.y - h / 2), cells);
}

function setGhostPos(p) {
  if (S.ghostPos && p.x === S.ghostPos.x && p.y === S.ghostPos.y) return;
  S.ghostPos = p;
  if (S.pointerType !== 'mouse') { sfx.hover(); vibrate(3); }
  updateGhost();
  renderStatus();
}

canvas.addEventListener('pointerdown', e => {
  S.pointerType = e.pointerType || 'mouse';
  sfx.unlock();
  if (!S.game) return;
  if (!isMyTurn()) return;
  if (!S.sel) { toast('Choisis une pièce dans ta réserve 👇'); return; }
  const pos = board.cellFromPoint(e.clientX, e.clientY);
  if (S.pointerType === 'mouse') {
    if (e.button === 2) return;
    setGhostPos(originAt(pos, selCells()));
    drag = { mouse: true, moved: false };
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  // Au doigt : si on touche loin de la pièce, elle saute sous le doigt ; sinon on la fait glisser.
  const cells = ghostCells();
  let near = false;
  if (cells) near = cells.some(([x, y]) => Math.abs(x + 0.5 - pos.x) < 2.5 && Math.abs(y + 0.5 - pos.y) < 2.5);
  if (!near) setGhostPos(originAt(pos, selCells()));
  drag = { start: pos, origin: { ...S.ghostPos }, moved: false };
});

canvas.addEventListener('pointermove', e => {
  if (!S.game || !S.sel || !isMyTurn()) return;
  const pos = board.cellFromPoint(e.clientX, e.clientY);
  if (e.pointerType === 'mouse') {
    S.pointerType = 'mouse';
    setGhostPos(originAt(pos, selCells()));
    return;
  }
  if (!drag || drag.mouse) return;
  const dx = Math.round(pos.x - drag.start.x), dy = Math.round(pos.y - drag.start.y);
  if (dx || dy) drag.moved = true;
  setGhostPos(clampOrigin(drag.origin.x + dx, drag.origin.y + dy, selCells()));
});

canvas.addEventListener('pointerup', e => {
  const d = drag;
  drag = null;
  if (!d || !S.sel || !isMyTurn()) return;
  if (d.mouse && e.button === 0) {
    if (ghostValid()) placeSelected();
    else rejectFeedback(S.game.placed[S.game.turn] === 0 ? 'Ta première pièce doit couvrir ton coin.' : 'Un coin doit toucher ta couleur, jamais un côté.');
  }
});
canvas.addEventListener('pointercancel', () => { drag = null; });

canvas.addEventListener('pointerleave', e => {
  if (e.pointerType === 'mouse' && S.ghostPos) { S.ghostPos = null; updateGhost(); }
});

canvas.addEventListener('wheel', e => {
  if (!S.sel) return;
  e.preventDefault();
  if (e.deltaY > 0) rotR(); else rotL();
}, { passive: false });

canvas.addEventListener('contextmenu', e => { e.preventDefault(); if (S.sel) rotR(); });

document.addEventListener('keydown', e => {
  if (S.screen !== 'game' || e.target.tagName === 'INPUT' || !$('#modal').hidden) {
    if (e.key === 'Escape' && !$('#modal').hidden && $('#modal').dataset.closable) closeModal();
    return;
  }
  const k = e.key.toLowerCase();
  if (k === 'r') rotR();
  else if (k === 'q' || k === 'e') rotL();
  else if (k === 'f' || k === 'x') flipP();
  else if (k === 'escape') { S.sel = null; S.ghostPos = null; refreshUI(); }
  else if (k === 'enter' || k === ' ') { e.preventDefault(); if (S.sel && ghostValid()) placeSelected(); else if (S.sel) rejectFeedback(); }
  else if (k.startsWith('arrow') && S.sel) {
    e.preventDefault();
    S.pointerType = 'keyboard';
    const cells = selCells();
    const p = S.ghostPos || originAt({ x: N / 2, y: N / 2 }, cells);
    const dx = k === 'arrowleft' ? -1 : k === 'arrowright' ? 1 : 0;
    const dy = k === 'arrowup' ? -1 : k === 'arrowdown' ? 1 : 0;
    setGhostPos(clampOrigin(p.x + dx, p.y + dy, cells));
  }
});

// ----------------------------------------------------------------------
// Barre du haut, menu, son, émoticônes
// ----------------------------------------------------------------------
function updateSoundBtn() { $('#btn-sound').textContent = sfx.isMuted() ? '🔇' : '🔊'; }
updateSoundBtn();
$('#btn-sound').addEventListener('click', () => {
  sfx.unlock();
  sfx.setMuted(!sfx.isMuted());
  updateSoundBtn();
  sfx.click();
});

$('#btn-menu').addEventListener('click', () => {
  sfx.click();
  const online = S.mode === 'online';
  const isHost = online && S.room && S.room.host === S.mySeat;
  let extra = '';
  if (online && S.room && S.mySeat >= 0 && !S.game.finished) {
    S.room.seats.forEach((s, i) => {
      if (s.type === 'human' && !s.connected) {
        extra += `<button class="btn secondary" data-replace="${i}">🤖 Remplacer ${esc(s.name)} par une IA</button>`;
      }
    });
  }
  if (online && S.room) extra = `<p class="hint center">Code de la partie : <b>${S.room.code}</b></p>` + extra;
  openModal(`<h2>Menu</h2><div class="menu-list">
    ${extra}
    <button class="btn secondary" data-act="rules">📖 Règles du jeu</button>
    ${!online ? '<button class="btn secondary" data-act="restart">🔄 Recommencer</button>' : ''}
    ${isHost ? '<button class="btn secondary" data-act="lobby">↩ Retour au salon</button>' : ''}
    <button class="btn secondary" data-act="quit">🚪 Quitter la partie</button>
  </div>`);
  $('#modal-body').onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    sfx.click();
    if (b.dataset.replace) { netSend({ t: 'setSeat', seat: +b.dataset.replace, type: 'ai', aiLevel: 'medium' }); closeModal(); }
    else if (b.dataset.act === 'rules') showRules();
    else if (b.dataset.act === 'restart') { if (confirm('Recommencer la partie ?')) startLocal(); }
    else if (b.dataset.act === 'lobby') { netSend({ t: 'backToLobby' }); closeModal(); }
    else if (b.dataset.act === 'quit') { if (confirm('Quitter la partie ?')) quitGame(); }
  };
});

$('#emotes').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  netSend({ t: 'emote', e: b.textContent });
});

function showEmote(seat, emoji) {
  const chip = $('#players').children[seat];
  if (!chip) return;
  sfx.emote();
  const pop = document.createElement('span');
  pop.className = 'emote-pop';
  pop.textContent = emoji;
  chip.appendChild(pop);
  setTimeout(() => pop.remove(), 2000);
}

// ======================================================================
// Réseau (WebSocket)
// ======================================================================
const net = { ws: null, code: null, token: null, retry: 0, wantOpen: false, queue: [], badEl: null };

function netOpen() {
  net.wantOpen = true;
  if (!net.ws || net.ws.readyState > 1) connect();
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws`);
  net.ws = ws;
  ws.onopen = () => {
    net.retry = 0;
    setConnBad(false);
    S.pending = false; // l'état renvoyé par le serveur fait foi après une reconnexion
    if (net.code && !net.queue.some(m => m.t === 'join' || m.t === 'create')) {
      ws.send(JSON.stringify({ t: 'join', code: net.code, name: myName(), token: net.token }));
    }
    for (const m of net.queue.splice(0)) ws.send(JSON.stringify(m));
  };
  ws.onmessage = ev => {
    let msg; try { msg = JSON.parse(ev.data); } catch { return; }
    onNet(msg);
  };
  ws.onclose = () => {
    if (net.ws !== ws || !net.wantOpen) return;
    setConnBad(true);
    const wait = Math.min(5000, 400 * 2 ** net.retry++);
    setTimeout(() => { if (net.wantOpen && net.ws === ws) connect(); }, wait);
  };
}

function setConnBad(bad) {
  if (bad && !net.badEl) {
    net.badEl = document.createElement('div');
    net.badEl.className = 'conn-bad';
    net.badEl.textContent = '⚡ Connexion perdue, reconnexion…';
    document.body.appendChild(net.badEl);
  } else if (!bad && net.badEl) { net.badEl.remove(); net.badEl = null; }
}

function netSend(msg) {
  if (net.ws && net.ws.readyState === 1) net.ws.send(JSON.stringify(msg));
  else { net.queue.push(msg); netOpen(); }
}

function leaveOnline() {
  if (net.ws && net.ws.readyState === 1) net.ws.send(JSON.stringify({ t: 'leave' }));
  if (net.code) localStorage.removeItem('blokus.tok.' + net.code);
  net.wantOpen = false;
  net.code = null;
  net.token = null;
  net.queue = [];
  try { net.ws && net.ws.close(); } catch { /* déjà fermé */ }
  net.ws = null;
  setConnBad(false);
  S.room = null; S.game = null; S.mySeat = -1; S.pending = false;
  history.replaceState(null, '', '/');
  show('home');
}

function onNet(msg) {
  switch (msg.t) {
    case 'joined':
      net.code = msg.code;
      net.token = msg.token;
      S.mySeat = msg.seat;
      localStorage.setItem('blokus.tok.' + msg.code, msg.token);
      history.replaceState(null, '', `/?room=${msg.code}`);
      break;

    case 'room': onRoom(msg.room); break;

    case 'error':
      toast(msg.msg, true);
      sfx.invalid();
      if (msg.fatal) {
        localStorage.removeItem('blokus.tok.' + net.code);
        leaveOnline();
      } else if (S.pending && S.serverGame) {
        S.pending = false;
        S.game = structuredClone(S.serverGame);
        S.seenHistory = S.game.history.length;
        board.setBoard(S.game.board);
        refreshUI();
      }
      break;

    case 'toast': toast(msg.msg); break;
    case 'emote': showEmote(msg.seat, msg.e); break;
    case 'kicked':
      toast('Tu as été retiré de la partie.', true);
      leaveOnline();
      break;
  }
}

function onRoom(room) {
  S.room = room;
  S.mode = 'online';
  S.seats = room.seats;
  if (room.status === 'lobby') {
    S.game = null; S.serverGame = null; S.pending = false;
    clearTimeout(S.aiTimer);
    if (S.screen === 'game') closeModal();
    renderLobby();
    if (S.screen !== 'lobby') show('lobby');
    return;
  }
  S.serverGame = room.game;
  const fresh = S.screen !== 'game';
  if (S.pending && S.game && room.game.history.length < S.game.history.length) {
    // Le serveur n'a pas encore traité notre coup : on garde l'état local.
  } else {
    S.pending = false;
    S.game = room.game;
  }
  if (fresh) {
    // Arrivée en cours de partie (ou lancement) : pas de rejeu des anciens coups.
    enterGame(room.game.history.length === 0);
    if (room.game.history.length) {
      const last = [...room.game.history].reverse().find(ev => !ev.pass);
      if (last) board.setLastMove(last.cells);
    }
    return;
  }
  onGameUpdate();
}

// ======================================================================
// Mise à l'échelle du plateau
// ======================================================================
function fitBoard() {
  const wrap = $('#board-wrap');
  const r = wrap.getBoundingClientRect();
  const size = Math.floor(Math.min(r.width, r.height));
  if (size > 50) board.resize(size);
}
new ResizeObserver(fitBoard).observe($('#board-wrap'));
window.addEventListener('orientationchange', () => setTimeout(fitBoard, 300));

// ======================================================================
// Fond animé : pièces qui flottent
// ======================================================================
(function background() {
  const cv = $('#bg-canvas');
  const ctx = cv.getContext('2d');
  let W, H, dpr, items = [];
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = cv.width = innerWidth * dpr;
    H = cv.height = innerHeight * dpr;
  }
  resize();
  addEventListener('resize', resize);
  const count = innerWidth < 600 ? 9 : 16;
  for (let i = 0; i < count; i++) items.push(spawn(true));
  function spawn(initial) {
    const p = PIECES[Math.floor(Math.random() * PIECES.length)];
    const cells = transform(p.cells, Math.floor(Math.random() * 4), Math.random() < 0.5);
    const color = Math.floor(Math.random() * 4);
    const s = (14 + Math.random() * 18) * dpr;
    // Rendu une seule fois dans une image hors écran (plus léger sur mobile).
    const { w, h } = dims(cells);
    const pad = s * 0.4;
    const sprite = document.createElement('canvas');
    sprite.width = w * s + pad * 2; sprite.height = h * s + pad * 2;
    const sc = sprite.getContext('2d');
    for (const [x, y] of cells) drawTile(sc, pad + x * s, pad + y * s, s, color);
    return {
      sprite,
      x: Math.random() * W,
      y: initial ? Math.random() * H : H + 100 * dpr,
      vy: (0.15 + Math.random() * 0.35) * dpr,
      vx: (Math.random() - 0.5) * 0.2 * dpr,
      a: Math.random() * Math.PI * 2,
      va: (Math.random() - 0.5) * 0.004,
    };
  }
  function frame() {
    if (!document.body.classList.contains('in-game') && !document.hidden) {
      ctx.clearRect(0, 0, W, H);
      items.forEach((it, i) => {
        it.y -= it.vy; it.x += it.vx; it.a += it.va;
        if (it.y < -150 * dpr) items[i] = spawn(false);
        ctx.save();
        ctx.translate(it.x, it.y);
        ctx.rotate(it.a);
        ctx.drawImage(it.sprite, -it.sprite.width / 2, -it.sprite.height / 2);
        ctx.restore();
      });
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();

// ======================================================================
// Confettis de victoire
// ======================================================================
function confetti() {
  const cv = $('#fx-canvas');
  const ctx = cv.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  const parts = [];
  for (let i = 0; i < 180; i++) {
    const fromLeft = i % 2 === 0;
    parts.push({
      x: (fromLeft ? 0 : innerWidth) * dpr,
      y: innerHeight * 0.7 * dpr,
      vx: (fromLeft ? 1 : -1) * (4 + Math.random() * 9) * dpr,
      vy: -(8 + Math.random() * 12) * dpr,
      s: (6 + Math.random() * 8) * dpr,
      c: COLORS[i % 4],
      a: Math.random() * 6, va: (Math.random() - 0.5) * 0.4,
    });
  }
  const t0 = performance.now();
  (function step(t) {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.35 * dpr; p.vx *= 0.985; p.a += p.va;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
      ctx.fillStyle = p.c.hex; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      ctx.fillStyle = p.c.light; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 6);
      ctx.restore();
    }
    if (t - t0 < 4500) requestAnimationFrame(step);
    else ctx.clearRect(0, 0, cv.width, cv.height);
  })(t0);
}

// ======================================================================
// Démarrage : lien d'invitation ?room=CODE
// ======================================================================
(function boot() {
  const code = new URLSearchParams(location.search).get('room');
  if (code) {
    $('#input-code').value = code.toUpperCase();
    if (myName()) joinRoom(code);
    else { toast('Choisis un pseudo puis appuie sur Rejoindre 🎲'); $('#input-name').focus(); }
  }
})();

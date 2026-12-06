import { BOARD_SIZE, COLORS, PIECES, ALL_PIECES, PIECE_BY_ID, POWERS, transform, shapeKey } from './shared/pieces.js';
import {
  createGame, validateMove, applyMove, canPlace, getAnchors, generateMoves, seatColors, gameSeatColors, colorScore,
  sizeOf, hasAnyMove, advanceTurn, WATER,
} from './shared/game.js';
import {
  PLAYER, ENEMY, TRAITS, BIOMES, foeNames, PERKS, RARITY, TIER_LABEL, QUESTS, QUEST_DEFS, POWERS_KEYS, rollShop, rerollPrice,
  priceOf, applyOffer, newRun, loadRun, saveRun, clearRun, bestLevel, recordBest, fightSetup, fightScore, settleFight,
  questProgress, questsReached, breakerPath, blastCells, enemyDeckFor, foeStarts, TREE, ROCK,
} from './rogue.js';

// Taille du plateau de la partie en cours (20 en classique, plus petit en aventure).
let N = BOARD_SIZE;
import { chooseMove, AI_LEVELS, pickAiName } from './shared/ai.js';
import * as sfx from './audio.js';
import { BoardView, drawTile, paintScenery } from './board.js';
import { EMOTES } from './shared/emotes.js';
import { botSnapshot, botReactions, pickBotEmotes, SLOW_TURN_MS, slowEmote } from './shared/botchat.js';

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
  clockOffset: 0,        // horloge du serveur - horloge locale (chrono)
  botLast: {},           // dernière réaction de chaque IA (partie locale)
  slowTimer: null,
  slowKey: null,
  pointerType: matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse',
  local: {
    numPlayers: 2,
    double: false,
    seats: [
      { type: 'human', name: '', aiLevel: 'medium', colorPref: -1 },
      { type: 'ai', name: '', aiLevel: 'medium', colorPref: -1 },
      { type: 'ai', name: '', aiLevel: 'medium', colorPref: -1 },
      { type: 'ai', name: '', aiLevel: 'medium', colorPref: -1 },
    ],
  },
};

const board = new BoardView($('#board'));

// Retient le dernier type de pointeur utilisé (souris ou doigt) pour adapter les contrôles.
document.addEventListener('pointerdown', e => { if (e.pointerType) S.pointerType = e.pointerType; }, true);

// ======================================================================
// Utilitaires d'interface
// ======================================================================
// Paysage autour du plateau en mode aventure.
function setScenery(decor) {
  const on = !!decor;
  document.body.classList.toggle('scenic', on);
  if (!on) return;
  const key = decor.biome + '|' + innerWidth + 'x' + innerHeight + '|' + (S.game ? S.game.id : '');
  if (key === S.sceneryKey) return;
  S.sceneryKey = key;
  paintScenery($('#scenery'), decor.biome, (S.game && S.game.size) || 1);
}
addEventListener('resize', () => { if (document.body.classList.contains('scenic') && S.game && S.game.decor) setScenery(S.game.decor); });

function show(screen) {
  S.screen = screen;
  document.querySelectorAll('.screen').forEach(el => el.classList.toggle('active', el.id === 'screen-' + screen));
  document.body.classList.toggle('in-game', screen === 'game');
  if (screen === 'home') updateHomeRogue();
  if (screen !== 'game' && typeof setDarkFoes === 'function') { setDarkFoes(false); document.body.classList.remove('scenic'); }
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
  const V = Math.max(5, w, h);
  const ox = (V - w) / 2, oy = (V - h) / 2;
  const rects = cells.map(([x, y]) =>
    `<rect x="${x + ox + 0.06}" y="${y + oy + 0.06}" width="0.88" height="0.88" rx="0.2" fill="url(#pg${color})" stroke="rgba(255,255,255,.35)" stroke-width="0.06"/>`
  ).join('');
  return `<svg viewBox="0 0 ${V} ${V}">${rects}</svg>`;
}

// Dégradés partagés par toutes les vignettes.
const DEFS_SVG = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
DEFS_SVG.setAttribute('width', '0'); DEFS_SVG.setAttribute('height', '0');
DEFS_SVG.style.position = 'absolute';
document.body.prepend(DEFS_SVG);
function renderDefs() {
  const defs = COLORS.map(c => `<linearGradient id="pg${c.id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.light}"/><stop offset=".45" stop-color="${c.hex}"/><stop offset="1" stop-color="${c.dark}"/></linearGradient>`).join('')
    + '<linearGradient id="pggold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe680"/><stop offset=".45" stop-color="#f5b800"/><stop offset="1" stop-color="#a86b00"/></linearGradient>';
  DEFS_SVG.innerHTML = `<defs>${defs}</defs>`;
}
renderDefs();

// Couleurs « badass » des adversaires de l'aventure : noir et violets sombres, avec un liseré lumineux.
const CLASSIC_COLORS = COLORS.map(c => ({ ...c, rim: undefined }));
const DARK_COLORS = {
  2: { name: 'Noir', hex: '#2b2735', light: '#6c6585', dark: '#0a090e', rim: '#b48cff' },
  1: { name: 'Violet nuit', hex: '#4c1d7a', light: '#9b62d8', dark: '#1d0733', rim: '#d0a4ff' },
  3: { name: 'Prune', hex: '#5c1240', light: '#a8457f', dark: '#22041a', rim: '#ff7ac8' },
};
function setDarkFoes(on) {
  if (!!S.darkFoes === on) return;
  S.darkFoes = on;
  for (const c of [1, 2, 3]) Object.assign(COLORS[c], on ? DARK_COLORS[c] : CLASSIC_COLORS[c]);
  renderDefs();
  board.sprites = {};
  board.bg = null;
  board.invalidate();
}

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
  2: 'Duel : bleu contre rouge, chacun part d\'un coin opposé avec deux jeux de pièces (42 pièces).',
  '2x': 'Chaque joueur contrôle deux couleurs : bleu + rouge contre jaune + vert. Les scores s\'additionnent.',
  3: 'Bleu, jaune et rouge s\'affrontent ; le vert n\'est pas joué.',
  4: 'Une couleur par joueur.',
};
const RANDOM_HINT = ' 🎨 Choisis ta couleur, ou laisse 🎲 le hasard décider.';
const COLOR_EMOJI = ['🔵', '🟡', '🔴', '🟢'];
const setName = set => set.map(c => COLORS[c].name).join(' + ');
const setEmoji = set => set.map(c => COLOR_EMOJI[c]).join('');

// Sélecteur de couleur d'un siège (ou simple texte si on ne peut pas le modifier).
function colorPicker(i, pref, prefs, sets, editable) {
  if (!editable) {
    return `<small class="color-fixed">${pref >= 0 ? setEmoji(sets[pref]) + ' ' + setName(sets[pref]) : '🎲 ' + (sets[0].length > 1 ? '2 couleurs au hasard' : 'Couleur au hasard')}</small>`;
  }
  const opts = [`<option value="-1"${pref < 0 ? ' selected' : ''}>🎲 Au hasard</option>`]
    .concat(sets.map((set, k) => {
      const taken = prefs.some((p, j) => j !== i && p === k);
      return `<option value="${k}"${pref === k ? ' selected' : ''}${taken ? ' disabled' : ''}>${setEmoji(set)} ${setName(set)}${taken ? ' (pris)' : ''}</option>`;
    }));
  return `<select class="color-pick" data-color="${i}" aria-label="Couleur">${opts.join('')}</select>`;
}

function aiOptions(sel) {
  return Object.entries(AI_LEVELS).map(([k, v]) => `<option value="ai:${k}"${sel === 'ai:' + k ? ' selected' : ''}>🤖 IA ${v}</option>`).join('');
}

function renderLobby() {
  const online = S.mode === 'online';
  const room = S.room;
  const n = online ? room.numPlayers : S.local.numPlayers;
  const double = n === 2 && !!(online ? room.double : S.local.double);
  if (!online) {
    // Chaque IA locale reçoit un prénom (de l'âge correspondant à son niveau).
    for (const s of S.local.seats) {
      if (s.type === 'ai' && !s.aiName) s.aiName = pickAiName(s.aiLevel, S.local.seats.filter(o => o !== s && o.type === 'ai').map(o => o.aiName));
    }
  }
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
  $('#np-hint').textContent = NP_HINTS[double ? '2x' : n] + RANDOM_HINT;

  const cols = seatColors(n, double);
  const list = $('#seat-list');
  list.innerHTML = '';
  for (let i = 0; i < n; i++) {
    const li = document.createElement('li');
    li.className = 'seat';
    li.style.animationDelay = i * 0.05 + 's';
    const seatsSrc = online ? room.seats : S.local.seats;
    const prefs = seatsSrc.slice(0, n).map(x => (x.colorPref ?? -1));
    const pref = prefs[i];
    const dots = `<div class="dots">${pref >= 0 ? cols[pref].map(c => dotHTML(c)).join('') : cols[i].map(() => '<span class="dot rand">?</span>').join('')}</div>`;

    if (!online) {
      const s = S.local.seats[i];
      const val = s.type === 'human' ? 'human' : 'ai:' + s.aiLevel;
      li.innerHTML = `${dots}
        <div class="who">${s.type === 'human'
          ? `<input data-name="${i}" maxlength="16" placeholder="Joueur ${i + 1}" value="${esc(s.name)}">`
          : `<b>🤖 ${esc(s.aiName)}</b>`}
          ${colorPicker(i, pref, prefs, cols, true)}</div>
        <select data-seat="${i}"><option value="human"${val === 'human' ? ' selected' : ''}>👤 Humain</option>${aiOptions(val)}</select>`;
    } else {
      const s = room.seats[i];
      const isMe = i === S.mySeat;
      const canColor = (isMe && s.type === 'human') || (canEdit && s.type === 'ai');
      let label, sub = '', control = '';
      if (s.type === 'human') {
        label = `${esc(s.name)}${isMe ? ' <span class="badge">toi</span>' : ''}${i === room.host ? ' <span class="badge">hôte</span>' : ''}`;
        if (!s.connected) sub = '<small>déconnecté</small>';
        if (canEdit && !isMe) control = `<select data-seat="${i}"><option value="keep" selected>👤 Ami</option><option value="kick">✕ Retirer</option></select>`;
      } else if (s.type === 'ai') {
        label = `🤖 ${esc(s.name)}`;
        if (canEdit) control = `<select data-seat="${i}"><option value="open">👤 Place pour un ami</option>${aiOptions('ai:' + s.aiLevel)}</select>`;
      } else {
        label = 'En attente d\'un ami';
        li.classList.add('waiting');
        if (canEdit) control = `<select data-seat="${i}"><option value="open" selected>👤 Place pour un ami</option>${aiOptions('')}</select>`;
      }
      const picker = s.type === 'open' ? '' : colorPicker(i, pref, prefs, cols, canColor);
      li.innerHTML = `${dots}<div class="who"><b>${label}</b>${picker}${sub}</div>${control}`;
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
  else { S.local.numPlayers = n; S.local.seats.forEach(x => { x.colorPref = -1; }); renderLobby(); }
});

$('#double-select').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const double = b.dataset.double === '1';
  sfx.click();
  if (S.mode === 'online') netSend({ t: 'setDouble', double });
  else { S.local.double = double; S.local.seats.forEach(x => { x.colorPref = -1; }); renderLobby(); }
});

$('#seat-list').addEventListener('change', e => {
  const pick = e.target.closest('select[data-color]');
  if (pick) {
    const i = +pick.dataset.color, k = +pick.value;
    sfx.click();
    if (S.mode === 'online') netSend({ t: 'setColor', seat: i, k });
    else { S.local.seats[i].colorPref = k; renderLobby(); }
    return;
  }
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
      else {
        const level = v.slice(3);
        if (s.type !== 'ai' || s.aiLevel !== level || !s.aiName) {
          s.aiName = pickAiName(level, S.local.seats.filter(o => o !== s && o.type === 'ai').map(o => o.aiName));
        }
        s.type = 'ai'; s.aiLevel = level;
      }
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
  S.solo = null;
  setDarkFoes(false);
  const n = S.local.numPlayers;
  S.seats = S.local.seats.slice(0, n).map((s, i) => ({
    type: s.type,
    aiLevel: s.aiLevel,
    connected: true,
    name: s.type === 'ai' ? s.aiName : (s.name || `Joueur ${i + 1}`),
  }));
  S.game = createGame(n, { double: S.local.double, shuffle: true, prefs: S.local.seats.slice(0, n).map(x => x.colorPref) });
  S.clockOffset = 0;
  S.botLast = {};
  enterGame(true);
}

// Applique un coup en partie locale ; les IA peuvent réagir avec un smiley.
function localApply(g, move) {
  const snap = botSnapshot(g);
  const mover = g.turn;
  const solo = S.solo && mover === PLAYER;
  if (solo) S.solo.undoSnap = { g: structuredClone(g), q: structuredClone(S.solo.q) };
  applyMove(g, move);
  let fx = null;
  if (solo) {
    fx = soloQuests(g, move);
    const so = S.solo;
    // Tu rejoues ? (double tour, grasse matinée, quête, glaçon, ère glaciaire)
    const reason = so.armed ? (so.armed === true ? 'double' : 'late') : fx.again ? 'quest' : so.extraTurns > 0 ? 'ice' : null;
    if (reason && !g.finished && g.remaining[PLAYER].length && hasAnyMove(g, PLAYER)) {
      if (reason === 'double') so.charges.double--;
      if (reason === 'double' || reason === 'late') so.armed = false;
      if (reason === 'ice') so.extraTurns--;
      g.out[PLAYER] = false;
      g.turn = PLAYER;
      g.turnStart = Date.now();
      if (reason === 'double') fx.msgs.push('⏩ Double tour !');
      if (reason === 'late') fx.msgs.push('😪 Ils dorment encore : pose une autre pièce !');
      if (reason === 'ice') fx.msgs.push('❄️ Ère glaciaire : tu rejoues !');
    } else if (reason === 'late' || reason === 'double') so.armed = false;
    fixTurn(g);
  }
  onGameUpdate();
  if (fx) playQuestFx(fx);
  const later = Math.max(0, S.animUntil - performance.now());
  for (const r of pickBotEmotes(botReactions(g, snap, mover), seat => S.seats[seat] && S.seats[seat].type === 'ai', S.botLast)) {
    setTimeout(() => { if (S.game === g && S.screen === 'game') showEmote(r.seat, r.e); }, later + r.delay);
  }
}

// Une IA s'impatiente si un humain réfléchit trop longtemps.
function scheduleSlow() {
  const g = S.game;
  const key = S.mode === 'local' && g && !g.finished ? g.id + ':' + g.history.length : null;
  if (key === S.slowKey) return;
  S.slowKey = key;
  clearTimeout(S.slowTimer);
  if (!key) return;
  const ais = S.seats.map((x, i) => (x.type === 'ai' ? i : -1)).filter(i => i >= 0);
  if (!ais.length || S.seats[g.colorOwner[g.turn]].type !== 'human') return;
  S.slowTimer = setTimeout(() => {
    if (S.slowKey === key && S.screen === 'game') showEmote(ais[Math.floor(Math.random() * ais.length)], slowEmote());
  }, SLOW_TURN_MS);
}

function scheduleLocalAi() {
  clearTimeout(S.aiTimer);
  const g = S.game;
  if (S.mode !== 'local' || !g || g.finished) return;
  const seat = S.seats[g.colorOwner[g.turn]];
  if (seat.type !== 'ai') return;
  const wait = Math.max(0, S.animUntil - performance.now()) + 350 + Math.random() * 400;
  S.aiTimer = setTimeout(() => {
    if (S.mode !== 'local' || S.game !== g || g.finished) return;
    const move = chooseMove(g, g.turn, seat.aiLevel);
    if (!move) return;
    // L'IA montre sa pièce un instant avant de la poser.
    board.setRemoteGhost({ cells: move.cells, color: g.turn, valid: true, name: seat.name });
    const hist = g.history.length;
    S.aiTimer = setTimeout(() => {
      if (S.mode !== 'local' || S.game !== g || g.finished || g.history.length !== hist) return;
      localApply(g, move);
    }, 550);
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
  N = sizeOf(S.game);
  board.setLayout(N, S.game.starts
    ? S.game.colorsInPlay.flatMap(c => S.game.starts[c].map(([x, y]) => ({ c, x, y })))
    : null);
  board.setDecor(S.game.decor || null);
  setScenery(S.game.decor || null);
  board.setColorsInPlay(S.game.colorsInPlay);
  board.setBoard(S.game.board);
  board.setLastMove(null);
  board.setGhost(null);
  board.setRemoteGhost(null);
  hover.last = '';
  trayState.color = null;
  $('#emotes').hidden = S.mode !== 'online' || S.mySeat < 0;
  $('#solo-bar').hidden = !S.solo;
  show('game');
  if (fresh) announceColors();
  if (S.pointerType !== 'mouse' && !sessionStorage.getItem('blokus.hintOpp')) {
    sessionStorage.setItem('blokus.hintOpp', '1');
    setTimeout(() => toast('Astuce : touche un joueur en haut pour voir ses pièces 👀'), 1800);
  }
  onGameUpdate();
}

// Dit à chacun quelle(s) couleur(s) le tirage au sort lui a donné.
function announceColors() {
  if (S.solo) return;
  const cols = gameSeatColors(S.game);
  let seat = S.mode === 'online' ? S.mySeat : -1;
  if (S.mode === 'local') {
    const humans = S.seats.map((x, i) => (x.type === 'human' ? i : -1)).filter(i => i >= 0);
    if (humans.length === 1) seat = humans[0];
  }
  if (seat < 0 || !cols[seat]) return;
  const src = S.mode === 'online' ? (S.room && S.room.seats[seat]) : S.local.seats[seat];
  if (src && src.colorPref >= 0) return; // couleur choisie : pas de surprise à annoncer
  const names = cols[seat].map(c => COLORS[c].name).join(' + ');
  setTimeout(() => toast(`🎲 Tirage au sort : tu joues ${names} !`), 300);
}

function ownerSeat(color) { return S.game.colorOwner[color]; }

function controllable(color) {
  if (!S.game || color == null) return false;
  const seat = ownerSeat(color);
  if (S.mode === 'online') return seat === S.mySeat;
  return S.seats[seat] && S.seats[seat].type === 'human';
}

function isMyTurn() {
  return S.game && !S.game.finished && controllable(S.game.turn) && !S.pending && !(S.solo && S.solo.busy);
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
  if (S.solo) return soloScore(gameSeatColors(S.game)[seat][0]).total;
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
    const done = cs.every(c => g.out[c]);
    const out = done && cs.some(c => g.remaining[c].length > 0) && !g.finished; // bloqué
    const allPlaced = cs.every(c => g.remaining[c].length === 0);
    const sc = seatScore(i);
    chip.classList.toggle('turn', i === turnSeat);
    if (out && !chip.classList.contains('off')) {
      // Animation « tampon » au moment où le joueur est bloqué.
      chip.classList.add('just-off');
      setTimeout(() => chip.classList.remove('just-off'), 700);
    }
    chip.classList.toggle('off', out);
    chip.classList.toggle('me', S.mode === 'online' && i === S.mySeat);
    if (i === turnSeat) chip.style.setProperty('--turn-color', COLORS[g.turn].hex);
    const badge = s.type === 'ai' ? '🤖 ' : (S.mode === 'online' && !s.connected ? '⚠️ ' : '');
    const html = `<div class="dots">${cs.map(c => dotHTML(c, cs.length > 1)).join('')}</div>
      <div class="meta"><span class="nm">${badge}${esc(s.name)}</span><span class="sc">${sc > 0 ? '+' : ''}${sc} pts${out ? ' · 🚫 bloqué' : allPlaced ? ' · ✨' : ''}</span><span class="tm"></span></div>`;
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
  tray.classList.toggle('out', !g.finished && g.out[color] && g.remaining[color].length > 0);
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
  for (const p of ALL_PIECES) {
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
  // Nombre d'exemplaires restants (2 en duel au départ).
  const counts = {};
  for (const id of g.remaining[color]) counts[id] = (counts[id] || 0) + 1;
  for (const [id, btn] of trayState.buttons) {
    btn.classList.toggle('sel', !!S.sel && S.sel.pieceId === id);
    const p = PIECE_BY_ID[id];
    const cells = S.sel && S.sel.pieceId === id ? selCells() : p.cells;
    const n = counts[id] || 0;
    const gm = goldMult(color, id);
    const html = pieceSVG(cells, color) + `<span class="pts${gm > 1 ? ' gold' : ''}">${gm > 1 ? '💰' : ''}+${p.size * gm}</span>` + (n > 1 ? `<span class="count">×${n}</span>` : '') + (p.power ? `<span class="pw" title="${esc(POWERS[p.power].desc)}">${POWERS[p.power].icon}</span>` : '');
    if (btn.dataset.svg !== html) {
      // Un exemplaire vient d'être posé : petit rebond.
      if (btn.dataset.count && +btn.dataset.count > n) {
        btn.classList.remove('used'); void btn.offsetWidth; btn.classList.add('used');
      }
      btn.innerHTML = html;
      btn.dataset.svg = html;
      btn.dataset.count = n;
    }
  }
}

function renderStatus() {
  const g = S.game;
  const el = $('#status');
  if (g.finished) { el.innerHTML = '<b>Partie terminée !</b>'; return; }
  const mine = g.colorsInPlay.filter(c => controllable(c));
  if (mine.length && mine.every(c => g.out[c]) && mine.some(c => g.remaining[c].length > 0)) {
    el.innerHTML = '🚫 <b>Tu ne peux plus jouer.</b> Les autres continuent…';
    $('#btn-place').disabled = true;
    return;
  }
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

// Points lumineux : uniquement les coins où une pièce de ma réserve peut vraiment être posée
// (seulement la pièce en main si j'en ai une). Avant, tous les coins libres s'affichaient,
// même ceux où plus aucune pièce restante ne rentrait.
const anchorCache = { key: '', cells: [] };
function renderAnchors() {
  const g = S.game;
  if (!isMyTurn()) { board.setAnchors(null); return; }
  const key = `${g.id}:${g.history.length}:${g.turn}:${S.sel ? S.sel.pieceId : ''}`;
  if (key !== anchorCache.key) {
    anchorCache.key = key;
    const anchors = new Set(getAnchors(g, g.turn).map(([x, y]) => y * N + x));
    const usable = new Set();
    for (const m of generateMoves(g, g.turn, S.sel ? { pieces: [S.sel.pieceId] } : {})) {
      for (const [x, y] of m.cells) if (anchors.has(y * N + x)) usable.add(y * N + x);
    }
    anchorCache.cells = [...usable].map(i => [i % N, Math.floor(i / N)]);
  }
  board.setAnchors(anchorCache.cells, g.turn);
}

// Couleurs bloquées alors qu'il leur reste des pièces.
function blockedColors(g) {
  return g.colorsInPlay.filter(c => g.out[c] && g.remaining[c].length > 0);
}

// Mini-réserve d'une couleur (lecture seule), pièces en double regroupées.
function colorPiecesHTML(color) {
  const g = S.game;
  const counts = {};
  for (const id of g.remaining[color]) counts[id] = (counts[id] || 0) + 1;
  const ids = Object.keys(counts).map(Number).sort((a, b) => a - b);
  if (!ids.length) return '<p class="hint">Toutes les pièces sont posées ✨</p>';
  return `<div class="mini-tray">${ids.map(id =>
    `<button class="mini-piece" data-color="${color}" data-id="${id}" title="Pointer cette pièce : ${PIECE_BY_ID[id].name}">${pieceSVG(PIECE_BY_ID[id].cells, color)}${counts[id] > 1 ? `<span class="count">×${counts[id]}</span>` : ''}</button>`
  ).join('')}</div>`;
}

function colorSummary(color) {
  const g = S.game;
  const left = g.remaining[color].length;
  const sq = g.remaining[color].reduce((s, id) => s + PIECE_BY_ID[id].size, 0);
  return `${left} pièce${left > 1 ? 's' : ''} · ${sq} carré${sq > 1 ? 's' : ''}${g.out[color] && !g.finished ? ' · bloqué' : ''}`;
}

// Panneau des pièces adverses (ordinateur).
function renderOpponents() {
  const g = S.game;
  const mineColor = trayColor();
  const myOwner = mineColor != null ? g.colorOwner[mineColor] : -1;
  const colors = g.colorsInPlay.filter(c => g.colorOwner[c] !== myOwner);
  const html = colors.map(c => {
    const s = S.seats[g.colorOwner[c]] || { name: '' };
    const blocked = !g.finished && g.out[c] && g.remaining[c].length > 0;
    return `<div class="opp ${g.turn === c && !g.finished ? 'turn' : ''} ${blocked ? 'out' : ''}">
      <div class="opp-head">${dotHTML(c, true)} <b>${esc(s.name)}</b> <small>${colorSummary(c)}</small></div>
      ${colorPiecesHTML(c)}</div>`;
  }).join('');
  const el = $('#opp-panel');
  if (el.dataset.html !== html) { el.innerHTML = html ? `<p class="label">Pièces adverses</p>${html}` : ''; el.dataset.html = html; }
}

// Fenêtre avec les pièces d'un joueur (en touchant son nom en haut).
function showSeatPieces(seat) {
  const g = S.game;
  if (!g) return;
  const s = S.seats[seat] || { name: '' };
  const blocks = gameSeatColors(g)[seat].map(c => `
    <div class="opp ${!g.finished && g.out[c] && g.remaining[c].length > 0 ? 'out' : ''}"><div class="opp-head">${dotHTML(c, true)} <b>${COLORS[c].name}</b> <small>${colorSummary(c)}</small></div>
    ${colorPiecesHTML(c)}</div>`).join('');
  openModal(`<h2>Pièces de ${esc(s.name)}</h2><p class="hint" style="margin:-6px 0 12px">Touche une pièce pour la montrer aux autres 👉</p>${blocks}`);
}

// Pointer une pièce : tout le monde la voit clignoter, avec une bulle « Untel 👉 pièce ».
function pingPiece(color, pieceId) {
  showPiecePing(S.mode === 'online' ? S.mySeat : null, color, pieceId);
  if (S.mode === 'online' && net.ws && net.ws.readyState === 1) {
    net.ws.send(JSON.stringify({ t: 'pingPiece', color, pieceId }));
  }
}

function showPiecePing(seat, color, pieceId) {
  sfx.ping(seat !== S.mySeat);
  vibrate(20);
  const sel = `[data-id="${pieceId}"]`;
  const targets = [...document.querySelectorAll(`.mini-piece[data-color="${color}"]${sel}`)];
  if (trayState.color === color && trayState.buttons.has(pieceId)) targets.push(trayState.buttons.get(pieceId));
  for (const t of targets) { t.classList.remove('pinged'); void t.offsetWidth; t.classList.add('pinged'); }

  const who = seat != null && S.seats[seat] ? esc(S.seats[seat].name) : 'Toi';
  const note = document.createElement('div');
  note.className = 'ping-note';
  note.innerHTML = `<b>${who}</b> 👉 <span class="pn-piece">${pieceSVG(PIECE_BY_ID[pieceId].cells, color)}</span> <small>${COLORS[color].name}</small>`;
  document.querySelectorAll('.ping-note').forEach(n => n.remove());
  document.body.appendChild(note);
  setTimeout(() => note.remove(), 2600);
}

document.addEventListener('click', e => {
  const mp = e.target.closest('.mini-piece');
  if (!mp || !S.game) return;
  pingPiece(+mp.dataset.color, +mp.dataset.id);
});

$('#players').addEventListener('click', e => {
  const chip = e.target.closest('.pchip');
  if (!chip) return;
  sfx.click();
  showSeatPieces([...$('#players').children].indexOf(chip));
});

function refreshUI() {
  board.setOut(S.game.finished ? [] : blockedColors(S.game));
  renderPlayers();
  tickClock();
  renderSoloBar();
  renderTray();
  renderOpponents();
  renderStatus();
  renderAnchors();
  updateGhost();
}

// Analyse un coup : contacts avec l'adversaire, coins adverses supprimés, bonus final.
function placementEffects(g, events, i, firstIdx) {
  const ev = events[i];
  const owner = g.colorOwner[ev.c];
  // Plateau juste avant / juste après ce coup (on retire les coups suivants du même lot).
  const before = g.board.slice();
  for (let j = i; j < events.length; j++) {
    if (!events[j].pass) for (const [x, y] of events[j].cells) before[y * N + x] = -1;
  }
  const after = before.slice();
  for (const [x, y] of ev.cells) after[y * N + x] = ev.c;

  const opponents = g.colorsInPlay.filter(c => g.colorOwner[c] !== owner);

  // Contacts par un côté avec une couleur adverse.
  const contacts = [];
  for (const [x, y] of ev.cells) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const v = after[ny * N + nx];
      if (v >= 0 && opponents.includes(v)) contacts.push([[x, y], [nx, ny]]);
    }
  }

  // Coins d'accroche adverses détruits par ce coup.
  let lost = 0, victim = null, worst = 0;
  for (const c of opponents) {
    if (g.placed[c] === 0) continue;
    const a0 = getAnchors({ board: before, placed: g.placed, size: g.size, starts: g.starts }, c);
    const a1 = new Set(getAnchors({ board: after, placed: g.placed, size: g.size, starts: g.starts }, c).map(([x, y]) => y * N + x));
    const l = a0.filter(([x, y]) => !a1.has(y * N + x)).length;
    lost += l;
    if (l > worst) { worst = l; victim = c; }
  }

  // Bonus si c'était la toute dernière pièce de cette couleur.
  let bonus = 0;
  if (g.remaining[ev.c].length === 0 && !S.solo) {
    let last = -1;
    g.history.forEach((e, k) => { if (!e.pass && e.c === ev.c) last = k; });
    if (last === firstIdx + i) bonus = ev.p === 1 ? 20 : 15;
  }
  return { contacts, lost, victim, bonus };
}

// Joue les effets d'un coup au moment où la pièce touche le plateau.
function playEffects(ev, fx) {
  const size = ev.cells.length;
  const xs = ev.cells.map(q => q[0]), ys = ev.cells.map(q => q[1]);
  const cx = Math.max(1.5, Math.min(N - 1.5, (Math.min(...xs) + Math.max(...xs) + 1) / 2));
  const cy = Math.max(1, Math.min(...ys) + 0.2);
  const mine = S.mode === 'online' ? S.game && S.game.colorOwner[ev.c] === S.mySeat : controllable(ev.c);

  board.floatText(cx, cy, `+${size * goldMult(ev.c, ev.p)}`, ev.c, { scale: 0.8 + size * 0.09 });
  let pattern = mine ? [45 + size * 22] : [25];

  if (fx.contacts.length) {
    board.zap(fx.contacts, ev.c);
    sfx.zap();
    pattern = mine ? [60, 30, 50 + size * 20] : [40];
  }
  if (fx.lost >= 2) {
    const scale = 1.15 + Math.min(fx.lost, 8) * 0.07;
    board.floatText(cx, cy + 1.2, `BLOCAGE ×${fx.lost} !`, fx.victim, { scale, delay: 160, dur: 1800, rise: 1.4 });
    sfx.block(fx.lost);
    board.shake(1.6 + Math.min(fx.lost, 6) * 0.25);
    flashBoard(fx.victim);
    pattern = mine ? [90, 40, 160] : [90, 40, 90];
  } else if (fx.contacts.length) {
    board.floatText(cx, cy + 1, 'CONTACT ⚡', ev.c, { scale: 0.7, delay: 120, dur: 1100 });
  }
  if (fx.bonus) {
    setTimeout(() => {
      board.floatText(N / 2, N / 2 + 1, `BONUS +${fx.bonus} !`, ev.c, { scale: 2, dur: 2400, rise: 1.2 });
      sfx.bonus();
      flashBoard(ev.c);
      vibrate([120, 60, 120, 60, 250]);
    }, 350);
  }
  vibrate(pattern);
}

function flashBoard(color) {
  const w = $('#board-wrap');
  w.style.setProperty('--flash', COLORS[color].hex);
  w.classList.remove('flash'); void w.offsetWidth; w.classList.add('flash');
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
  const firstIdx = S.seenHistory;
  const events = h.slice(firstIdx);
  S.seenHistory = h.length;
  if (events.length) board.setRemoteGhost(null);

  const animate = events.length <= 6;
  let delay = 0;
  const now = performance.now();
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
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
      const fx = placementEffects(g, events, i, firstIdx);
      setTimeout(() => {
        sfx.place(size, ev.c);
        board.setLastMove(ev.cells);
      }, Math.max(0, delay + 380 - 120));
      setTimeout(() => playEffects(ev, fx), delay + 380 + (size - 1) * 45);
      delay += dur + 120 + (fx.lost >= 2 || fx.bonus ? 500 : 0);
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
  if (S.mode === 'local') { scheduleLocalAi(); scheduleSlow(); }
}

// ----------------------------------------------------------------------
// Chrono (statistique seulement, n'influence pas le score)
// ----------------------------------------------------------------------
function fmtTime(ms) {
  const sec = Math.round(ms / 1000);
  return sec < 60 ? `${sec} s` : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function seatTimes(seat) {
  const g = S.game;
  const cols = gameSeatColors(g)[seat];
  const total = cols.reduce((a, c) => a + g.time[c], 0);
  const turns = cols.reduce((a, c) => a + g.turnsPlayed[c], 0);
  return { total, turns, avg: turns ? total / turns : 0, max: Math.max(...cols.map(c => g.maxTurn[c])) };
}

function tickClock() {
  const g = S.game;
  if (!g || !g.time || S.screen !== 'game') return;
  const chips = $('#players').children;
  const turnSeat = g.finished ? -1 : g.colorOwner[g.turn];
  for (let i = 0; i < chips.length; i++) {
    const el = chips[i].querySelector('.tm');
    if (!el) continue;
    let txt = '';
    if (i === turnSeat) txt = '⏱ ' + fmtTime(Math.max(0, Date.now() + S.clockOffset - g.turnStart));
    else {
      const t = seatTimes(i); el.title = 'Temps moyen par tour';
      if (t.turns) txt = '⌀ ' + fmtTime(t.avg);
    }
    if (el.textContent !== txt) el.textContent = txt;
    el.classList.toggle('live', i === turnSeat);
  }
}
setInterval(tickClock, 500);

function showResults() {
  const g = S.game;
  if (!g || !g.finished) return;
  if (S.solo) return soloResults();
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
      <span class="who"><b>${esc(s.name)}</b><small>${detail}</small>${timeLine(r.seat)}</span>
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

function timeLine(seat) {
  if (!S.game.time) return '';
  const t = seatTimes(seat);
  if (!t.turns) return '';
  return `<small class="times">⏱ ${fmtTime(t.avg)} par tour · max ${fmtTime(t.max)} · total ${fmtTime(t.total)}</small>`;
}

function quitGame() {
  closeModal();
  clearTimeout(S.aiTimer);
  clearTimeout(S.slowTimer); S.slowKey = null;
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
  return !!cells && canPlace(S.game, S.game.turn, cells, S.sel.pieceId);
}

function updateGhost() {
  const cells = ghostCells();
  if (!cells || !isMyTurn()) {
    board.setGhost(null);
    $('#btn-place').disabled = true;
    if (isMyTurn()) sendHover(null, false);
    return;
  }
  const valid = canPlace(S.game, S.game.turn, cells, S.sel.pieceId);
  board.setGhost({ cells, color: S.game.turn, valid, label: `+${cells.length * goldMult(S.game.turn, S.sel.pieceId)} pts` });
  $('#btn-place').disabled = !valid;
  sendHover(cells, valid);
}

// Diffuse en direct la pièce que je place (limité à ~14 envois par seconde).
const hover = { last: '', pending: null, timer: null };
function sendHover(cells, valid) {
  if (S.mode !== 'online' || S.mySeat < 0) return;
  const key = JSON.stringify([cells, valid]);
  if (key === hover.last && !hover.pending) return;
  hover.pending = { cells, valid, key };
  if (!hover.timer) flushHover();
}
function flushHover() {
  const p = hover.pending;
  if (!p) { hover.timer = null; return; }
  hover.pending = null;
  if (p.key !== hover.last && net.ws && net.ws.readyState === 1) {
    hover.last = p.key;
    net.ws.send(JSON.stringify({ t: 'hover', cells: p.cells, valid: p.valid }));
  }
  hover.timer = setTimeout(flushHover, 70);
}
function sendTap(pos) {
  if (S.mode !== 'online' || !net.ws || net.ws.readyState !== 1) return;
  const x = Math.floor(pos.x), y = Math.floor(pos.y);
  if (x < 0 || y < 0 || x >= N || y >= N) return;
  net.ws.send(JSON.stringify({ t: 'tap', cell: [x, y] }));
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
  const btn = trayState.buttons.get(id);
  if (btn && btn.classList.contains('stuck')) toast('Cette pièce ne rentre plus nulle part sur le plateau ✕', true);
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
    localApply(g, move);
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
  const pos = board.cellFromPoint(e.clientX, e.clientY);
  // Ping de la case, à tout moment (même pendant le tour de l'adversaire),
  // sauf quand le clic sert à placer la pièce qu'on a en main.
  const px = Math.floor(pos.x), py = Math.floor(pos.y);
  if (px >= 0 && py >= 0 && px < N && py < N && !(isMyTurn() && S.sel)) {
    sendTap(pos);
    board.tap(px, py, isMyTurn() ? S.game.turn : (trayColor() ?? S.game.turn));
    sfx.ping(false);
  }
  if (!isMyTurn()) return;
  if (!S.sel) { toast('Choisis une pièce dans ta réserve 👇'); return; }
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

// La pièce reste où elle est quand la souris quitte le plateau (pour pouvoir cliquer sur « Poser »).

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
// Bouton son : ouvre un petit panneau avec le volume et le bouton couper.
function soundIcon() {
  const v = sfx.getVolume();
  return sfx.isMuted() || v === 0 ? '🔇' : v < 0.4 ? '🔈' : v < 0.75 ? '🔉' : '🔊';
}
function updateSoundBtn() {
  $('#btn-sound').textContent = soundIcon();
  const pop = $('#sound-pop');
  if (pop) {
    pop.querySelector('.mute').textContent = sfx.isMuted() ? '🔇 Son coupé' : soundIcon() + ' Couper';
    pop.querySelector('.mute').classList.toggle('on', sfx.isMuted());
    pop.querySelector('.val').textContent = Math.round(sfx.getVolume() * 100) + ' %';
  }
}
updateSoundBtn();
$('#btn-sound').addEventListener('click', e => {
  e.stopPropagation();
  sfx.unlock();
  let pop = $('#sound-pop');
  if (pop) { pop.remove(); return; }
  pop = document.createElement('div');
  pop.id = 'sound-pop';
  pop.innerHTML = `<label>Volume <span class="val"></span></label>
    <input type="range" min="0" max="100" step="1" value="${Math.round(sfx.getVolume() * 100)}" aria-label="Volume">
    <button class="mute"></button>`;
  const r = $('#btn-sound').getBoundingClientRect();
  pop.style.top = (r.bottom + 8) + 'px';
  pop.style.right = Math.max(8, innerWidth - r.right) + 'px';
  document.body.appendChild(pop);
  const range = pop.querySelector('input');
  let lastBip = 0;
  range.addEventListener('input', () => {
    sfx.setVolume(range.value / 100);
    if (sfx.isMuted() && range.value > 0) sfx.setMuted(false);
    updateSoundBtn();
    // Petit bip pour entendre le niveau choisi (pas trop souvent).
    if (performance.now() - lastBip > 120) { lastBip = performance.now(); sfx.click(); }
  });
  range.addEventListener('change', () => sfx.place(3, 0));
  pop.querySelector('.mute').addEventListener('click', () => {
    sfx.setMuted(!sfx.isMuted());
    updateSoundBtn();
    sfx.click();
  });
  pop.addEventListener('pointerdown', ev => ev.stopPropagation());
  updateSoundBtn();
});
document.addEventListener('pointerdown', () => { const p = $('#sound-pop'); if (p) p.remove(); });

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
    ${!online && !S.solo ? '<button class="btn secondary" data-act="restart">🔄 Recommencer</button>' : ''}
    ${S.solo && !S.game.finished ? '<button class="btn secondary" data-act="forfeit">🏳️ Abandonner le combat (−1 ❤️)</button>' : ''}
    ${isHost ? '<button class="btn secondary" data-act="lobby">↩ Retour au salon</button>' : ''}
    ${S.solo ? '' : '<button class="btn secondary" data-act="quit">🚪 Quitter la partie</button>'}
  </div>`);
  $('#modal-body').onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    sfx.click();
    if (b.dataset.replace) { netSend({ t: 'setSeat', seat: +b.dataset.replace, type: 'ai', aiLevel: 'medium' }); closeModal(); }
    else if (b.dataset.act === 'rules') showRules();
    else if (b.dataset.act === 'restart') { if (confirm('Recommencer la partie ?')) startLocal(); }
    else if (b.dataset.act === 'lobby') { netSend({ t: 'backToLobby' }); closeModal(); }
    else if (b.dataset.act === 'quit') { if (confirm('Quitter la partie ?')) quitGame(); }
    else if (b.dataset.act === 'forfeit') { if (confirm('Abandonner ce combat ? Tu perds une vie.')) soloForfeit(); }
  };
});

$('#emotes').innerHTML = EMOTES.map(x => `<button data-e="${x.e}"${x.special ? ' class="special"' : ''}>${x.e}</button>`).join('');
$('#emotes').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  sfx.unlock();
  netSend({ t: 'emote', e: b.dataset.e });
});

const EMOTE_FX = Object.fromEntries(EMOTES.map(x => [x.e, x.fx]));

// Réaction : l'emoji part du joueur, grossit au-dessus du plateau, avec une pluie d'emojis.
// Les réactions spéciales ont leur propre son et leur propre animation.
function showEmote(seat, emoji) {
  const fx = EMOTE_FX[emoji];
  if (fx && sfx.emoteSounds[fx]) sfx.emoteSounds[fx](); else sfx.emote();
  vibrate(seat === S.mySeat ? 15 : fx === 'boom' ? [120, 50, 200] : fx === 'fart' ? [200] : [30, 40, 30]);
  if (fx === 'turtle') return turtleCross(seat, emoji);
  if (fx === 'boom') { board.shake(3); flashBoard(2); }
  if (fx === 'rattle') { const w = $('#board-wrap'); w.classList.remove('shake'); void w.offsetWidth; w.classList.add('shake'); }
  if (fx === 'party') confetti();
  if (fx === 'goat' || fx === 'puke') { const w = $('#board-wrap'); w.classList.remove('shake'); void w.offsetWidth; w.classList.add('shake'); }
  if (fx === 'freeze') flashBoard(0);
  const chip = $('#players').children[seat];
  const cr = chip ? chip.getBoundingClientRect() : { left: innerWidth / 2, width: 0, bottom: 60 };
  const br = $('#board').getBoundingClientRect();
  const sx = cr.left + cr.width / 2, sy = cr.bottom;
  const tx = br.left + br.width / 2 - sx, ty = br.top + br.height * 0.42 - sy;

  if (chip) { chip.classList.remove('shout'); void chip.offsetWidth; chip.classList.add('shout'); }

  const big = document.createElement('div');
  big.className = 'emote-big' + (fx ? ' fx-' + fx : '');
  const s = S.seats[seat];
  big.innerHTML = `<span class="e">${emoji}</span><span class="who">${esc(s ? s.name : '')}</span>`;
  big.style.left = sx + 'px';
  big.style.top = sy + 'px';
  big.style.setProperty('--tx', tx + 'px');
  big.style.setProperty('--ty', ty + 'px');
  document.body.appendChild(big);
  setTimeout(() => big.remove(), 2300);

  // Pluie d'emojis : qui monte (par défaut) ou qui tombe (pop-corn, prout…).
  const MINI = { snore: '💤', fart: '💨', boom: '💥', angel: '✨', freeze: '❄️', puke: '🤢', nerd: '📚', rocket: '🔥', melt: '💧' };
  const mini = MINI[fx] || emoji;
  const fall = fx === 'popcorn' || fx === 'freeze' || fx === 'melt';
  // En cas de spam, on limite le nombre de mini-emojis à l'écran pour rester fluide.
  const room = Math.max(0, 80 - document.querySelectorAll('.emote-mini').length);
  for (let i = 0; i < Math.min(fx === 'popcorn' ? 20 : 12, room); i++) {
    const m = document.createElement('div');
    m.className = 'emote-mini' + (fall ? ' fall' : '');
    m.textContent = mini;
    m.style.left = (br.left + Math.random() * br.width) + 'px';
    m.style.top = (fall ? br.top : br.bottom - 10) + 'px';
    m.style.setProperty('--dx', ((Math.random() - 0.5) * 120) + 'px');
    m.style.setProperty('--rise', (br.height * (0.5 + Math.random() * 0.5)) + 'px');
    m.style.animationDelay = (0.15 + Math.random() * 0.6) + 's';
    m.style.fontSize = (18 + Math.random() * 22) + 'px';
    document.body.appendChild(m);
    setTimeout(() => m.remove(), 2600);
  }
}

// 🐢 « Trop lent ! » : une tortue traverse lentement le plateau.
function turtleCross(seat, emoji) {
  const br = $('#board').getBoundingClientRect();
  const s = S.seats[seat];
  const t = document.createElement('div');
  t.className = 'turtle';
  t.innerHTML = `<span class="e">${emoji}</span><span class="who">${esc(s ? s.name : '')} : « Trop lent ! »</span>`;
  t.style.left = br.right + 'px';
  t.style.top = (br.top + br.height * (0.3 + Math.random() * 0.4)) + 'px';
  t.style.setProperty('--dist', -(br.width + 160) + 'px');
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 4200);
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
    case 'hover':
      if (!S.game || msg.seat === S.mySeat || msg.color !== S.game.turn) break;
      board.setRemoteGhost(msg.cells ? {
        cells: msg.cells, color: msg.color, valid: msg.valid, name: (S.seats[msg.seat] || {}).name || '',
      } : null);
      break;
    case 'pingPiece':
      if (S.game && msg.seat !== S.mySeat) showPiecePing(msg.seat, msg.color, msg.pieceId);
      break;
    case 'tap':
      if (!S.game || msg.seat === S.mySeat) break;
      board.tap(msg.cell[0], msg.cell[1], msg.color);
      sfx.ping(true);
      break;
    case 'kicked':
      toast('Tu as été retiré de la partie.', true);
      leaveOnline();
      break;
  }
}

function onRoom(room) {
  S.solo = null;
  setDarkFoes(false);
  S.room = room;
  if (room.now) S.clockOffset = room.now - Date.now();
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

// ======================================================================
// Mode aventure (solo rogue-like)
// ======================================================================
const TIER_KEYS = ['easy', 'medium', 'hard'];
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
const hearts = n => (n <= 6 ? '❤️'.repeat(Math.max(0, n)) : `❤️ ×${n}`);

// Points ×2 pour une pièce en or (mode aventure, joueur seulement).
function goldMult(color, pieceId) {
  return S.solo && color === PLAYER && (S.solo.run.gold.includes(pieceId) || PIECE_BY_ID[pieceId].power === 'rainbow') ? 2 : 1;
}

function soloScore(color) {
  return fightScore(S.game, color, S.solo.run, color === PLAYER ? S.solo.q : null);
}

function updateHomeRogue() {
  const run = loadRun();
  $('#rogue-label').textContent = run ? `Continuer l'aventure (n°${run.level} · 🪙 ${run.coins})` : 'Aventure solo';
  const best = bestLevel();
  $('#rogue-best').textContent = best ? `🏅 Record : adversaire n°${best}` : '';
}

$('#btn-rogue').addEventListener('click', () => { sfx.unlock(); sfx.select(); openRogue(); });
$('#btn-rogue-back').addEventListener('click', () => { sfx.click(); show('home'); });

function openRogue() {
  S.rogue = loadRun() || newRun();
  saveRun(S.rogue);
  S.solo = null;
  S.game = null;
  S.mode = 'local';
  renderRogue();
  show('rogue');
  if (S.rogue.openShop) setTimeout(showShop, 250);
}

function miniPieces(ids, gold = []) {
  const counts = new Map();
  for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
  return [...counts.keys()].sort((a, b) => a - b).map(id => {
    const n = counts.get(id);
    const p = PIECE_BY_ID[id];
    const g = gold.includes(id) || p.power === 'rainbow';
    const pw = p.power ? POWERS[p.power] : null;
    const title = `${p.name}${g ? ' (points ×2)' : ''}${pw ? ` : ${pw.desc}` : ''}`;
    return `<span class="mini-piece${g ? ' gold' : ''}" title="${esc(title)}">${pieceSVG(p.cells, g ? 'gold' : 0)}${n > 1 ? `<span class="count">×${n}</span>` : ''}${pw ? `<span class="pw">${pw.icon}</span>` : ''}</span>`;
  }).join('');
}

const squaresOf = ids => ids.reduce((t, id) => t + PIECE_BY_ID[id].size, 0);

// Liste des bonus possédés (avec les charges restantes pendant un combat).
function perkListHTML(run, charges, emptyText) {
  const items = Object.entries(run.perks).filter(([k, n]) => n > 0 && PERKS[k]).map(([k, n]) => {
    const p = PERKS[k];
    const left = charges && charges[k] != null ? ` · <b>${charges[k]} restant${charges[k] > 1 ? 's' : ''}</b>` : '';
    return `<div class="perk${p.kind === 'quest' ? ' quest' : ''}"><span class="pi">${p.icon}</span><span><b>${p.name}${n > 1 ? ` ×${n}` : ''}</b><small>${p.desc}${left}</small></span></div>`;
  }).join('');
  return items || `<p class="hint">${emptyText || 'Aucun bonus pour l\'instant. Passe à la boutique 🛒 entre deux combats !'}</p>`;
}

function renderRogue() {
  const run = S.rogue;
  const e = run.enemy;
  $('#rogue-lives').innerHTML = `${hearts(run.lives)} <span class="coins">🪙 ${run.coins}</span>`;
  const tier = TIER_LABEL[TIER_KEYS[e.tier]];
  const foes = e.foes || [e];
  const eDeck = enemyDeckFor(run);
  const diff = squaresOf(eDeck) - squaresOf(run.deck);
  const biome = BIOMES[e.biome] || BIOMES.plain;
  const starts = foeStarts(run);
  const nPerks = Object.values(run.perks).filter(n => n > 0).length;
  $('#rogue-body').innerHTML = `
    <div class="enemy-card${e.boss ? ' boss' : ''}">
      <div class="lvl">Adversaire n°${e.level}${e.boss ? ' · 👑 BOSS' : ''}${foes.length > 1 ? ` · ⚔️ ${foes.length} contre toi` : ''}</div>
      <div class="avatar${foes.length > 1 ? ' multi' : ''}">${foes.map(x => `<span>${x.avatar}</span>`).join('')}</div>
      <div class="ename">${esc(foeNames(e))}</div>
      <div class="eage">${foes.map(x => plural(x.age, 'an')).join(' · ')} · IA ${tier}${run.perks.sleep ? ' · 😴 endormi·e' : ''}</div>
      <div class="estats"><span>${biome.icon} ${biome.name} ${e.size}×${e.size}</span><span>🧩 ${plural(eDeck.length, 'pièce')}${foes.length > 1 ? ' chacun' : ''} · ${squaresOf(eDeck)} carrés${diff > 0 ? ` <b class="warn">(${diff} de plus que toi)</b>` : ''}</span>${starts > 1 ? `<span><b class="warn">🚩 ${starts} points de départ</b></span>` : ''}</div>
      ${e.traits.length ? `<div class="traits">${e.traits.map(t => `<div class="trait"><b>${TRAITS[t].icon} ${TRAITS[t].name}</b><small>${TRAITS[t].desc}</small></div>`).join('')}</div>` : ''}
    </div>
    <div class="btn-row">
      <button id="btn-fight" class="btn primary big">⚔️ Combattre !</button>
      <button id="btn-shop" class="btn secondary big shop-btn">🛒 Boutique</button>
    </div>
    <h3 class="rsec">Tes pièces <small>${plural(run.deck.length, 'pièce')} · ${squaresOf(run.deck)} carrés</small></h3>
    <div class="mini-tray rogue-deck">${miniPieces(run.deck, run.gold)}</div>
    <h3 class="rsec">Tes bonus <small>${nPerks ? plural(nPerks, 'bonus').replace('bonuss', 'bonus') : ''}</small></h3>
    <div class="perk-list">${perkListHTML(run, null, 'Aucun pour l\'instant. Gagne de l\'or 🪙 en combat et dépense-le à la boutique !')}</div>
    <p class="hint center rogue-foot">Chaque carré posé rapporte 1 point ; à la fin d'une victoire, tes points deviennent de l'or 🪙.<br>
      Une défaite coûte une vie ❤️ et rapporte bien moins d'or.<br>
      🏅 Record : adversaire n°${Math.max(bestLevel(), run.level)} · ${plural(run.wins, 'victoire')} · 🪙 ${run.earned || 0} gagnés au total<br>
      <button id="btn-rogue-quit" class="link-btn">Abandonner l'aventure</button></p>`;
  $('#btn-fight').addEventListener('click', () => { sfx.unlock(); sfx.select(); startFight(); });
  $('#btn-shop').addEventListener('click', () => { sfx.unlock(); sfx.click(); showShop(); });
  $('#btn-rogue-quit').addEventListener('click', () => {
    if (!confirm('Abandonner cette aventure et repartir du niveau 1 ?')) return;
    recordBest(run.level);
    clearRun();
    openRogue();
  });
}

function startFight() {
  const run = S.rogue;
  const e = run.enemy;
  const setup = fightSetup(run);
  const foes = e.foes || [e];
  S.mode = 'local';
  setDarkFoes(true);
  // Siège 0 : toi (bleu). Les autres sièges : les adversaires, selon leur couleur.
  S.seats = seatColors(setup.numPlayers, false).map(([c]) => {
    if (c === PLAYER) return { type: 'human', name: myName() || 'Toi', connected: true };
    const k = setup.foeColors.indexOf(c);
    return { type: 'ai', aiLevel: setup.aiLevel, name: `${e.boss && k === 0 ? '👑 ' : ''}${foes[k].name}`, connected: true };
  });
  const charges = {};
  for (const k of POWERS_KEYS) if (run.perks[k]) charges[k] = run.perks[k];
  S.solo = {
    run, setup, charges,
    foeColors: setup.foeColors,
    armed: setup.openingDouble ? 'late' : false,
    extraTurns: 0,
    busy: false,
    undoSnap: null,
    q: { done: {}, extra: 0, gold: 0, usedPower: false },
  };
  const n = setup.size;
  S.game = createGame(setup.numPlayers, {
    size: n, decks: setup.decks, extraStarts: setup.extraStarts, rocks: setup.obstacles, first: setup.first,
    decor: {
      biome: setup.biome, bridges: setup.bridges, marks: setup.marks,
      water: setup.obstacles.filter(o => o[2] === WATER).map(([x, y]) => y * n + x),
    },
  });
  S.clockOffset = 0;
  S.botLast = {};
  enterGame(true);
  banner(foes.length > 1 ? `${foes.map(x => x.avatar).join('')} ${foes.length} adversaires !` : `${e.avatar} ${e.name}, ${plural(e.age, 'an')}`, ENEMY);
  const notes = [...setup.notes];
  if (setup.gifts.length) notes.push(`🎁 Pour ce combat : ${setup.gifts.map(id => PIECE_BY_ID[id].name).join(', ')}`);
  if (setup.stolen.length) notes.push(`🦊 Tu as volé : ${setup.stolen.map(id => PIECE_BY_ID[id].name).join(', ')}`);
  if (setup.slept) notes.push('😴 Ton adversaire est tout endormi');
  if (setup.lost.length) notes.push(`😱 ${e.name} t'a pris : ${setup.lost.map(id => PIECE_BY_ID[id].name).join(', ')}`);
  if (setup.first === ENEMY) notes.push('⚡ Ton adversaire joue en premier');
  if (setup.openingDouble) notes.push('😪 Grasse matinée : tu poses 2 pièces pour commencer');
  const starts = setup.extraStarts[ENEMY] ? setup.extraStarts[ENEMY].length + 1 : 1;
  if (starts > 1) notes.push(`🚩 ${e.name} peut partir de ${starts} endroits !`);
  if (foes.length > 1) notes.push(`⚔️ ${foeNames(e)} : bats-les tous !`);
  if (setup.marks.chest) notes.push('🗝️ Un coffre 💰 est caché sur le plateau');
  if (notes.length) setTimeout(() => toast(notes.join(' · ')), 1400);
}

// Libellés des pouvoirs dans la barre du combat.
const POWER_LABEL = {
  hint: '💡 Indice', undo: '↩️ Annuler', double: '⏩ Double tour', breaker: '🏓 Casse-brique', meteor: '☄️ Météore',
  swap: '🔄 Échange', fire: '🔥 Incendie', dynamite: '🧯 Dynamite', portal: '🌀 Portail', arrow: '🏹 Flèche',
  magnet: '🧲 Aimant', storm: '🌩️ Foudre', iceAge: '❄️ Ère glaciaire',
};

// Un pouvoir est-il utilisable maintenant ?
function powerReady(k) {
  const g = S.game, so = S.solo;
  const has = pred => g.board.some(pred);
  switch (k) {
    case 'undo': return !!so.undoSnap;
    case 'fire': return has(v => v === TREE);
    case 'dynamite': return has(v => v === ROCK);
    case 'arrow': case 'storm': case 'meteor': case 'breaker': return has(v => so.foeColors.includes(v));
    case 'magnet': return magnetTargets(4).length > 0;
    case 'swap': return g.remaining[PLAYER].some(id => PIECE_BY_ID[id].size < 5 && !PIECE_BY_ID[id].power);
    case 'portal': return !(g.wild && g.wild[PLAYER]);
    case 'iceAge': return so.extraTurns === 0;
    default: return true;
  }
}

function renderSoloBar() {
  const bar = $('#solo-bar');
  if (!S.solo || !S.game) { bar.hidden = true; return; }
  bar.hidden = false;
  const { run, charges, armed, q, extraTurns } = S.solo;
  const my = isMyTurn();
  const g = S.game;
  const btns = POWERS_KEYS.filter(k => charges[k] > 0).map(k => {
    const on = (k === 'double' && armed === true) || (k === 'iceAge' && extraTurns > 0) || (k === 'portal' && g.wild && g.wild[PLAYER]);
    const label = on ? `${POWER_LABEL[k].split(' ')[0]} Activé !` : POWER_LABEL[k];
    const ok = my && (on || powerReady(k));
    return `<button class="sbtn${on ? ' on' : ''}" data-act="${k}" title="${esc(PERKS[k].desc)}"${ok ? '' : ' disabled'}>${label} <b>${charges[k]}</b></button>`;
  }).join('');
  const quests = QUESTS.filter(k => run.perks[k]).map(k => {
    const p = questProgress(k, g, run, q);
    return `<span class="quest${p.done ? ' done' : ''}" title="${esc(PERKS[k].desc)}">${PERKS[k].icon} ${p.done ? '✅' : p.text}</span>`;
  }).join('');
  const html = `<span class="sinfo">N°${run.enemy.level} · ${hearts(run.lives)} · <span class="coins" title="Ton or (le score de ce combat s'y ajoute si tu gagnes)">🪙 ${run.coins} <i>+${soloScore(PLAYER).total}</i></span></span>` +
    btns +
    '<button class="sbtn bag" data-act="bag" title="Voir tes bonus">🎒 Mes bonus</button>' +
    (quests ? `<span class="quests">${quests}</span>` : '');
  if (bar.dataset.html !== html) { bar.innerHTML = html; bar.dataset.html = html; }
}

$('#solo-bar').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled || !S.solo) return;
  sfx.unlock();
  const act = b.dataset.act;
  if (act === 'bag') { sfx.click(); showBag(); return; }
  soloPower(act);
});

// Après une capture ou une destruction : remet en jeu une couleur qui peut de nouveau jouer,
// et passe la main si le joueur actuel est coincé.
function fixTurn(g) {
  if (g.finished) return;
  for (const c of g.colorsInPlay) if (g.out[c] && g.remaining[c].length && hasAnyMove(g, c)) g.out[c] = false;
  if (!hasAnyMove(g, g.turn)) advanceTurn(g);
}

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// Carrés adverses collés (par un côté) à tes carrés ; around : limite aux cases données.
function magnetTargets(max, around = null) {
  const g = S.game, n = g.size, so = S.solo;
  const out = new Map();
  const src = around || g.board.flatMap((v, i) => (v === PLAYER ? [[i % n, Math.floor(i / n)]] : []));
  for (const [x, y] of src) {
    for (const [dx, dy] of N4) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
      const v = g.board[ny * n + nx];
      if (so.foeColors.includes(v)) out.set(ny * n + nx, [nx, ny, v]);
    }
  }
  return shuffle([...out.values()]).slice(0, max);
}
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// Biggest piece removal for a foe; returns the removed id or null.
function takeBiggest(g, c) {
  const rem = g.remaining[c];
  if (!rem.length) return null;
  let bi = 0;
  rem.forEach((id, j) => { if (PIECE_BY_ID[id].size > PIECE_BY_ID[rem[bi]].size) bi = j; });
  return rem.splice(bi, 1)[0];
}

const questShort = k => PERKS[k].name.replace('Quête : ', '').replace(/^./, ch => ch.toUpperCase());

// Après chacun de tes coups : pouvoir de la pièce posée, puis quêtes réussies.
function soloQuests(g, move) {
  const so = S.solo;
  const { q, run } = so;
  const n = g.size;
  const fx = { msgs: [], again: false, flash: [], boom: [] };
  const nameOf = c => S.seats[g.colorOwner[c]].name;

  const power = PIECE_BY_ID[move.pieceId].power;
  if (power === 'bomb') {
    const hit = blastCells(g, move.cells, so.foeColors);
    for (const [x, y] of hit) g.board[y * n + x] = -1;
    fx.boom.push(...hit);
    fx.msgs.push(hit.length ? `💣 BOUM ! ${plural(hit.length, 'case')} pulvérisée${hit.length > 1 ? 's' : ''} !` : '💣 Pschitt… rien à casser autour.');
  } else if (power === 'magnet') {
    const got = magnetTargets(6, move.cells);
    for (const [x, y] of got) g.board[y * n + x] = PLAYER;
    fx.flash.push(...got);
    fx.msgs.push(got.length ? `🧲 L'aimant aspire ${plural(got.length, 'carré')} adverse${got.length > 1 ? 's' : ''} !` : '🧲 Rien à aspirer…');
  } else if (power === 'ice') {
    fx.again = true;
    fx.msgs.push('🧊 Glaçon : tes adversaires sont gelés, tu rejoues !');
  }

  for (const k of questsReached(g, run, q)) {
    const r = QUEST_DEFS[k].reward;
    const label = `${PERKS[k].icon} ${questShort(k)} !`;
    q.done[k] = true;
    if (r.type === 'points') { q.extra += r.n; fx.msgs.push(`${label} +${r.n} points`); fx.flash.push(...move.cells); }
    else if (r.type === 'gold') { q.gold += r.n; fx.msgs.push(`${label} +${r.n} 🪙`); fx.flash.push(...move.cells); }
    else if (r.type === 'again') { fx.again = true; fx.msgs.push(`${label} Tu rejoues !`); }
    else if (r.type === 'ball') { so.charges.breaker = (so.charges.breaker || 0) + 1; fx.msgs.push(`${label} +1 balle de casse-brique 🏓`); }
    else if (r.type === 'steal') {
      // L'adversaire visé (le principal, ou celui qui a le plus de réserve) perd ses plus grosses pièces.
      const target = r.main ? ENEMY : so.foeColors.reduce((best, c) => (squaresOf(g.remaining[c]) > squaresOf(g.remaining[best]) ? c : best));
      const ids = [];
      for (let i = 0; i < r.n; i++) { const id = takeBiggest(g, target); if (id) ids.push(id); }
      fx.msgs.push(ids.length ? `${label} ${nameOf(target)} perd : ${ids.map(id => PIECE_BY_ID[id].name).join(', ')}` : `${label} (plus rien à lui prendre)`);
    } else if (r.type === 'convert') {
      const first = g.history.find(ev => !ev.pass && ev.c === ENEMY);
      if (!first) { q.done[k] = false; continue; }
      const conv = first.cells.filter(([x, y]) => g.board[y * n + x] === ENEMY);
      for (const [x, y] of conv) g.board[y * n + x] = PLAYER;
      fx.flash.push(...conv);
      fx.msgs.push(`${label} La 1re pièce de ${nameOf(ENEMY)} devient la tienne !`);
    }
  }
  return fx;
}

function playQuestFx(fx) {
  if (!fx.msgs.length && !fx.flash.length && !fx.boom.length) return;
  const delay = Math.max(0, S.animUntil - performance.now()) + 150;
  setTimeout(() => {
    fx.msgs.forEach((m, i) => setTimeout(() => { toast(m); sfx.bonus(); vibrate([60, 40, 120]); }, i * 1500));
    for (const [x, y, v] of fx.boom) {
      board.burst(x, y, v >= 0 ? v : 1, 16, 1.5);
      board.floatText(x + 0.5, y, '💥', null, { scale: 0.8, dur: 900 });
    }
    if (fx.boom.length) { sfx.block(2); board.shake(2); }
    if (fx.flash.length) {
      for (const [x, y] of fx.flash) board.burst(x, y, PLAYER, 12, 1.2);
      flashBoard(PLAYER);
      board.shake(1.5);
    }
  }, delay);
}

// Utilise un pouvoir.
function soloPower(k) {
  const so = S.solo;
  if (!so || !isMyTurn() || so.busy) return;
  if (k === 'double') {
    if (!so.charges.double) return;
    so.armed = so.armed === true ? false : true;
    sfx.select();
    if (so.armed) toast('⏩ Ton prochain coup sera suivi d\'un deuxième !');
    refreshUI();
    return;
  }
  if (!so.charges[k] || !powerReady(k)) return;
  if (k === 'hint') { soloHint(); return; }
  if (k === 'undo') { soloUndo(); return; }
  if (k === 'breaker') { soloBreaker(); return; }
  const g = S.game, n = g.size;
  const spend = () => { so.charges[k]--; so.q.usedPower = true; so.undoSnap = null; };
  const cellsOf = pred => g.board.flatMap((v, i) => (pred(v) ? [[i % n, Math.floor(i / n), v]] : []));
  // Pièce adverse encore (en partie) sur le plateau, pour la flèche et la foudre.
  const foeMoves = () => g.history.filter(ev => !ev.pass && so.foeColors.includes(ev.c))
    .map(ev => ({ ev, cells: ev.cells.filter(([x, y]) => g.board[y * n + x] === ev.c).map(([x, y]) => [x, y, ev.c]) }))
    .filter(m => m.cells.length);
  switch (k) {
    case 'meteor': spend(); destroyCells(shuffle(cellsOf(v => so.foeColors.includes(v))).slice(0, 3), '☄️', n2 => `☄️ Météore : ${plural(n2, 'carré')} écrasé${n2 > 1 ? 's' : ''} !`); return;
    case 'fire': spend(); destroyCells(cellsOf(v => v === TREE), '🔥', n2 => `🔥 Incendie : ${plural(n2, 'arbre')} brûlé${n2 > 1 ? 's' : ''} !`, 90); return;
    case 'dynamite': spend(); destroyCells(cellsOf(v => v === ROCK), '💥', n2 => `🧯 Dynamite : ${plural(n2, 'rocher')} pulvérisé${n2 > 1 ? 's' : ''} !`, 90); return;
    case 'arrow': { spend(); const m = foeMoves().pop(); destroyCells(m.cells, '🏹', () => `🏹 Flèche : le ${PIECE_BY_ID[m.ev.p].name} de ${S.seats[g.colorOwner[m.ev.c]].name} est détruit !`); return; }
    case 'storm': { spend(); const m = foeMoves().sort((a, b) => b.cells.length - a.cells.length)[0]; destroyCells(m.cells, '⚡', () => `🌩️ Foudre : le ${PIECE_BY_ID[m.ev.p].name} de ${S.seats[g.colorOwner[m.ev.c]].name} est foudroyé !`); return; }
    case 'magnet': {
      spend();
      const got = magnetTargets(4);
      for (const [x, y] of got) { g.board[y * n + x] = PLAYER; board.burst(x, y, PLAYER, 12, 1.2); }
      board.setBoard(g.board); flashBoard(PLAYER); sfx.bonus();
      toast(`🧲 Aimant : ${plural(got.length, 'carré')} adverse${got.length > 1 ? 's' : ''} devien${got.length > 1 ? 'nent' : 't'} les tiens !`);
      fixTurn(g); onGameUpdate();
      return;
    }
    case 'swap': {
      spend();
      const rem = g.remaining[PLAYER];
      let si = -1;
      rem.forEach((id, j) => { const p = PIECE_BY_ID[id]; if (p.size < 5 && !p.power && (si < 0 || p.size < PIECE_BY_ID[rem[si]].size)) si = j; });
      const pentas = PIECES.filter(p => p.size === 5);
      const nu = pentas[Math.floor(Math.random() * pentas.length)].id;
      const old = rem[si];
      rem[si] = nu;
      if (S.sel && S.sel.pieceId === old) { S.sel = null; S.ghostPos = null; }
      sfx.bonus();
      toast(`🔄 Échange : ton ${PIECE_BY_ID[old].name} devient un ${PIECE_BY_ID[nu].name} !`);
      fixTurn(g); onGameUpdate();
      return;
    }
    case 'portal':
      spend();
      g.wild = { ...(g.wild || {}), [PLAYER]: 'ghost' };
      sfx.zap();
      toast('🌀 Portail ouvert : ta prochaine pièce se pose n\'importe où !');
      trayState.stuckKey = '';
      refreshUI();
      return;
    case 'iceAge':
      spend();
      so.extraTurns = 2;
      sfx.select();
      toast('❄️ Ère glaciaire : après ton prochain coup, tu rejoues deux fois !');
      refreshUI();
      return;
  }
}

// Détruit des cases une à une, avec effets (météore, incendie, flèche…).
function destroyCells(list, icon, msg, step = 170) {
  const so = S.solo, g = S.game, n = g.size;
  so.busy = true;
  S.sel = null;
  S.ghostPos = null;
  sfx.zap();
  refreshUI();
  list.forEach(([x, y, v], i) => setTimeout(() => {
    if (S.game !== g) return;
    g.board[y * n + x] = -1;
    board.setBoard(g.board);
    board.burst(x, y, v >= 0 ? v : 1, 14, 1.3);
    board.floatText(x + 0.5, y, icon, null, { scale: 0.8, dur: 800 });
    board.shake(1.1);
    sfx.block(1);
  }, i * step));
  setTimeout(() => {
    if (S.game !== g) return;
    so.busy = false;
    fixTurn(g);
    toast(msg(list.length));
    onGameUpdate();
  }, list.length * step + 250);
}

// 💡 Montre un très bon coup (calculé par l'IA difficile).
function soloHint() {
  const so = S.solo;
  const m = chooseMove(S.game, PLAYER, 'hard');
  if (!m) { toast('Aucun coup possible…', true); return; }
  so.charges.hint--;
  so.q.usedPower = true;
  const p = PIECE_BY_ID[m.pieceId];
  const key = shapeKey(m.cells);
  search: for (const flip of [false, true]) {
    for (let rot = 0; rot < 4; rot++) {
      if (shapeKey(transform(p.cells, rot, flip)) === key) { S.sel = { pieceId: m.pieceId, rot, flip }; break search; }
    }
  }
  S.ghostPos = { x: Math.min(...m.cells.map(c => c[0])), y: Math.min(...m.cells.map(c => c[1])) };
  sfx.bonus();
  toast(`💡 Mamie conseille : ${p.name} ici !`);
  refreshUI();
}

// ↩️ Revient juste avant ton dernier coup (et la réponse de l'adversaire).
function soloUndo() {
  const so = S.solo;
  if (!so.undoSnap) return;
  clearTimeout(S.aiTimer);
  so.charges.undo--;
  S.game = so.undoSnap.g;
  so.q = { ...so.undoSnap.q, usedPower: true };
  so.undoSnap = null;
  so.armed = false;
  S.sel = null;
  S.ghostPos = null;
  S.seenHistory = S.game.history.length;
  S.lastTurnSeat = null;
  S.game.turnStart = Date.now();
  board.setRemoteGhost(null);
  board.setBoard(S.game.board);
  const last = [...S.game.history].reverse().find(ev => !ev.pass);
  board.setLastMove(last ? last.cells : null);
  sfx.rotate();
  toast('↩️ Retour en arrière !');
  refreshUI();
}

// 🏓 Casse-brique : une balle traverse le plateau et casse jusqu'à 4 carrés adverses ou obstacles.
function soloBreaker() {
  const so = S.solo;
  const g = S.game;
  const n = g.size;
  so.charges.breaker--;
  so.q.usedPower = true;
  so.busy = true;
  so.undoSnap = null;
  S.sel = null;
  S.ghostPos = null;
  const { path, hits } = breakerPath(g.board, n, so.foeColors, 4);
  sfx.zap();
  refreshUI();
  board.animateBall(path, hits, h => {
    const i = h.y * n + h.x;
    const was = g.board[i];
    g.board[i] = -1;
    board.setBoard(g.board);
    board.burst(h.x, h.y, was >= 0 ? was : 1, 16, 1.4);
    board.floatText(h.x + 0.5, h.y, '💥', null, { scale: 0.9, dur: 900 });
    board.shake(1.4);
    sfx.block(2);
    vibrate(50);
  }, () => {
    so.busy = false;
    fixTurn(g);
    toast(hits.length ? `🏓 ${plural(hits.length, 'case')} cassée${hits.length > 1 ? 's' : ''} !` : '🏓 La balle n\'a rien touché…');
    onGameUpdate();
  });
}

// Ton score et celui de chaque adversaire ; « them » = le meilleur d'entre eux (à battre).
function soloScores() {
  const g = S.game;
  const foes = S.solo.foeColors.map(c => ({ c, name: S.seats[g.colorOwner[c]].name, total: soloScore(c).total }));
  const them = foes.reduce((a, b) => (b.total > a.total ? b : a));
  return { me: soloScore(PLAYER), them, foes };
}

function scoreList(me, foes, goldParts) {
  return `<ul class="score-parts">${me.parts.map(p => `<li><span>${p.label}</span><b>+${p.pts}</b></li>`).join('')}
    <li class="tot"><span>Toi</span><b>${me.total}</b></li>
    ${foes.map(x => `<li class="tot foe"><span>${dotHTML(x.c, true)} ${esc(x.name)}</span><b>${x.total}</b></li>`).join('')}
    ${goldParts.map(p => `<li class="gold"><span>🪙 ${p.label}</span><b>+${p.n}</b></li>`).join('')}</ul>`;
}

function soloResults() {
  const so = S.solo;
  const run = so.run;
  const e = run.enemy;
  const { me, them, foes } = soloScores();
  const who = esc(foeNames(e));
  if (so.setup.slept) run.perks.sleep = Math.max(0, (run.perks.sleep || 0) - 1);
  const res = settleFight(run, { me: me.total, them: them.total, nFoes: foes.length, questGold: so.q.gold });
  const parts = scoreList(me, foes, res.goldParts);
  const notes = res.notes.length ? `<p class="center notes">${res.notes.join('<br>')}</p>` : '';
  saveRun(run);
  if (res.won) {
    openModal(`<h2 class="winner-title">🏆 Victoire !</h2>
      <p class="center">Tu bats <b>${who}</b>${foes.length === 1 ? ` (${plural(e.age, 'an')})` : ''}</p>${notes}
      ${parts}
      <p class="center coins big">🪙 ${run.coins}</p>
      <button id="btn-reward" class="btn primary big">🛒 Aller à la boutique</button>`, { closable: false });
    $('#btn-reward').addEventListener('click', () => { sfx.select(); backToRogue(); showShop(); });
    sfx.victory(true);
    confetti();
    return;
  }
  if (res.tie) {
    openModal(`<h2 class="winner-title">🤝 Égalité !</h2>
      <p class="center">${me.total} partout contre <b>${esc(them.name)}</b>. Pas de vie perdue : on rejoue !</p>${parts}
      <div class="btn-row"><button id="btn-again" class="btn primary">🔄 Rejouer</button><button id="btn-map" class="btn secondary">🗺️ Aventure</button></div>`, { closable: false });
    $('#btn-again').addEventListener('click', () => { sfx.select(); startFight(); });
    $('#btn-map').addEventListener('click', () => { sfx.click(); backToRogue(); });
    return;
  }
  soloLoss(`<b>${esc(them.name)}</b> te bat <b>${them.total}</b> à <b>${me.total}</b>.`, notes + parts, res);
}

function soloForfeit() {
  clearTimeout(S.aiTimer);
  const so = S.solo;
  if (so.setup.slept) so.run.perks.sleep = Math.max(0, (so.run.perks.sleep || 0) - 1);
  const res = settleFight(so.run, { me: 0, them: 1, nFoes: so.foeColors.length, forfeit: true });
  saveRun(so.run);
  soloLoss(`Tu abandonnes face à <b>${esc(foeNames(so.run.enemy))}</b>.`, res.notes.length ? `<p class="center notes">${res.notes.join('<br>')}</p>` : '', res);
}

function soloLoss(text, parts, res) {
  const run = S.solo.run;
  sfx.victory(false);
  vibrate([200, 100, 300]);
  if (res.dead) {
    recordBest(run.level);
    clearRun();
    const best = bestLevel();
    openModal(`<h2 class="winner-title">☠️ Fin de l'aventure</h2>
      <p class="center">${text}<br>Plus de vies… Tu es arrivé·e jusqu'à l'adversaire <b>n°${run.level}</b> avec ${plural(run.wins, 'victoire')} et 🪙 ${run.earned || 0} gagnés.<br>🏅 Record : adversaire n°${best}</p>${parts}
      <div class="btn-row"><button id="btn-again" class="btn primary">⚔️ Nouvelle aventure</button><button id="btn-map" class="btn secondary">🏠 Menu</button></div>`, { closable: false });
    $('#btn-again').addEventListener('click', () => { sfx.select(); S.solo = null; closeModal(); openRogue(); });
    $('#btn-map').addEventListener('click', () => { sfx.click(); S.solo = null; S.game = null; closeModal(); show('home'); });
    return;
  }
  openModal(`<h2 class="winner-title">💔 Défaite</h2>
    <p class="center">${text}<br>${res.lifeLost ? 'Il te reste' : 'Tu as toujours'} ${hearts(run.lives)}</p>${parts}
    <div class="btn-row"><button id="btn-again" class="btn primary">🔄 Revanche</button><button id="btn-map" class="btn secondary">🗺️ Aventure</button></div>`, { closable: false });
  $('#btn-again').addEventListener('click', () => { sfx.select(); startFight(); });
  $('#btn-map').addEventListener('click', () => { sfx.click(); backToRogue(); });
}

function backToRogue() {
  clearTimeout(S.aiTimer);
  clearTimeout(S.slowTimer); S.slowKey = null;
  closeModal();
  S.solo = null;
  setDarkFoes(false);
  S.game = null;
  renderRogue();
  show('rogue');
}

// ----------------------------------------------------------------------
// Boutique
// ----------------------------------------------------------------------
function offerHTML(o, i, anim) {
  const run = S.rogue;
  const price = priceOf(run, o);
  let icon, title, desc, extra = '';
  if (o.type === 'piece') {
    const p = PIECE_BY_ID[o.id];
    const owned = run.deck.filter(id => id === o.id).length;
    const pw = p.power ? POWERS[p.power] : null;
    icon = `<span class="card-piece">${pieceSVG(p.cells, p.power === 'rainbow' ? 'gold' : 0)}${pw ? `<span class="pw">${pw.icon}</span>` : ''}</span>`;
    title = p.name;
    desc = pw ? `Pièce spéciale (${plural(p.size, 'carré')}) : ${pw.desc}.`
      : p.id > 21 ? `Forme originale : ${plural(p.size, 'carré')} à poser à chaque combat.`
        : `Nouvelle pièce : ${plural(p.size, 'carré')} de plus à poser à chaque combat.`;
    if (owned) extra = `<small class="own">Tu en as déjà ${owned}</small>`;
  } else {
    const k = PERKS[o.key];
    const n = run.perks[o.key] || 0;
    icon = `<span class="card-icon">${k.icon}</span>`;
    title = k.name;
    desc = k.desc;
    if (n && k.kind !== 'instant') extra = `<small class="own">Tu l'as déjà ×${n}</small>`;
  }
  const can = !o.sold && run.coins >= price;
  return `<div class="rcard ${o.rarity}${o.sold ? ' sold' : ''}${anim ? '' : ' noanim'}" style="animation-delay:${0.05 + i * 0.1}s">
    <span class="rar">${o.type === 'piece' ? (PIECE_BY_ID[o.id].power ? 'Pièce spéciale' : o.id > 21 ? 'Pièce originale' : 'Pièce') : RARITY[o.rarity].label}</span>${icon}<b>${title}</b><span class="desc">${desc}</span>${extra}
    <button class="buy" data-i="${i}"${can ? '' : ' disabled'}>${o.sold ? '✔ Acheté' : `🪙 ${price}`}</button></div>`;
}

function showShop() {
  const run = S.rogue;
  if (!run) return;
  if (!run.shop) run.shop = rollShop(run);
  run.openShop = false;
  saveRun(run);
  renderShop(true);
  sfx.bonus();
}

function renderShop(anim) {
  const run = S.rogue;
  const shop = run.shop;
  const rp = rerollPrice(shop, run);
  const e = run.enemy;
  openModal(`<div class="shop-head"><h2>🛒 Boutique</h2><span class="coins big">🪙 ${run.coins}</span></div>
    <p class="hint">Prochain combat : ${(e.foes || [e]).map(x => x.avatar).join('')} <b>${esc(foeNames(e))}</b>${e.boss ? ' · 👑 BOSS' : ''} · ${plural(enemyDeckFor(run).length, 'pièce')}${(e.foes || [e]).length > 1 ? ' chacun' : ''}${foeStarts(run) > 1 ? ` · 🚩 ${foeStarts(run)} départs` : ''}</p>
    <div class="shop-grid">${shop.offers.map((o, i) => offerHTML(o, i, anim)).join('')}</div>
    <div class="btn-row shop-actions">
      <button id="shop-reroll" class="btn secondary"${run.coins < rp ? ' disabled' : ''}>🔄 Relancer · ${rp ? `🪙 ${rp}` : 'gratuit'}</button>
      <button id="shop-close" class="btn primary">Continuer ➜</button>
    </div>`, { closable: false });
  $('#modal-body').onclick = ev => {
    const b = ev.target.closest('button'); if (!b || b.disabled) return;
    if (b.id === 'shop-close') {
      sfx.click();
      $('#modal-body').onclick = null;
      closeModal();
      renderRogue();
      return;
    }
    if (b.id === 'shop-reroll') {
      run.coins -= rp;
      const rerolls = shop.rerolls + 1;
      run.shop = rollShop(run, shop.boss);
      run.shop.rerolls = rerolls;
      saveRun(run);
      sfx.rotate();
      renderShop(true);
      return;
    }
    if (b.classList.contains('buy')) {
      const o = shop.offers[+b.dataset.i];
      const price = priceOf(run, o);
      if (o.sold || run.coins < price) return;
      run.coins -= price;
      o.sold = true;
      const msg = applyOffer(run, o);
      saveRun(run);
      sfx.bonus();
      vibrate([30, 30, 60]);
      toast('🛍️ ' + msg);
      renderShop(false);
    }
  };
}

updateHomeRogue();

// 🎒 Tes bonus, consultables pendant un combat.
function showBag() {
  const so = S.solo;
  if (!so) return;
  const run = so.run;
  const gold = run.gold.length ? `<h3>✨ Pièces en or (points ×2)</h3><div class="mini-tray rogue-deck">${miniPieces(run.gold, run.gold)}</div>` : '';
  const gifts = so.setup.gifts.length ? `<h3>🎁 Offertes pour ce combat</h3><div class="mini-tray rogue-deck">${miniPieces(so.setup.gifts, run.gold)}</div>` : '';
  openModal(`<h2>🎒 Mes bonus</h2>
    <p class="hint">❤️ ${run.lives} · 🪙 ${run.coins} · Adversaire n°${run.enemy.level}</p>
    <div class="perk-list">${perkListHTML(run, so.charges)}</div>${gold}${gifts}
    <h3>🧩 Tes pièces pour ce combat</h3><div class="mini-tray rogue-deck">${miniPieces(so.setup.decks[PLAYER], run.gold)}</div>`);
  $('#modal-body').onclick = null;
}

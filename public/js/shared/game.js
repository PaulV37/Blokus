// Moteur de règles du Blokus. État 100 % JSON pour pouvoir circuler sur le réseau.
import { BOARD_SIZE, PIECES, PIECE_BY_ID, shapeKey } from './pieces.js';

// Taille du plateau d'une partie (20 par défaut ; plus petit en mode aventure).
export const sizeOf = state => state.size || BOARD_SIZE;
export const cornersFor = n => [[0, 0], [n - 1, 0], [n - 1, n - 1], [0, n - 1]];
// Cases de départ d'une couleur (son coin, plus d'éventuels départs bonus).
export const startsOf = (state, color) => (state.starts ? state.starts[color] : [cornersFor(sizeOf(state))[color]]);
// Valeur d'une case rocher (infranchissable).
export const ROCK = -2;
export const WATER = -4;

// Pouvoirs actifs pour un coup : celui de la pièce, plus un éventuel pouvoir temporaire (state.wild).
function powersFor(state, color, pieceId) {
  const p = pieceId != null && PIECE_BY_ID[pieceId] && PIECE_BY_ID[pieceId].power;
  const w = state.wild && state.wild[color];
  const pw = { ghost: p === 'ghost' || w === 'ghost', raft: p === 'raft' || w === 'raft', free: p === 'free' || w === 'free' };
  return pw.ghost || pw.raft || pw.free ? pw : null;
}

// Couleurs contrôlées par chaque joueur (siège).
// 2 joueurs, au choix :
//   - duel : bleu (haut gauche) contre rouge (bas droite), coins opposés ;
//   - double (règle officielle) : bleu + rouge contre jaune + vert.
// 3 joueurs : bleu, jaune, rouge ; le vert n'est pas joué.
export function seatColors(numPlayers, double = false) {
  if (numPlayers === 2) return double ? [[0, 2], [1, 3]] : [[0], [2]];
  if (numPlayers === 3) return [[0], [1], [2]];
  return [[0], [1], [2], [3]];
}

// Couleurs de chaque siège pour une partie donnée.
// Les couleurs peuvent avoir été tirées au sort au lancement (state.seatCols).
export function gameSeatColors(state) {
  return state.seatCols || seatColors(state.numPlayers, state.double);
}

// shuffle : tire au sort la couleur (ou la paire de couleurs) de chaque joueur.
// prefs : couleur choisie par siège (indice dans seatColors, ou -1 = au hasard).
// Donne à chaque siège sa couleur choisie, puis répartit les autres au hasard (ou dans l'ordre).
export function assignColors(sets, shuffle, prefs) {
  const chosen = sets.map(() => -1);
  const used = new Set();
  (prefs || []).forEach((k, i) => {
    if (i < sets.length && Number.isInteger(k) && k >= 0 && k < sets.length && !used.has(k)) { chosen[i] = k; used.add(k); }
  });
  const free = sets.map((_, k) => k).filter(k => !used.has(k));
  if (shuffle) {
    for (let i = free.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [free[i], free[j]] = [free[j], free[i]];
    }
  }
  return chosen.map(k => sets[k >= 0 ? k : free.shift()]);
}

// Options du mode aventure : size (taille du plateau), decks (pièces par couleur),
// extraStarts (cases de départ en plus par couleur), rocks (cases bloquées), first (couleur qui commence).
export function createGame(numPlayers, {
  double = false, shuffle = false, prefs = null, size = BOARD_SIZE, decks = null, extraStarts = null, rocks = null, first = null,
  decor = null,
} = {}) {
  double = numPlayers === 2 && !!double;
  // En duel (1 couleur chacun), chaque joueur reçoit deux jeux de pièces pour éviter les égalités.
  const copies = numPlayers === 2 && !double ? 2 : 1;
  const seatCols = assignColors(seatColors(numPlayers, double), shuffle, prefs);
  const colorOwner = [-1, -1, -1, -1];
  seatCols.forEach((cols, s) => cols.forEach(c => { colorOwner[c] = s; }));
  const colorsInPlay = [0, 1, 2, 3].filter(c => colorOwner[c] >= 0);
  const board = new Array(size * size).fill(-1);
  // Obstacles : [x, y] (rocher) ou [x, y, type] (type négatif : rocher, arbre, eau…).
  for (const [x, y, v] of rocks || []) board[y * size + x] = v ?? ROCK;
  const corners = cornersFor(size);
  return {
    id: Math.random().toString(36).slice(2, 10),
    numPlayers,
    double,
    copies,
    seatCols,
    size,
    decor, // décor du mode aventure : { biome, bridges }
    starts: corners.map((cc, c) => [cc, ...((extraStarts && extraStarts[c]) || [])]),
    board,
    colorOwner,
    colorsInPlay,
    remaining: [0, 1, 2, 3].map(c => (colorOwner[c] < 0 ? []
      : decks && decks[c] ? decks[c].slice() : PIECES.flatMap(p => Array(copies).fill(p.id)))),
    placed: [0, 0, 0, 0],
    lastPiece: [null, null, null, null],
    out: [0, 1, 2, 3].map(c => colorOwner[c] < 0),
    turn: first != null && colorOwner[first] >= 0 ? first : colorsInPlay[0],
    history: [],
    finished: false,
    scores: null,
    // Chrono (statistique seulement) : début du tour en cours et temps cumulé par couleur.
    turnStart: Date.now(),
    time: [0, 0, 0, 0],
    turnsPlayed: [0, 0, 0, 0],
    maxTurn: [0, 0, 0, 0],
  };
}

export function canPlace(state, color, cells, pieceId = null) {
  const b = state.board;
  const N = sizeOf(state);
  const starts = startsOf(state, color);
  const pw = powersFor(state, color, pieceId);
  let touch = !!(pw && pw.ghost);
  for (const [x, y] of cells) {
    if (x < 0 || y < 0 || x >= N || y >= N) return false;
    const i = y * N + x;
    if (b[i] !== -1 && !(pw && pw.raft && b[i] === WATER)) return false;
    if (!(pw && pw.free) && ((x > 0 && b[i - 1] === color) || (x < N - 1 && b[i + 1] === color) ||
        (y > 0 && b[i - N] === color) || (y < N - 1 && b[i + N] === color))) return false;
    if (touch) continue;
    // Une case de départ compte comme un coin de sa couleur.
    for (const [sx, sy] of starts) if (sx === x && sy === y) { touch = true; break; }
    if (!touch && (
      (x > 0 && y > 0 && b[i - N - 1] === color) || (x < N - 1 && y > 0 && b[i - N + 1] === color) ||
      (x > 0 && y < N - 1 && b[i + N - 1] === color) || (x < N - 1 && y < N - 1 && b[i + N + 1] === color)
    )) touch = true;
  }
  return touch;
}

// Cases vides où la couleur peut s'accrocher : ses cases de départ libres, et les coins de ses pièces.
export function getAnchors(state, color) {
  const b = state.board;
  const N = sizeOf(state);
  const sideOwn = (x, y, i) => (x > 0 && b[i - 1] === color) || (x < N - 1 && b[i + 1] === color) ||
    (y > 0 && b[i - N] === color) || (y < N - 1 && b[i + N] === color);
  const out = [];
  const seen = new Set();
  for (const [x, y] of startsOf(state, color)) {
    const i = y * N + x;
    if (b[i] === -1 && !sideOwn(x, y, i) && !seen.has(i)) { seen.add(i); out.push([x, y]); }
  }
  if (state.placed[color] === 0) return out;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (b[i] !== -1 || seen.has(i)) continue;
      if (sideOwn(x, y, i)) continue;
      if ((x > 0 && y > 0 && b[i - N - 1] === color) || (x < N - 1 && y > 0 && b[i - N + 1] === color) ||
          (x > 0 && y < N - 1 && b[i + N - 1] === color) || (x < N - 1 && y < N - 1 && b[i + N + 1] === color)) {
        out.push([x, y]);
      }
    }
  }
  return out;
}

// Liste les coups légaux. opts.any : s'arrête au premier ; opts.pieces : limite aux pièces données.
export function generateMoves(state, color, opts = {}) {
  let normal = null, wide = null;
  const moves = [];
  const pieceIds = [...new Set(opts.pieces || state.remaining[color])];
  for (const pid of pieceIds) {
    const piece = PIECE_BY_ID[pid];
    // Pièces à pouvoir : on essaie toutes les cases libres (ou d'eau), pas seulement les accroches.
    const anchors = powersFor(state, color, pid)
      ? (wide ||= state.board.flatMap((v, i) => (v === -1 || v === WATER ? [[i % sizeOf(state), Math.floor(i / sizeOf(state))]] : [])))
      : (normal ||= getAnchors(state, color));
    if (!anchors.length) continue;
    const seen = new Set();
    for (let oi = 0; oi < piece.orientations.length; oi++) {
      const orient = piece.orientations[oi];
      for (const [ax, ay] of anchors) {
        for (const [cx, cy] of orient) {
          const ox = ax - cx, oy = ay - cy;
          const k = oi * 10000 + (ox + 50) * 100 + (oy + 50);
          if (seen.has(k)) continue;
          seen.add(k);
          const cells = orient.map(([x, y]) => [x + ox, y + oy]);
          if (canPlace(state, color, cells, pid)) {
            moves.push({ pieceId: pid, cells });
            if (opts.any) return moves;
          }
        }
      }
    }
  }
  return moves;
}

export function hasAnyMove(state, color) {
  return state.remaining[color].length > 0 && generateMoves(state, color, { any: true }).length > 0;
}

// Vérifie un coup venant d'un client. Renvoie null si OK, sinon un message d'erreur.
export function validateMove(state, move) {
  if (state.finished) return 'La partie est terminée.';
  const color = state.turn;
  if (!move || typeof move !== 'object') return 'Coup invalide.';
  const piece = PIECE_BY_ID[move.pieceId];
  if (!piece) return 'Pièce inconnue.';
  if (!state.remaining[color].includes(piece.id)) return 'Pièce déjà posée.';
  const cells = move.cells;
  if (!Array.isArray(cells) || cells.length !== piece.size) return 'Forme invalide.';
  for (const c of cells) {
    if (!Array.isArray(c) || c.length !== 2 || !Number.isInteger(c[0]) || !Number.isInteger(c[1])) return 'Forme invalide.';
  }
  if (!piece.keys.has(shapeKey(cells))) return 'Forme invalide.';
  if (!canPlace(state, color, cells, piece.id)) {
    return state.placed[color] === 0
      ? 'La première pièce doit couvrir ton coin de départ.'
      : 'La pièce doit toucher ta couleur par un coin, jamais par un côté.';
  }
  return null;
}

// Applique un coup déjà validé puis passe au joueur suivant.
export function applyMove(state, move) {
  const color = state.turn;
  const cells = move.cells.map(([x, y]) => [x, y]);
  const N = sizeOf(state);
  for (const [x, y] of cells) state.board[y * N + x] = color;
  // Retire un seul exemplaire (il peut y en avoir deux en duel).
  const rem = state.remaining[color];
  rem.splice(rem.indexOf(move.pieceId), 1);
  state.placed[color]++;
  state.lastPiece[color] = move.pieceId;
  state.history.push({ c: color, p: move.pieceId, cells });
  if (state.wild && state.wild[color]) delete state.wild[color];
  if (state.time && state.turnStart) {
    const spent = Math.max(0, Date.now() - state.turnStart);
    state.time[color] += spent;
    state.turnsPlayed[color]++;
    state.maxTurn[color] = Math.max(state.maxTurn[color], spent);
  }
  advanceTurn(state);
  return state;
}

// Passe au prochain joueur capable de jouer ; les joueurs bloqués passent automatiquement.
export function advanceTurn(state) {
  const order = state.colorsInPlay;
  const idx = order.indexOf(state.turn);
  for (let i = 1; i <= order.length; i++) {
    const c = order[(idx + i) % order.length];
    if (state.out[c]) continue;
    if (!hasAnyMove(state, c)) {
      state.out[c] = true;
      state.history.push({ c, pass: true, done: state.remaining[c].length === 0 });
      continue;
    }
    state.turn = c;
    state.turnStart = Date.now();
    return;
  }
  state.finished = true;
  state.scores = computeScores(state);
}

export function remainingSquares(state, color) {
  return state.remaining[color].reduce((s, id) => s + PIECE_BY_ID[id].size, 0);
}

// -1 par carré non posé ; +15 si tout est posé ; +20 si le carré seul a été posé en dernier.
export function colorScore(state, color) {
  if (state.remaining[color].length === 0) return state.lastPiece[color] === 1 ? 20 : 15;
  return -remainingSquares(state, color);
}

export function computeScores(state) {
  const colors = [0, 1, 2, 3].map(c => (state.colorOwner[c] >= 0 ? colorScore(state, c) : null));
  const seats = gameSeatColors(state).map(cols => cols.reduce((s, c) => s + colors[c], 0));
  const ranking = seats
    .map((score, seat) => ({ seat, score }))
    .sort((a, b) => b.score - a.score);
  let rank = 0;
  ranking.forEach((r, i) => { if (i === 0 || r.score !== ranking[i - 1].score) rank = i + 1; r.rank = rank; });
  return { colors, seats, ranking };
}

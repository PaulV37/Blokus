// Intelligence artificielle : trois niveaux basés sur des heuristiques.
import { PIECE_BY_ID } from './pieces.js';
import { generateMoves, getAnchors, sizeOf } from './game.js';

export const AI_LEVELS = {
  easy: 'Facile',
  medium: 'Moyen',
  hard: 'Difficile',
};

// Prénoms des IA, selon l'âge : facile 0-25 ans, moyen 25-50 ans, difficile 50-100 ans.
export const AI_NAMES = {
  easy: ['Léo', 'Jade', 'Gabriel', 'Louise', 'Raphaël', 'Emma', 'Arthur', 'Ambre', 'Hugo', 'Lina', 'Nathan', 'Chloé', 'Lucas', 'Inès', 'Tom', 'Rose', 'Noah', 'Mia', 'Enzo', 'Manon'],
  medium: ['Julien', 'Céline', 'Nicolas', 'Aurélie', 'Sébastien', 'Émilie', 'Thomas', 'Sandrine', 'Kévin', 'Laetitia', 'Maxime', 'Élodie', 'Romain', 'Stéphanie', 'Mathieu', 'Audrey', 'Guillaume', 'Virginie', 'Jérémy', 'Camille'],
  hard: ['Bernard', 'Monique', 'Jean-Pierre', 'Françoise', 'Gérard', 'Jacqueline', 'Michel', 'Martine', 'Patrick', 'Josiane', 'Roger', 'Odette', 'Daniel', 'Simone', 'Christian', 'Ginette', 'Jean-Claude', 'Colette', 'Marcel', 'Huguette'],
};

// Tire un prénom du bon âge, différent de ceux déjà pris dans la partie.
export function pickAiName(level, taken = []) {
  const list = AI_NAMES[level] || AI_NAMES.medium;
  const free = list.filter(n => !taken.includes(n));
  const pool = free.length ? free : list;
  return pool[Math.floor(Math.random() * pool.length)];
}

function cheapScore(state, color, move) {
  const N = sizeOf(state);
  const CENTER = (N - 1) / 2;
  const piece = PIECE_BY_ID[move.pieceId];
  const turnNo = state.placed[color];
  const remaining = state.remaining[color].length;
  let s = piece.size * 10;

  // Début de partie : foncer vers le centre pour gagner de l'espace.
  if (turnNo < 8) {
    let best = Infinity;
    for (const [x, y] of move.cells) {
      const d = Math.abs(x - CENTER) + Math.abs(y - CENTER);
      if (d < best) best = d;
    }
    s += (N - best) * (turnNo < 4 ? 2.2 : 1.2);
  }

  // Garder le carré seul pour la fin (bonus de 20 points).
  if (move.pieceId === 1 && remaining > 1) s -= 25;

  // Nouvelles accroches créées autour de la pièce (calcul local).
  const b = state.board;
  const inPiece = new Set(move.cells.map(([x, y]) => y * N + x));
  const sideOf = (x, y) => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const j = ny * N + nx;
      if (inPiece.has(j) || b[j] === color) return true;
    }
    return false;
  };
  const corners = new Set();
  for (const [x, y] of move.cells) {
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const j = ny * N + nx;
      if (b[j] !== -1 || inPiece.has(j) || corners.has(j)) continue;
      if (!sideOf(nx, ny)) corners.add(j);
    }
  }
  s += corners.size * 2.5;

  // Occuper des cases d'accroche adverses.
  for (const [x, y] of move.cells) {
    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const v = b[ny * N + nx];
      if (v >= 0 && v !== color && state.colorOwner[v] !== state.colorOwner[color]) s += 0.8;
    }
  }
  return s;
}

function withMove(state, color, move, fn) {
  const b = state.board;
  const N = sizeOf(state);
  const prev = move.cells.map(([x, y]) => b[y * N + x]);
  for (const [x, y] of move.cells) b[y * N + x] = color;
  state.placed[color]++;
  try { return fn(); } finally {
    state.placed[color]--;
    move.cells.forEach(([x, y], k) => { b[y * N + x] = prev[k]; });
  }
}

export function chooseMove(state, color, level = 'medium') {
  const moves = generateMoves(state, color);
  if (!moves.length) return null;

  if (level === 'easy') {
    const maxSize = Math.max(...moves.map(m => m.cells.length));
    const pool = Math.random() < 0.55 ? moves.filter(m => m.cells.length >= maxSize - 1) : moves;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  const scored = moves.map(m => ({ m, s: cheapScore(state, color, m) + Math.random() * (level === 'hard' ? 1 : 4) }));
  scored.sort((a, b) => b.s - a.s);

  if (level === 'medium') {
    const top = scored.slice(0, 4);
    return top[Math.floor(Math.random() * Math.min(top.length, Math.random() < 0.6 ? 1 : top.length))].m;
  }

  // Difficile : on affine les 40 meilleurs coups par la mobilité réelle (accroches à soi vs adversaires).
  const me = state.colorOwner[color];
  const opponents = state.colorsInPlay.filter(c => state.colorOwner[c] !== me && !state.out[c]);
  const allies = state.colorsInPlay.filter(c => c !== color && state.colorOwner[c] === me && !state.out[c]);
  let best = null;
  for (const { m, s } of scored.slice(0, 40)) {
    const v = withMove(state, color, m, () => {
      const own = getAnchors(state, color).length;
      const ally = allies.reduce((t, c) => t + getAnchors(state, c).length, 0);
      const opp = opponents.reduce((t, c) => t + getAnchors(state, c).length, 0) / Math.max(1, opponents.length);
      return s + own * 1.6 + ally * 0.6 - opp * 1.4;
    });
    if (!best || v > best.v) best = { m, v };
  }
  return best.m;
}

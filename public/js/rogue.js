// Mode aventure (rogue-like) : logique pure — adversaires, boutique, bonus, quêtes, score, sauvegarde.
import { PIECES, EXTRA_PIECES, PIECE_BY_ID } from './shared/pieces.js';
import { AI_NAMES } from './shared/ai.js';

const SAVE_KEY = 'blokus.rogue';
const BEST_KEY = 'blokus.rogue.best';
const rnd = n => Math.floor(Math.random() * n);
const pick = arr => arr[rnd(arr.length)];
const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = rnd(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
const squares = ids => ids.reduce((t, id) => t + PIECE_BY_ID[id].size, 0);

export const PLAYER = 0;   // bleu, en haut à gauche
export const ENEMY = 2;    // adversaire principal, en bas à droite
const TIERS = ['easy', 'medium', 'hard'];

// Le joueur part désavantagé : moins de pièces que le tout premier adversaire.
export const START_DECK = [1, 2, 3, 4, 5, 8, 11];
export const START_GOLD = 15;
const SMALL = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const PENTAS = PIECES.filter(p => p.size === 5).map(p => p.id);
// Pièces originales : « formes » (sans pouvoir) et pièces à pouvoir.
export const ODD_PIECES = EXTRA_PIECES.filter(p => !p.power).map(p => p.id);
export const POWER_PIECES = EXTRA_PIECES.filter(p => p.power).map(p => p.id);
export const GHOST = 41, RAFT = 43, BOMB = 44, CHAMELEON = 45, RAINBOW = 48, MEGABOMB = 49;

// ----------------------------------------------------------------------
// Adversaires : l'âge = le numéro du niveau ; le prénom suit l'âge, comme les IA.
// ----------------------------------------------------------------------
export const isBoss = level => level % 10 === 0;
export const boardSize = level => Math.min(20, 8 + Math.floor((level - 1) / 4));

export const TRAITS = {
  first: { icon: '⚡', name: 'Rapide', desc: 'Joue en premier.' },
  rocks: { icon: '🪨', name: 'Rocailleux', desc: 'Encore plus de rochers sur le plateau.' },
  builder: { icon: '🧱', name: 'Bâtisseur', desc: '+3 pièces de 5 carrés.' },
  genius: { icon: '🧠', name: 'Génie', desc: 'Joue un cran plus fort.' },
  double: { icon: '🌀', name: 'Ubiquité', desc: 'Un point de départ de plus.' },
  pickpocket: { icon: '🦹', name: 'Pickpocket', desc: 'Te vole une pièce au hasard pour ce combat.' },
  saboteur: { icon: '💣', name: 'Saboteur', desc: 'Tu perds ta plus grosse pièce pour ce combat.' },
};
// Traits qu'un 💉 antidote peut annuler (les autres changent déjà le plateau ou les pièces).
const CANCELLABLE = ['first', 'genius', 'double', 'pickpocket', 'saboteur'];

function enemyTraits(level) {
  const pool = ['first'];
  if (level >= 6) pool.push('rocks');
  if (level >= 8) pool.push('builder');
  if (level >= 15) pool.push('genius');
  if (level >= 12) pool.push('pickpocket');
  if (level >= 22) pool.push('saboteur');
  if (level >= 35) pool.push('double');
  let n = 0;
  if (level >= 3) n = Math.random() < 0.5 ? 1 : 0;
  if (level >= 12) n = 1;
  if (level >= 25) n = 1 + (Math.random() < 0.5 ? 1 : 0);
  if (level >= 40) n = 2;
  if (level >= 60) n = 2 + (Math.random() < 0.5 ? 1 : 0);
  if (level >= 100) n = 3 + (Math.random() < 0.4 ? 1 : 0);
  if (isBoss(level)) n++;
  return shuffle(pool).slice(0, Math.min(n, pool.length));
}

// Avatar selon l'âge et le genre du prénom (dans AI_NAMES, les prénoms féminins sont aux rangs impairs).
function avatarFor(age, female) {
  if (age <= 3) return '👶';
  if (age <= 12) return female ? '👧' : pick(['👦', '🧒']);
  if (age <= 25) return female ? pick(['👩', '👱‍♀️']) : pick(['🧑', '👱‍♂️']);
  if (age <= 50) return female ? pick(['👩', '👩‍🦰', '👩‍🦱']) : pick(['🧔', '👨', '👨‍🦱']);
  if (age <= 75) return female ? '👩‍🦳' : pick(['👨‍🦳', '🧓']);
  return female ? '👵' : '👴';
}

// Équilibrage « hybride » :
// - combat normal : un seul adversaire, qui gagne un point de départ en plus au n°10, puis au n°30 ;
// - boss 👑 (tous les 10 niveaux) : une bande de 2 adversaires, 3 à partir du n°30.
export const foeCount = level => (!isBoss(level) ? 1 : level >= 30 ? 3 : 2);
export const bonusStarts = level => (isBoss(level) ? 0 : level >= 30 ? 2 : level >= 10 ? 1 : 0);
// Couleurs des adversaires : le principal en bas à droite, puis en haut à droite, puis en bas à gauche.
export const FOE_COLORS = [2, 1, 3];
// Départs bonus de l'adversaire seul, dans l'ordre.
const foeStartSpots = n => [[n - 1, 0], [0, n - 1], [n - 1, Math.floor(n / 2)], [Math.floor(n / 2), n - 1]];

// ---------- Décor : obstacles du plateau ----------
export const ROCK = -2;
export const TREE = -3;
export const WATER = -4;
export const BIOMES = {
  plain: { name: 'Plaine', icon: '🌾' },
  forest: { name: 'Forêt', icon: '🌲' },
  river: { name: 'Vallée de la rivière', icon: '🏞️' },
  mountain: { name: 'Montagne', icon: '⛰️' },
};

// Génère les obstacles : [[x, y, type]] (type = -2 rocher, -3 arbre, -4 eau) et les ponts (cases libres sur l'eau).
function makeTerrain(level, size, biome, rocky) {
  const cells = new Map();
  const bridges = [];
  const corners = [[0, 0], [size - 1, 0], [size - 1, size - 1], [0, size - 1]];
  const nearCorner = (x, y, d = 4) => corners.some(([cx, cy]) => Math.abs(cx - x) + Math.abs(cy - y) < d);
  const free = (x, y) => x >= 0 && y >= 0 && x < size && y < size && !cells.has(y * size + x);
  const put = (x, y, t) => { if (free(x, y) && !nearCorner(x, y)) cells.set(y * size + x, [x, y, t]); };
  const scatter = (t, count) => {
    for (let k = 0, tries = 0; k < count && tries < 600; tries++) {
      const x = rnd(size), y = rnd(size);
      if (!free(x, y) || nearCorner(x, y)) continue;
      put(x, y, t); k++;
    }
  };
  const area = size * size;
  // Rivière qui serpente au milieu du plateau, avec des ponts.
  if (biome === 'river') {
    const vertical = Math.random() < 0.5;
    let pos = Math.floor(size / 2) + rnd(3) - 1;
    const river = [];
    for (let t = 0; t < size; t++) {
      if (t > 0 && Math.random() < 0.35) pos = Math.max(3, Math.min(size - 4, pos + (Math.random() < 0.5 ? -1 : 1)));
      const [x, y] = vertical ? [pos, t] : [t, pos];
      river.push([x, y]);
      // Quand la rivière tourne, on bouche le coin pour qu'elle reste continue.
      if (t > 0) {
        const [px, py] = river[river.length - 2];
        if (px !== x && py !== y) river.push(vertical ? [x, py] : [px, y]);
      }
    }
    const nb = size >= 16 ? 3 : 2;
    const bridgeAt = new Set();
    for (let k = 0; k < nb; k++) bridgeAt.add(Math.floor(((k + 0.5) * size) / nb) + rnd(3) - 1);
    for (const [x, y] of river) {
      const along = vertical ? y : x;
      if (bridgeAt.has(along)) { bridges.push(y * size + x); continue; }
      if (free(x, y)) cells.set(y * size + x, [x, y, WATER]);
    }
    scatter(TREE, Math.round(area * 0.02));
  } else if (biome === 'forest') {
    scatter(TREE, Math.round(area * (0.04 + Math.min(level, 60) * 0.0006)));
    scatter(ROCK, Math.round(area * 0.008));
  } else if (biome === 'mountain') {
    scatter(ROCK, Math.round(area * 0.05));
    scatter(TREE, Math.round(area * 0.01));
  } else {
    scatter(TREE, Math.round(area * 0.015));
    scatter(ROCK, Math.round(area * 0.008));
  }
  if (rocky) scatter(ROCK, Math.max(2, Math.round(area * (level > 100 ? 0.05 : 0.03))));
  return { obstacles: [...cells.values()], bridges };
}

function pickBiome(level, size) {
  if (level <= 2) return 'plain';
  const pool = ['plain', 'forest'];
  if (size >= 12) pool.push('river', 'river');
  if (level >= 15) pool.push('mountain');
  return pick(pool);
}

function makeFoe(age, deckCount, used, level) {
  const tier = age <= 25 ? 'easy' : age <= 50 ? 'medium' : 'hard';
  const names = AI_NAMES[tier].filter(nm => !used.includes(nm));
  const name = pick(names.length ? names : AI_NAMES[tier]);
  used.push(name);
  const female = AI_NAMES[tier].indexOf(name) % 2 === 1;
  const deck = SMALL.slice(0, Math.min(deckCount, SMALL.length));
  const pentas = shuffle(PENTAS.slice());
  while (deck.length < deckCount) deck.push(pentas.length ? pentas.shift() : pick(PENTAS));
  // Réserve de pièces en plus : l'adversaire en reçoit quand ton jeu grossit (voir enemyDecksFor).
  // Les adversaires aguerris piochent aussi dans les formes originales.
  const odd = level >= 20 ? shuffle(ODD_PIECES.slice()).slice(0, Math.min(6, Math.floor(level / 15))) : [];
  const extraPool = shuffle([...PENTAS, ...PENTAS, ...SMALL.slice(4), ...PENTAS, ...odd]);
  return { name, age, avatar: avatarFor(age, female), deck, extraPool };
}

export function makeEnemy(level) {
  // Force de l'IA : facile seulement au tout début, puis moyenne, puis difficile.
  let tier = level <= 5 ? 0 : level <= 18 ? 1 : 2;
  const traits = enemyTraits(level);
  if (isBoss(level)) tier++;
  if (traits.includes('genius')) tier++;
  const size = boardSize(level);
  const nFoes = foeCount(level);

  // Pièces de chaque adversaire (un peu moins chacun quand ils sont plusieurs à se partager le plateau).
  let count = 10 + Math.floor(level * 0.6);
  if (isBoss(level)) count += 3;
  if (traits.includes('builder')) count += 3;
  if (level > 100) count += Math.floor((level - 100) / 5);
  count = Math.min(count, 42 + Math.floor(Math.max(0, level - 100) / 10));
  count = Math.max(8, Math.round(count * (nFoes === 1 ? 1 : nFoes === 2 ? 0.7 : 0.55)));

  const used = [];
  const foes = [];
  for (let k = 0; k < nFoes; k++) {
    const age = k === 0 ? level : Math.max(1, level + rnd(9) - 4);
    foes.push(makeFoe(age, count, used, level));
  }
  // Ubiquité impossible quand les coins sont déjà pris par d'autres adversaires.
  const tr = nFoes > 1 ? traits.filter(t => t !== 'double') : traits;
  const biome = pickBiome(level, size);
  const terrain = makeTerrain(level, size, biome, tr.includes('rocks'));
  const main = foes[0];
  return {
    level,
    // Champs du chef (adversaire principal), pour l'affichage.
    age: main.age, name: main.name, avatar: main.avatar, deck: main.deck,
    foes,
    tier: Math.min(2, tier),
    boss: isBoss(level),
    starts: 1 + bonusStarts(level),
    traits: tr, size, biome,
    obstacles: terrain.obstacles,
    bridges: terrain.bridges,
  };
}

// Noms des adversaires : « Léo », « Léo & Jade », « Léo, Jade & Tom ».
export function foeNames(e) {
  const list = (e.foes || [e]).map(f => f.name);
  return list.length === 1 ? list[0] : list.slice(0, -1).join(', ') + ' & ' + list[list.length - 1];
}

// Nombre de points de départ de l'adversaire principal pour ce combat.
export function foeStarts(run) {
  const e = run.enemy;
  const base = e.starts || 1;
  return base + (e.traits.includes('double') && (e.foes || [e]).length === 1 ? 1 : 0);
}

// ----------------------------------------------------------------------
// Outils de score (contexte calculé à partir du plateau)
// ----------------------------------------------------------------------
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function ctxOf(g, run, color, q) {
  const n = g.size, b = g.board;
  const at = (x, y) => (x < 0 || y < 0 || x >= n || y >= n ? null : b[y * n + x]);
  const mine = [];
  for (let i = 0; i < b.length; i++) if (b[i] === color) mine.push([i % n, Math.floor(i / n)]);
  const moves = g.history.filter(ev => !ev.pass && ev.c === color);
  const foes = g.colorsInPlay.filter(c => c !== color);
  return { g, n, b, at, mine, moves, foes, run, q: q || {}, color, biome: (g.decor && g.decor.biome) || 'plain', bridges: (g.decor && g.decor.bridges) || [], marks: (g.decor && g.decor.marks) || {} };
}
// Cases (distinctes) voisines de tes carrés qui vérifient pred.
function touching(c, pred) {
  const s = new Set();
  for (const [x, y] of c.mine) for (const [dx, dy] of N4) { const v = c.at(x + dx, y + dy); if (v !== null && pred(v)) s.add((y + dy) * c.n + x + dx); }
  return s;
}
// Nombre de côtés en contact entre tes carrés et ceux des adversaires.
export function sideContacts(c) {
  let k = 0;
  for (const [x, y] of c.mine) for (const [dx, dy] of N4) { const v = c.at(x + dx, y + dy); if (v !== null && v >= 0 && v !== c.color) k++; }
  return k;
}
const inEnemyHalf = (c, [x, y]) => x + y > c.n - 1;
// Zone centrale du plateau (2×2 sur un petit plateau, jusqu'à 6×6 sur un grand).
export function centerZone(n) {
  const out = [];
  const m = (n - 1) / 2, r = n / 6;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (Math.abs(x - m) < r && Math.abs(y - m) < r) out.push([x, y]);
  return out;
}
export function centerCells(n) {
  const a = Math.floor((n - 1) / 2), b = Math.ceil((n - 1) / 2);
  const out = [];
  for (const y of new Set([a, b])) for (const x of new Set([a, b])) out.push([x, y]);
  return out;
}
// Ordre dans lequel les couleurs se sont retrouvées bloquées.
function passOrder(g) { return g.history.filter(ev => ev.pass).map(ev => ({ c: ev.c, done: ev.done })); }
const hashStr = s => { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };

// ----------------------------------------------------------------------
// Bonus (achetés à la boutique avec l'or)
// kind : (rien) bonus permanent cumulable (max), 'instant' (effet immédiat), 'once' (consommé),
//        'unique' (une seule fois), 'power' (charges utilisables en combat), 'quest' (objectif passif).
// pts(c) : points de fin de combat (par exemplaire). setup(s, k, run) : prépare le combat.
// ----------------------------------------------------------------------
const P = (icon, name, desc, rarity, extra = {}) => ({ icon, name, desc, rarity, ...extra });
const piecesOf = (c, test) => c.moves.filter(ev => test(ev.cells.length, ev)).length;

export const PERKS = {
  // ======================= Points =======================
  penta: P('⭐', 'Maître des pentos', '+1 point par pièce de 5 posée.', 'common', { max: 2, pts: c => piecesOf(c, s => s === 5) }),
  tetra: P('🔷', 'Ami des tétras', '+1 point par pièce de 4 posée.', 'common', { max: 2, pts: c => piecesOf(c, s => s === 4) }),
  trio: P('🔺', 'Fan des trios', '+1 point par pièce de 3 posée.', 'common', { max: 2, pts: c => piecesOf(c, s => s === 3) }),
  mini: P('🐜', 'Petites mains', '+2 points par pièce de 1 ou 2 carrés posée.', 'common', { max: 2, pts: c => 2 * piecesOf(c, s => s <= 2) }),
  giant: P('🦕', 'Gros gabarit', '+3 points par pièce de 6 carrés ou plus posée.', 'rare', { max: 2, pts: c => 3 * piecesOf(c, s => s >= 6) }),
  perfect: P('🏆', 'Perfectionniste', '+12 points si tu poses toutes tes pièces.', 'common', { max: 2, pts: c => (c.g.remaining[c.color].length === 0 ? 12 : 0) }),
  mono: P('🐭', 'Final en beauté', '+10 points si ta dernière pièce posée est le carré seul.', 'rare', { max: 2, pts: c => (c.g.remaining[c.color].length === 0 && c.g.lastPiece[c.color] === 1 ? 10 : 0) }),
  edge: P('🧱', 'Frontalier', '+1 point pour 2 carrés posés sur le bord du plateau.', 'common', { max: 2, pts: c => Math.floor(c.mine.filter(([x, y]) => x === 0 || y === 0 || x === c.n - 1 || y === c.n - 1).length / 2) }),
  roots: P('🌿', 'Racines', '+1 point par carré à 3 cases ou moins de ton coin de départ.', 'common', { max: 2, pts: c => c.mine.filter(([x, y]) => x <= 3 && y <= 3).length }),
  variety: P('🎲', 'Touche-à-tout', '+1 point pour 2 formes différentes posées.', 'common', { max: 2, pts: c => Math.floor(new Set(c.moves.map(ev => ev.p)).size / 2) }),
  forestFriend: P('🌳', 'Ami des arbres', '+2 points par arbre que tes pièces touchent.', 'common', { max: 2, pts: c => 2 * touching(c, v => v === TREE).size }),
  rockFriend: P('🧗', 'Grimpeur', '+2 points par rocher que tes pièces touchent.', 'common', { max: 2, pts: c => 2 * touching(c, v => v === ROCK).size }),
  fisher: P('🎣', 'Pêcheur', '+1 point par case d\'eau que tes pièces touchent.', 'common', { max: 2, pts: c => touching(c, v => v === WATER).size }),
  plainKid: P('🌾', 'Enfant des plaines', '+8 points dans les plaines.', 'common', { max: 2, pts: c => (c.biome === 'plain' ? 8 : 0) }),
  elf: P('🧝', 'Elfe des bois', '+8 points en forêt.', 'common', { max: 2, pts: c => (c.biome === 'forest' ? 8 : 0) }),
  sailor: P('⛵', 'Marin d\'eau douce', '+10 points dans la vallée de la rivière.', 'common', { max: 2, pts: c => (c.biome === 'river' ? 10 : 0) }),
  mountaineer: P('🏔️', 'Montagnard', '+10 points en montagne.', 'common', { max: 2, pts: c => (c.biome === 'mountain' ? 10 : 0) }),
  earlyBird: P('🌞', 'Lève-tôt', '+6 points si tu joues en premier.', 'common', { max: 2, pts: c => { const f = c.g.history.find(ev => !ev.pass); return f && f.c === c.color ? 6 : 0; } }),
  lucky: P('🍀', 'Trèfle à 4 feuilles', 'Entre +1 et +10 points au hasard à chaque combat.', 'common', { max: 2, pts: c => 1 + (hashStr(c.g.id) % 10) }),
  zen: P('🧘', 'Zen', '+6 points si tu n\'utilises aucun pouvoir pendant le combat.', 'common', { max: 2, pts: c => (c.q.usedPower ? 0 : 6) }),
  medal: P('🏅', 'Médaille', '+1 point pour 2 victoires déjà gagnées (max +15).', 'common', { kind: 'unique', pts: c => Math.min(15, Math.floor((c.run.wins || 0) / 2)) }),
  accountant: P('🔢', 'Comptable', '+1 point par tranche de 10 🪙 que tu possèdes (max +10).', 'common', { kind: 'unique', pts: c => Math.min(10, Math.floor(c.run.coins / 10)) }),
  centerZone: P('🔆', 'Cœur de cible', '+1 point par carré posé dans la zone centrale (marquée sur le plateau).', 'rare', { max: 2, pts: c => { const z = new Set(centerZone(c.n).map(([x, y]) => y * c.n + x)); return c.mine.filter(([x, y]) => z.has(y * c.n + x)).length; } }),
  corner: P('📐', 'Coins de table', '+5 points par coin du plateau occupé.', 'rare', { max: 2, pts: c => 5 * [[0, 0], [c.n - 1, 0], [c.n - 1, c.n - 1], [0, c.n - 1]].filter(([x, y]) => c.at(x, y) === c.color).length }),
  invader: P('🏴', 'Envahisseur', '+1 point pour 2 carrés posés dans la moitié adverse.', 'rare', { max: 2, pts: c => Math.floor(c.mine.filter(p => inEnemyHalf(c, p)).length / 2) }),
  wall: P('🛡️', 'Muraille', '+1 point pour 2 côtés en contact avec un adversaire.', 'rare', { max: 2, pts: c => Math.floor(sideContacts(c) / 2) }),
  diag: P('↘️', 'Funambule', '+1 point par carré posé sur une des deux grandes diagonales.', 'rare', { max: 2, pts: c => c.mine.filter(([x, y]) => x === y || x + y === c.n - 1).length }),
  lastBig: P('🎆', 'Bouquet final', '+8 points si ta dernière pièce posée fait 5 carrés ou plus.', 'rare', { max: 2, pts: c => (c.moves.length && c.moves[c.moves.length - 1].cells.length >= 5 ? 8 : 0) }),
  firstBig: P('🚀', 'Départ canon', '+5 points si ta première pièce fait 5 carrés ou plus.', 'rare', { max: 2, pts: c => (c.moves.length && c.moves[0].cells.length >= 5 ? 5 : 0) }),
  combo2: P('🔗', 'Enchaînement', '+2 points chaque fois que tu poses deux pièces de 5 d\'affilée.', 'rare', { max: 2, pts: c => { let k = 0; for (let i = 1; i < c.moves.length; i++) if (c.moves[i].cells.length === 5 && c.moves[i - 1].cells.length === 5) k++; return 2 * k; } }),
  blocker: P('🚧', 'Bloqueur', '+6 points par adversaire bloqué avant toi.', 'rare', { max: 2, pts: c => { const o = passOrder(c.g); const me = o.findIndex(p => p.c === c.color); return 6 * o.filter((p, i) => p.c !== c.color && !p.done && (me < 0 || i < me)).length; } }),
  survivor: P('🏁', 'Dernier debout', '+8 points si tu es le dernier à pouvoir jouer.', 'rare', { max: 2, pts: c => { const o = passOrder(c.g); return c.g.finished && o.length && o[o.length - 1].c === c.color ? 8 : 0; } }),
  bridgeKeeper: P('🌉', 'Gardien du pont', '+5 points par pont occupé.', 'rare', { max: 2, pts: c => 5 * c.bridges.filter(i => c.b[i] === c.color).length }),
  artist: P('🎨', 'Artiste', '+4 points par adversaire différent que tes pièces touchent.', 'rare', { max: 2, pts: c => 4 * new Set([...touching(c, v => v >= 0 && v !== c.color)].map(i => c.b[i])).size }),
  spelunker: P('🕳️', 'Spéléologue', '+2 points par case vide entièrement entourée par tes pièces.', 'rare', { max: 2, pts: c => { let k = 0; for (let i = 0; i < c.b.length; i++) { if (c.b[i] !== -1) continue; const x = i % c.n, y = Math.floor(i / c.n); if (N4.every(([dx, dy]) => { const v = c.at(x + dx, y + dy); return v === null || v === c.color; })) k++; } return 2 * k; } }),
  farCorner: P('🔭', 'Longue-vue', '+10 points si tu poses un carré tout près du coin adverse (3 cases).', 'rare', { max: 2, pts: c => (c.mine.some(([x, y]) => x >= c.n - 4 && y >= c.n - 4) ? 10 : 0) }),
  bossHunter: P('👑', 'Chasseur de boss', '+15 points contre les boss.', 'rare', { max: 2, pts: c => (c.run.enemy.boss ? 15 : 0) }),
  underdog: P('🐢', 'Outsider', '+1 point pour 2 carrés de retard sur l\'adversaire au début du combat.', 'rare', { kind: 'unique', pts: c => { const sq0 = col => squares(c.g.remaining[col]) + c.g.history.filter(ev => !ev.pass && ev.c === col).reduce((t, ev) => t + ev.cells.length, 0); const best = Math.max(...c.foes.map(sq0)); return Math.max(0, Math.floor((best - sq0(c.color)) / 2)); } }),

  // ======================= Or =======================
  interest: P('💸', 'Tirelire', '+15 % d\'or gagné à chaque victoire.', 'common', { max: 3 }),
  tip: P('💵', 'Pourboire', '+4 🪙 à chaque victoire.', 'common', { max: 3 }),
  consolation: P('🩹', 'Bon perdant', 'Les défaites rapportent 3 fois plus d\'or.', 'common', { kind: 'unique' }),
  bank: P('🏦', 'Livret A', 'À chaque victoire, +10 % de l\'or que tu possèdes (max +12 🪙).', 'rare', { max: 2 }),
  bounty: P('🎯', 'Prime', '+4 🪙 par adversaire battu.', 'rare', { max: 3 }),
  streak: P('📈', 'Série', '+2 🪙 par victoire d\'affilée (max +16 🪙).', 'rare', { kind: 'unique' }),
  bossGold: P('💎', 'Butin royal', 'Les boss rapportent deux fois plus d\'or.', 'rare', { kind: 'unique' }),

  // ======================= Boutique =======================
  sale: P('🏷️', 'Carte de fidélité', 'Tout coûte 20 % moins cher à la boutique.', 'rare', { kind: 'unique' }),
  coupon: P('✂️', 'Coupon', 'Les pièces coûtent 30 % moins cher.', 'rare', { kind: 'unique' }),
  negotiator: P('🤝', 'Négociateur', 'La première relance de chaque boutique est gratuite.', 'rare', { kind: 'unique' }),
  bigShop: P('🏪', 'Grande boutique', 'Un bonus de plus proposé à chaque boutique.', 'rare', { kind: 'unique' }),
  vip: P('💳', 'Carte VIP', 'Les bonus légendaires apparaissent deux fois plus souvent.', 'legendary', { kind: 'unique' }),

  // ======================= Vies =======================
  life: P('❤️', 'Cœur en plus', '+1 vie.', 'rare', { kind: 'instant' }),
  heart3: P('💖', 'Cœur de lion', '+3 vies.', 'legendary', { kind: 'instant' }),
  shield: P('🔰', 'Bouclier', 'Ta prochaine défaite ne coûte pas de vie.', 'rare', { kind: 'once', max: 2 }),
  closeCall: P('😅', 'De justesse', 'Une défaite de 5 points ou moins ne coûte pas de vie.', 'rare', { kind: 'unique' }),
  regen: P('🌱', 'Régénération', '+1 vie toutes les 5 victoires.', 'rare', { kind: 'unique' }),
  phoenix: P('🐦‍🔥', 'Phénix', 'Quand tu perds ta dernière vie, tu renais avec 2 vies (une seule fois).', 'legendary', { kind: 'once', max: 1 }),
  vampire: P('🧛', 'Vampire', 'Chaque boss vaincu te donne une vie de plus.', 'legendary', { kind: 'unique' }),

  // ======================= Préparation des combats =======================
  sleep: P('😴', 'Somnifère', 'Le prochain adversaire joue un cran moins fort.', 'common', { kind: 'once', max: 1 }),
  hypnosis: P('😵‍💫', 'Hypnose', 'Les adversaires jouent toujours un cran moins fort.', 'legendary', { kind: 'unique' }),
  first: P('🏁', 'Toujours premier', 'Tu joues toujours en premier.', 'legendary', { kind: 'unique' }),
  lateRiser: P('😪', 'Grasse matinée', 'Tu poses deux pièces avant que l\'adversaire se réveille.', 'rare', { kind: 'unique' }),
  start2: P('🚩', 'Deuxième départ', 'Tu peux aussi partir du coin en bas à gauche.', 'legendary', { kind: 'unique' }),
  startCenter: P('📍', 'Parachute', 'Tu peux aussi partir du centre du plateau.', 'legendary', { kind: 'unique' }),
  sabotage: P('🧨', 'Sabotage', 'Chaque adversaire perd sa plus grosse pièce à chaque combat.', 'rare', { max: 2 }),
  thief: P('🦊', 'Petit voleur', 'À chaque combat, tu voles une pièce au hasard à l\'adversaire.', 'rare', { max: 2 }),
  disarm: P('🗡️', 'Désarmement', 'L\'adversaire principal perd 2 pièces au hasard à chaque combat.', 'rare', { max: 2 }),
  embargo: P('🚫', 'Embargo', 'Chaque adversaire perd une pièce de 5 au hasard à chaque combat.', 'rare', { max: 2 }),
  antidote: P('💉', 'Antidote', 'Annule un trait de l\'adversaire à chaque combat.', 'legendary', { max: 2 }),
  tiny: P('🐁', 'Souris', '+1 carré seul en plus à chaque combat.', 'common', { max: 3 }),
  reinforce: P('📦', 'Renforts', '+1 pièce de 3 en plus à chaque combat.', 'common', { max: 3 }),
  pentaBox: P('🎁', 'Colis surprise', '+1 pièce de 5 au hasard à chaque combat.', 'rare', { max: 2 }),
  duplicate: P('🪞', 'Miroir', 'Ta plus grosse pièce est en double à chaque combat.', 'rare', { kind: 'unique' }),
  backpack: P('🎒', 'Sac à dos', '+1 pièce originale au hasard à chaque combat.', 'rare', { max: 2 }),
  ghostGift: P('👻', 'Esprit frappeur', '+1 pièce Fantôme (se pose n\'importe où) à chaque combat.', 'rare', { max: 2 }),
  bombGift: P('💣', 'Artificier', '+1 Bombe (explose en arrivant) à chaque combat.', 'rare', { max: 2 }),
  raftGift: P('🛶', 'Batelier', '+1 Radeau (se pose sur l\'eau) à chaque combat.', 'common', { kind: 'unique' }),
  treeWall: P('🌲', 'Haie', '3 arbres poussent près du départ de l\'adversaire.', 'common', { max: 2 }),
  rockfall: P('🪨', 'Éboulement', '3 rochers tombent près du départ de l\'adversaire.', 'rare', { max: 2 }),
  homeClear: P('🏡', 'Jardin propre', 'Aucun obstacle près de ton coin de départ.', 'common', { kind: 'unique' }),
  broom: P('🪓', 'Bûcheron', 'Plus aucun arbre sur tes plateaux.', 'rare', { kind: 'unique' }),
  miner: P('⛏️', 'Mineur', 'Plus aucun rocher sur tes plateaux.', 'rare', { kind: 'unique' }),

  // ======================= Pouvoirs (charges par combat) =======================
  hint: P('💡', 'Conseil de Mamie', '+1 indice par combat : te montre un très bon coup.', 'common', { kind: 'power', max: 3 }),
  undo: P('↩️', 'Retour en arrière', '+1 annulation par combat : reviens avant ton dernier coup.', 'rare', { kind: 'power', max: 3 }),
  double: P('⏩', 'Double tour', '+1 double tour par combat : rejoue juste après ton coup.', 'rare', { kind: 'power', max: 2 }),
  breaker: P('🏓', 'Casse-brique', '+1 balle par combat : elle rebondit et casse 4 carrés adverses (ou obstacles).', 'rare', { kind: 'power', max: 3 }),
  meteor: P('☄️', 'Météore', '+1 météore par combat : casse 3 carrés adverses au hasard.', 'rare', { kind: 'power', max: 3 }),
  swap: P('🔄', 'Échange', '+1 échange par combat : ta plus petite pièce devient une pièce de 5.', 'rare', { kind: 'power', max: 2 }),
  fire: P('🔥', 'Incendie', '+1 incendie par combat : brûle tous les arbres du plateau.', 'common', { kind: 'power', max: 2 }),
  dynamite: P('🧯', 'Dynamite', '+1 dynamite par combat : fait sauter tous les rochers.', 'common', { kind: 'power', max: 2 }),
  portal: P('🌀', 'Portail', '+1 portail par combat : ta prochaine pièce se pose n\'importe où.', 'rare', { kind: 'power', max: 2 }),
  arrow: P('🏹', 'Flèche', '+1 flèche par combat : détruit la dernière pièce posée par un adversaire.', 'legendary', { kind: 'power', max: 2 }),
  magnet: P('🧲', 'Aimant', '+1 aimant par combat : jusqu\'à 4 carrés adverses collés à toi deviennent les tiens.', 'legendary', { kind: 'power', max: 2 }),
  storm: P('🌩️', 'Foudre', '+1 éclair par combat : détruit la plus grosse pièce adverse posée.', 'legendary', { kind: 'power', max: 1 }),
  iceAge: P('❄️', 'Ère glaciaire', '+1 ère glaciaire par combat : après ton coup, tu rejoues deux fois.', 'legendary', { kind: 'power', max: 1 }),

  // ======================= Quêtes (objectifs passifs) =======================
  qCenter: P('🎯', 'Quête : plein centre', 'Passif : couvre une case du centre (marquée 🎯) → +15 points.', 'common', { kind: 'quest' }),
  qChest: P('🗝️', 'Quête : chasse au trésor', 'Passif : occupe la case du coffre 💰 → +25 🪙.', 'common', { kind: 'quest' }),
  qNature: P('🍃', 'Quête : randonneur', 'Passif : touche 5 arbres ou rochers → l\'adversaire perd sa plus grosse pièce.', 'common', { kind: 'quest' }),
  qMarathon: P('🏃', 'Quête : marathon', 'Passif : pose 8 pièces → tu rejoues tout de suite.', 'common', { kind: 'quest' }),
  qCombo: P('🔥', 'Quête : combo', 'Passif : pose 3 pièces de 5 d\'affilée → tu rejoues tout de suite.', 'rare', { kind: 'quest' }),
  qContact: P('🤜', 'Quête : bagarreur', 'Passif : touche l\'adversaire par 6 côtés → il perd sa plus grosse pièce.', 'rare', { kind: 'quest' }),
  qEdges: P('🗺️', 'Quête : cartographe', 'Passif : touche les 4 bords du plateau → +20 points.', 'rare', { kind: 'quest' }),
  qAlchemist: P('⚗️', 'Quête : alchimiste', 'Passif : pose 2 pièces en or → +20 🪙.', 'rare', { kind: 'quest' }),
  qHalf: P('🏴‍☠️', 'Quête : conquérant', 'Passif : pose 3 pièces dans la moitié adverse → +15 points.', 'rare', { kind: 'quest' }),
  qArchitect: P('🏗️', 'Quête : architecte', 'Passif : pose une pièce de 6 carrés ou plus → tu rejoues.', 'rare', { kind: 'quest' }),
  qConstellation: P('✴️', 'Quête : constellation', 'Passif : pose 5 pièces de 5 → +1 balle de casse-brique.', 'rare', { kind: 'quest' }),
  qTower: P('🚩', 'Quête : drapeau', 'Passif : occupe la case drapeau 🚩 → l\'adversaire perd 2 pièces.', 'rare', { kind: 'quest' }),
  qCorners: P('🧭', 'Quête : explorateur', 'Passif : occupe les coins libres du plateau → la 1re pièce de ton adversaire principal devient la tienne !', 'legendary', { kind: 'quest' }),

  // ======================= Effets immédiats =======================
  gold: P('✨', 'Pièce en or', 'Une de tes pièces au hasard rapporte le double de points.', 'rare', { kind: 'instant' }),
  goldRush: P('🤑', 'Ruée vers l\'or', 'Deux de tes pièces deviennent des pièces en or.', 'legendary', { kind: 'instant' }),
  scratch: P('🎟️', 'Ticket à gratter', 'Gagne entre 0 et 40 🪙 (plus en avançant).', 'common', { kind: 'instant' }),
  envelope: P('🧧', 'Enveloppe', '+1 🪙 par adversaire déjà rencontré.', 'common', { kind: 'instant' }),
  mutation: P('🧬', 'Mutation', 'Une de tes petites pièces devient une pièce de 5.', 'rare', { kind: 'instant' }),
  forge: P('🔨', 'Forge', '+1 pièce originale au hasard, pour toujours.', 'rare', { kind: 'instant' }),
  chameleon: P('🦎', 'Caméléon', '+1 pièce Caméléon (peut toucher tes pièces par un côté), pour toujours.', 'rare', { kind: 'instant' }),
  rainbow: P('🌈', 'Arc-en-ciel', '+1 pièce Arc-en-ciel (7 carrés, points ×2), pour toujours.', 'legendary', { kind: 'instant' }),
  megaBomb: P('☢️', 'Double bombe', '+1 Double bombe (explose en arrivant), pour toujours.', 'legendary', { kind: 'instant' }),
  dragon: P('🐉', 'Trésor du dragon', 'Chaque boss vaincu te donne une pièce originale.', 'rare', { kind: 'unique' }),
};

export const RARITY = {
  common: { label: 'Commune', price: 12 },
  rare: { label: 'Rare', price: 26 },
  legendary: { label: 'Légendaire', price: 50 },
};

export const QUESTS = Object.keys(PERKS).filter(k => PERKS[k].kind === 'quest');
export const POWERS_KEYS = Object.keys(PERKS).filter(k => PERKS[k].kind === 'power');

// Cumul maximum de chaque bonus (les quêtes et bonus uniques : 1 seule fois).
export function maxStack(k) {
  const p = PERKS[k];
  if (p.kind === 'unique' || p.kind === 'quest') return 1;
  if (p.kind === 'instant') return 99;
  return p.max || 2;
}
const isOwnedMax = (run, k) => PERKS[k].kind !== 'instant' && (run.perks[k] || 0) >= maxStack(k);

// ----------------------------------------------------------------------
// Boutique
// ----------------------------------------------------------------------
export const inflation = run => 1 + (run.level - 1) * 0.05;

function piecePrice(id) {
  const p = PIECE_BY_ID[id];
  return 6 + p.size * 3 + (p.power ? 12 : 0);
}
function pieceRarity(id) {
  const p = PIECE_BY_ID[id];
  if (p.power) return 'legendary';
  return p.size >= 5 || id > 21 ? 'rare' : 'common';
}

export function priceOf(run, offer) {
  const base = offer.type === 'piece' ? piecePrice(offer.id) : RARITY[offer.rarity].price;
  let mult = inflation(run) * (run.perks.sale ? 0.8 : 1);
  if (offer.type === 'piece' && run.perks.coupon) mult *= 0.7;
  return Math.max(1, Math.round(base * mult));
}

function rollRarity(boss, vip) {
  const r = Math.random() * 100;
  const leg = (boss ? 30 : 9) * (vip ? 2 : 1);
  if (boss) return r < leg ? 'legendary' : r < 75 ? 'rare' : 'common';
  return r < leg ? 'legendary' : r < 40 ? 'rare' : 'common';
}

// Boutique : 2 pièces (dont souvent une originale) + 3 bonus (4 avec la grande boutique).
export function rollShop(run, boss = false) {
  const offers = [];
  const classic = shuffle([...SMALL.slice(2), ...PENTAS, ...PENTAS]);
  const originals = shuffle([...ODD_PIECES, ...ODD_PIECES, ...POWER_PIECES]);
  const pickPiece = list => list.find(id => !offers.some(o => o.id === id));
  // À partir du n°3, une des deux pièces est souvent une forme originale (ou une pièce à pouvoir).
  const firstOdd = run.level >= 3 && Math.random() < 0.6;
  for (const list of [firstOdd ? originals : classic, Math.random() < 0.25 && run.level >= 6 ? originals : classic]) {
    const id = pickPiece(list);
    if (id) offers.push({ type: 'piece', id, rarity: pieceRarity(id) });
  }
  const used = new Set();
  const nPerks = 3 + (run.perks.bigShop ? 1 : 0);
  for (let i = 0; i < nPerks; i++) {
    const rarity = rollRarity(boss, run.perks.vip);
    const ok = k => !used.has(k) && !isOwnedMax(run, k);
    let options = Object.keys(PERKS).filter(k => PERKS[k].rarity === rarity && ok(k));
    if (!options.length) options = Object.keys(PERKS).filter(ok);
    if (!options.length) break;
    const key = pick(options);
    used.add(key);
    offers.push({ type: 'perk', key, rarity: PERKS[key].rarity });
  }
  return { offers, rerolls: 0, boss };
}

export const rerollPrice = (shop, run) => (run && run.perks.negotiator && shop.rerolls === 0 ? 0 : 6 + shop.rerolls * 4);

// Applique un achat. Renvoie un petit texte décrivant l'effet.
export function applyOffer(run, offer) {
  if (offer.type === 'piece') {
    run.deck.push(offer.id);
    return `${PIECE_BY_ID[offer.id].name} rejoint tes pièces !`;
  }
  const k = offer.key;
  const addGold = n => {
    const choices = [...new Set(run.deck)].filter(id => !run.gold.includes(id) && !PIECE_BY_ID[id].power);
    const got = shuffle(choices).slice(0, n);
    run.gold.push(...got);
    return got;
  };
  const oddGift = () => { const id = pick(ODD_PIECES); run.deck.push(id); return id; };
  switch (k) {
    case 'life': run.lives++; return '+1 vie ❤️';
    case 'heart3': run.lives += 3; return '+3 vies 💖';
    case 'gold': { const got = addGold(1); return got.length ? `${PIECE_BY_ID[got[0]].name} devient une pièce en or ✨ (points ×2)` : 'Toutes tes pièces sont déjà en or !'; }
    case 'goldRush': { const got = addGold(2); return got.length ? `${got.map(id => PIECE_BY_ID[id].name).join(' et ')} deviennent des pièces en or 🤑` : 'Toutes tes pièces sont déjà en or !'; }
    case 'scratch': { const won = Math.round(rnd(41) * inflation(run)); run.coins += won; return won ? `🎟️ Gagné : ${won} 🪙 !` : '🎟️ Perdu… rien cette fois !'; }
    case 'envelope': run.coins += run.level; return `🧧 +${run.level} 🪙`;
    case 'mutation': {
      const small = run.deck.map((id, i) => [id, i]).filter(([id]) => PIECE_BY_ID[id].size <= 3 && !PIECE_BY_ID[id].power);
      if (!small.length) { const id = pick(PENTAS); run.deck.push(id); return `🧬 ${PIECE_BY_ID[id].name} rejoint tes pièces !`; }
      const [old, i] = pick(small);
      const id = pick(PENTAS);
      run.deck[i] = id;
      return `🧬 ${PIECE_BY_ID[old].name} devient ${PIECE_BY_ID[id].name} !`;
    }
    case 'forge': return `🔨 ${PIECE_BY_ID[oddGift()].name} rejoint tes pièces !`;
    case 'chameleon': run.deck.push(CHAMELEON); return '🦎 Le Caméléon rejoint tes pièces !';
    case 'rainbow': run.deck.push(RAINBOW); return '🌈 L\'Arc-en-ciel rejoint tes pièces !';
    case 'megaBomb': run.deck.push(MEGABOMB); return '☢️ La Double bombe rejoint tes pièces !';
    default:
      run.perks[k] = (run.perks[k] || 0) + 1;
      return `${PERKS[k].icon} ${PERKS[k].name} !`;
  }
}

// ----------------------------------------------------------------------
// Aventure
// ----------------------------------------------------------------------
export function newRun() {
  const run = {
    v: 3,
    level: 1,
    lives: 3,
    coins: START_GOLD,
    deck: START_DECK.slice(),
    perks: {},
    gold: [],
    enemy: makeEnemy(1),
    shop: null,
    openShop: false,
    wins: 0,
    streak: 0,
    earned: 0,
    startedAt: Date.now(),
  };
  run.shop = rollShop(run);
  return run;
}

export function loadRun() {
  try {
    const r = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (!r || !r.enemy || ![1, 2, 3].includes(r.v)) return null;
    if (r.v === 1) { // ancienne sauvegarde : on ajoute l'or et la boutique
      r.coins = START_GOLD; r.earned = 0; r.shop = null; r.openShop = false; delete r.cards;
    }
    if (r.v < 3) { // avant l'équilibrage hybride : nouvel adversaire, nouvelle boutique
      r.v = 3; r.streak = 0;
      r.enemy = makeEnemy(r.level);
      r.shop = rollShop(r);
    }
    return r;
  } catch { return null; }
}
export function saveRun(run) { localStorage.setItem(SAVE_KEY, JSON.stringify(run)); }
export function clearRun() { localStorage.removeItem(SAVE_KEY); }
export function bestLevel() { return +localStorage.getItem(BEST_KEY) || 0; }
export function recordBest(level) { if (level > bestLevel()) localStorage.setItem(BEST_KEY, String(level)); }

// Pièces de chaque adversaire pour ce combat : son jeu de base, plus des pièces quand le tien grossit
// (3 pièces pour 4 achetées, réparties entre les adversaires).
export function enemyDecksFor(run) {
  const e = run.enemy;
  const foes = e.foes || [{ deck: e.deck, extraPool: e.extraPool }];
  const bought = Math.max(0, squares(run.deck) - squares(START_DECK));
  // On compte en carrés (une pièce de 9 vaut presque deux pentos), ramenés à des pièces de 5.
  const extra = Math.ceil(((bought / 5) * 0.75) / Math.sqrt(foes.length));
  return foes.map(f => {
    const deck = f.deck.slice();
    const pool = f.extraPool || PENTAS;
    for (let i = 0; i < extra; i++) deck.push(pool[i % pool.length]);
    return deck;
  });
}
export const enemyDeckFor = run => enemyDecksFor(run)[0];

// Case libre au hasard, loin des départs (pour le coffre et le drapeau).
function freeSpot(n, blocked, starts, test) {
  for (let t = 0; t < 400; t++) {
    const x = rnd(n), y = rnd(n);
    if (blocked.has(y * n + x)) continue;
    if (starts.some(([sx, sy]) => Math.abs(sx - x) + Math.abs(sy - y) < 4)) continue;
    if (test && !test(x, y)) continue;
    return [x, y];
  }
  return null;
}

export function fightSetup(run) {
  const e = run.enemy;
  const perks = run.perks;
  const foeDecks = enemyDecksFor(run);
  const nFoes = foeDecks.length;
  const foeColors = FOE_COLORS.slice(0, nFoes);
  const n = e.size;
  const playerDeck = run.deck.slice();
  const biggest = deck => { let bi = 0; deck.forEach((id, j) => { if (PIECE_BY_ID[id].size > PIECE_BY_ID[deck[bi]].size) bi = j; }); return bi; };
  const notes = [];

  // 💉 Antidote : annule des traits adverses.
  let traits = e.traits.slice();
  const cancelled = [];
  for (let i = 0; i < (perks.antidote || 0); i++) {
    const c = shuffle(traits.filter(t => CANCELLABLE.includes(t)))[0];
    if (!c) break;
    traits = traits.filter(t => t !== c);
    cancelled.push(c);
  }
  if (cancelled.length) notes.push(`💉 Antidote : ${cancelled.map(t => `${TRAITS[t].icon} ${TRAITS[t].name}`).join(', ')} annulé`);

  // Pièces perdues par les adversaires.
  for (const d of foeDecks) {
    for (let i = 0; i < (perks.sabotage || 0) && d.length > 1; i++) d.splice(biggest(d), 1);
    for (let i = 0; i < (perks.embargo || 0); i++) {
      const pi = d.map((id, j) => [id, j]).filter(([id]) => PIECE_BY_ID[id].size === 5);
      if (pi.length && d.length > 1) d.splice(pick(pi)[1], 1);
    }
  }
  const main = foeDecks[0];
  for (let i = 0; i < 2 * (perks.disarm || 0) && main.length > 1; i++) main.splice(rnd(main.length), 1);

  // Traits de l'adversaire qui s'en prennent à tes pièces.
  const lost = [];
  if (traits.includes('saboteur') && playerDeck.length > 1) lost.push(playerDeck.splice(biggest(playerDeck), 1)[0]);
  if (traits.includes('pickpocket') && playerDeck.length > 1) {
    const id = playerDeck.splice(rnd(playerDeck.length), 1)[0];
    lost.push(id);
    main.push(id);
  }
  const stolen = [];
  for (let i = 0; i < (perks.thief || 0) && main.length > 1; i++) {
    const id = main.splice(rnd(main.length), 1)[0];
    stolen.push(id);
    playerDeck.push(id);
  }
  // Pièces offertes pour ce combat.
  const gifts = [];
  const give = id => { gifts.push(id); playerDeck.push(id); };
  if (perks.duplicate && playerDeck.length) give(playerDeck[biggest(playerDeck)]);
  for (let i = 0; i < (perks.tiny || 0); i++) give(1);
  for (let i = 0; i < (perks.reinforce || 0); i++) give(pick([3, 4]));
  for (let i = 0; i < (perks.pentaBox || 0); i++) give(pick(PENTAS));
  for (let i = 0; i < (perks.backpack || 0); i++) give(pick(ODD_PIECES));
  for (let i = 0; i < (perks.ghostGift || 0); i++) give(GHOST);
  for (let i = 0; i < (perks.bombGift || 0); i++) give(BOMB);
  if (perks.raftGift) give(RAFT);

  let tier = e.tier;
  let slept = false;
  if (perks.sleep > 0) { tier = Math.max(0, tier - 1); slept = true; }
  if (perks.hypnosis) tier = Math.max(0, tier - 1);

  // Points de départ.
  const extraStarts = {};
  const taken = new Set(foeColors.map(c => [[0, 0], [n - 1, 0], [n - 1, n - 1], [0, n - 1]][c]).map(([x, y]) => y * n + x));
  if (nFoes === 1) {
    const k = (e.starts || 1) - 1 + (traits.includes('double') ? 1 : 0);
    const spots = foeStartSpots(n).slice(0, k);
    if (spots.length) extraStarts[ENEMY] = spots;
    for (const [x, y] of spots) taken.add(y * n + x);
  }
  const mine = [];
  if (perks.start2) mine.push(taken.has((n - 1) * n) ? [0, Math.floor(n / 2) - (taken.has(Math.floor(n / 2) * n) ? 2 : 0)] : [0, n - 1]);
  if (perks.startCenter) mine.push([Math.floor((n - 1) / 2), Math.floor((n - 1) / 2)]);
  if (mine.length) extraStarts[PLAYER] = mine;
  const allStarts = [[0, 0], ...mine, ...foeColors.map(c => [[0, 0], [n - 1, 0], [n - 1, n - 1], [0, n - 1]][c]), ...(extraStarts[ENEMY] || [])];

  // Obstacles.
  let obstacles = (e.obstacles || []).filter(o => !(perks.broom && o[2] === TREE) && !(perks.miner && o[2] === ROCK));
  if (perks.homeClear) obstacles = obstacles.filter(([x, y]) => Math.max(x, y) > 5);
  const blocked = new Set(obstacles.map(([x, y]) => y * n + x));
  const grow = (type, count) => {
    // Près du départ de l'adversaire principal, sans boucher sa case de départ.
    for (let k = 0, t = 0; k < count && t < 200; t++) {
      const x = n - 1 - (2 + rnd(4)), y = n - 1 - (2 + rnd(4));
      if (x < 0 || y < 0 || blocked.has(y * n + x) || Math.max(n - 1 - x, n - 1 - y) < 2) continue;
      blocked.add(y * n + x); obstacles.push([x, y, type]); k++;
    }
  };
  grow(TREE, 3 * (perks.treeWall || 0));
  grow(ROCK, 3 * (perks.rockfall || 0));
  // Jamais d'obstacle sur (ou tout contre) un point de départ.
  obstacles = obstacles.filter(([x, y]) => !allStarts.some(([sx, sy]) => Math.abs(sx - x) + Math.abs(sy - y) < 3));
  const occ = new Set(obstacles.map(([x, y]) => y * n + x));
  for (const i of e.bridges || []) occ.add(i);

  // Repères : coffre au trésor, drapeau.
  const marks = {};
  if (perks.qChest) marks.chest = freeSpot(n, occ, allStarts);
  if (perks.qTower) marks.flag = freeSpot(n, occ, allStarts, (x, y) => x + y > n - 1 && !(marks.chest && marks.chest[0] === x && marks.chest[1] === y));
  if (perks.qCenter) marks.centerQuest = true;
  if (perks.centerZone) marks.centerZone = true;

  const enemyFirst = traits.includes('first') && !perks.first && !perks.lateRiser;
  const decks = { [PLAYER]: playerDeck };
  foeColors.forEach((c, k) => { decks[c] = foeDecks[k]; });
  return {
    size: n,
    numPlayers: 1 + nFoes,
    foeColors,
    decks,
    extraStarts,
    obstacles,
    bridges: e.bridges || [],
    biome: e.biome || 'plain',
    marks,
    first: enemyFirst ? ENEMY : PLAYER,
    openingDouble: !!perks.lateRiser,
    aiLevel: TIERS[tier],
    traits,
    slept,
    stolen,
    lost,
    gifts,
    notes,
  };
}

// ----------------------------------------------------------------------
// Quêtes (objectifs passifs vérifiés après chacun de tes coups)
// goal, now(c) : progression ; reward : effet appliqué par l'interface.
// ----------------------------------------------------------------------
// Explorateur : les coins sans adversaire (ou le milieu des bords lointains s'il n'y en a plus).
export function questCorners(g) {
  const n = g.size, m = Math.floor(n / 2);
  const corners = [[0, 0], [n - 1, 0], [n - 1, n - 1], [0, n - 1]];
  // Un coin (ou un bord) qui sert de départ à un adversaire ne compte pas.
  const enemyStarts = new Set(g.colorsInPlay.filter(c => c !== PLAYER).flatMap(c => (g.starts ? g.starts[c] : [corners[c]])).map(([x, y]) => y * n + x));
  const ok = ([x, y]) => !enemyStarts.has(y * n + x);
  const free = [1, 3].filter(c => !g.colorsInPlay.includes(c)).map(c => corners[c]).filter(ok);
  return free.length ? free : [[n - 1, m], [m, n - 1], [m, 0], [0, m]].filter(ok).slice(0, 2);
}
const isGold = (c, id) => c.run.gold.includes(id);
export const QUEST_DEFS = {
  qCorners: { goal: c => questCorners(c.g).length, now: c => questCorners(c.g).filter(([x, y]) => c.at(x, y) === c.color).length, reward: { type: 'convert' } },
  qCenter: { goal: () => 1, now: c => (centerCells(c.n).some(([x, y]) => c.at(x, y) === c.color) ? 1 : 0), reward: { type: 'points', n: 15 } },
  qChest: { goal: () => 1, now: c => (c.marks.chest && c.at(...c.marks.chest) === c.color ? 1 : 0), reward: { type: 'gold', n: 25 } },
  qNature: { goal: () => 5, now: c => touching(c, v => v === TREE || v === ROCK).size, reward: { type: 'steal', n: 1 } },
  qMarathon: { goal: () => 8, now: c => c.moves.length, reward: { type: 'again' } },
  qCombo: { goal: () => 3, now: c => { let k = 0; for (let i = c.moves.length - 1; i >= 0 && c.moves[i].cells.length === 5; i--) k++; return k; }, reward: { type: 'again' } },
  qContact: { goal: () => 6, now: c => sideContacts(c), reward: { type: 'steal', n: 1 } },
  qEdges: { goal: () => 4, now: c => [c.mine.some(([, y]) => y === 0), c.mine.some(([x]) => x === c.n - 1), c.mine.some(([, y]) => y === c.n - 1), c.mine.some(([x]) => x === 0)].filter(Boolean).length, reward: { type: 'points', n: 20 } },
  qAlchemist: { goal: () => 2, now: c => c.moves.filter(ev => isGold(c, ev.p)).length, reward: { type: 'gold', n: 20 } },
  qHalf: { goal: () => 3, now: c => c.moves.filter(ev => ev.cells.some(p => inEnemyHalf(c, p))).length, reward: { type: 'points', n: 15 } },
  qArchitect: { goal: () => 1, now: c => (c.moves.some(ev => ev.cells.length >= 6) ? 1 : 0), reward: { type: 'again' } },
  qConstellation: { goal: () => 5, now: c => c.moves.filter(ev => ev.cells.length === 5).length, reward: { type: 'ball' } },
  qTower: { goal: () => 1, now: c => (c.marks.flag && c.at(...c.marks.flag) === c.color ? 1 : 0), reward: { type: 'steal', n: 2, main: true } },
};

// Progrès d'une quête : { done, now, goal, text }.
export function questProgress(k, g, run, q) {
  const c = ctxOf(g, run, PLAYER, q);
  const def = QUEST_DEFS[k];
  const goal = def.goal(c), now = Math.min(goal, def.now(c));
  const done = !!q.done[k];
  return { done, now, goal, text: done ? '' : `${now}/${goal}` };
}

// Quêtes qui viennent d'être réussies (à appeler après chacun de tes coups).
export function questsReached(g, run, q) {
  const c = ctxOf(g, run, PLAYER, q);
  return QUESTS.filter(k => run.perks[k] && !q.done[k] && QUEST_DEFS[k].now(c) >= QUEST_DEFS[k].goal(c));
}

// ----------------------------------------------------------------------
// Score d'un combat : 1 point par carré de ta couleur sur le plateau (×2 pour une pièce en or ou arc-en-ciel),
// + bonus. Les carrés cassés ou volés comptent pour leur nouveau propriétaire.
// q : état des quêtes ({ extra, usedPower, … }).
// ----------------------------------------------------------------------
export function fightScore(g, color, run, q = null) {
  const c = ctxOf(g, run, color, q);
  const parts = [{ label: 'Carrés sur le plateau', pts: c.mine.length }];
  if (color === PLAYER) {
    const n = g.size;
    let goldBonus = 0;
    for (const ev of c.moves) {
      if (run.gold.includes(ev.p) || PIECE_BY_ID[ev.p].power === 'rainbow') goldBonus += ev.cells.filter(([x, y]) => g.board[y * n + x] === color).length;
    }
    if (goldBonus) parts.push({ label: '✨ Pièces en or', pts: goldBonus });
    for (const [k, stack] of Object.entries(run.perks)) {
      const p = PERKS[k];
      if (!stack || !p || !p.pts) continue;
      const pts = p.pts(c) * stack;
      if (pts) parts.push({ label: `${p.icon} ${p.name}`, pts });
    }
    if (q && q.extra) parts.push({ label: '🎯 Quêtes', pts: q.extra });
  }
  return { total: parts.reduce((s, p) => s + p.pts, 0), parts };
}

// Or gagné à la fin d'un combat : [{ label, n }].
export function goldParts(run, score, won, { nFoes = 1, questGold = 0 } = {}) {
  const parts = [];
  // Victoire : l'or suit les points, mais de moins en moins vite (pas d'emballement).
  // 20 pts → 13 🪙, 60 → 23 🪙, 150 → 37 🪙. Défaite : un quart (trois quarts avec le bon perdant).
  let base = Math.sqrt(Math.max(0, score)) * 3 * (won ? 1 : run.perks.consolation ? 0.75 : 0.25);
  if (won) base *= 1 + 0.15 * (run.perks.interest || 0);
  if (won && run.enemy.boss && run.perks.bossGold) base *= 2;
  parts.push({ label: won ? 'Or gagné' : 'Lot de consolation', n: Math.round(base) });
  if (won) {
    if (run.perks.tip) parts.push({ label: '💵 Pourboire', n: 4 * run.perks.tip });
    if (run.perks.bounty) parts.push({ label: '🎯 Prime', n: 4 * run.perks.bounty * nFoes });
    if (run.perks.bank) parts.push({ label: '🏦 Livret A', n: Math.min(12 * run.perks.bank, Math.round(run.coins * 0.1 * run.perks.bank)) });
    if (run.perks.streak) parts.push({ label: '📈 Série', n: Math.min(16, 2 * ((run.streak || 0) + 1)) });
  }
  if (questGold) parts.push({ label: '🗝️ Quêtes', n: questGold });
  return parts.filter(p => p.n > 0);
}
export function goldReward(run, score, won, opts) {
  return goldParts(run, score, won, opts).reduce((t, p) => t + p.n, 0);
}

// Fin de combat : met à jour l'aventure. Renvoie { earned, goldParts, notes, lifeLost, dead, tie }.
export function settleFight(run, { me, them, nFoes, questGold = 0, forfeit = false }) {
  const won = me > them;
  const tie = me === them;
  const gp = goldParts(run, me, won, { nFoes, questGold });
  const earned = gp.reduce((t, p) => t + p.n, 0);
  run.coins += earned;
  run.earned = (run.earned || 0) + earned;
  const notes = [];
  let lifeLost = false, dead = false;
  if (won) {
    run.wins++;
    run.streak = (run.streak || 0) + 1;
    const wasBoss = run.enemy.boss;
    if (wasBoss) {
      run.lives += 1 + (run.perks.vampire ? 1 : 0);
      notes.push(`👑 Boss vaincu : +${1 + (run.perks.vampire ? 1 : 0)} ❤️`);
      if (run.perks.dragon) { const id = pick(ODD_PIECES); run.deck.push(id); notes.push(`🐉 Trésor du dragon : ${PIECE_BY_ID[id].name} !`); }
    }
    if (run.perks.regen && run.wins % 5 === 0) { run.lives++; notes.push('🌱 Régénération : +1 ❤️'); }
    run.level++;
    recordBest(run.level);
    run.enemy = makeEnemy(run.level);
    run.shop = rollShop(run, wasBoss);
    run.openShop = true;
  } else if (!tie) {
    run.streak = 0;
    if (run.perks.shield) { run.perks.shield--; notes.push('🔰 Le bouclier encaisse la défaite : pas de vie perdue !'); }
    else if (run.perks.closeCall && !forfeit && them - me <= 5) notes.push('😅 De justesse : pas de vie perdue !');
    else {
      run.lives--;
      lifeLost = true;
      if (run.lives <= 0 && run.perks.phoenix) {
        run.perks.phoenix--;
        run.lives = 2;
        notes.push('🐦‍🔥 Le Phénix te fait renaître avec 2 vies !');
      }
      dead = run.lives <= 0;
    }
  }
  return { won, tie, earned, goldParts: gp, notes, lifeLost, dead };
}

// ----------------------------------------------------------------------
// Casse-brique : trajet d'une balle qui rebondit sur les bords et casse les carrés adverses / obstacles.
// Renvoie { path: [[x,y]...], hits: [{ step, x, y }] } sans modifier le plateau.
// ----------------------------------------------------------------------
export function breakerPath(board, n, enemyColors, maxHits = 4) {
  const b = board.slice();
  const solid = (x, y) => { const v = b[y * n + x]; return v === ROCK || v === TREE || enemyColors.includes(v); };
  let x = 0, y = rnd(n);
  let dx = 1, dy = Math.random() < 0.5 ? 1 : -1;
  const path = [[x, y]];
  const hits = [];
  for (let step = 1; step <= n * 8 && hits.length < maxHits; step++) {
    if (x + dx < 0 || x + dx >= n) dx = -dx;
    if (y + dy < 0 || y + dy >= n) dy = -dy;
    const nx = x + dx, ny = y + dy;
    if (solid(nx, ny)) {
      b[ny * n + nx] = -1;
      hits.push({ step, x: nx, y: ny });
      // Rebond : on inverse la direction qui a touché.
      if (solid(x + dx, y) || !solid(x, y + dy)) dy = -dy; else dx = -dx;
      path.push([x, y]);
      continue;
    }
    x = nx; y = ny;
    path.push([x, y]);
  }
  return { path, hits };
}

// Cases touchées par une explosion (carré 3×3 autour de chaque case de la bombe).
export function blastCells(g, cells, foeColors) {
  const n = g.size;
  const out = new Map();
  for (const [x, y] of cells) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
      const v = g.board[ny * n + nx];
      if (v === ROCK || v === TREE || foeColors.includes(v)) out.set(ny * n + nx, [nx, ny, v]);
    }
  }
  return [...out.values()];
}

export const TIER_LABEL = { easy: 'Facile', medium: 'Moyen', hard: 'Difficile' };

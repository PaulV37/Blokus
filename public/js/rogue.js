// Mode aventure (rogue-like) : logique pure — adversaires, boutique, quêtes, score, sauvegarde.
import { PIECES, PIECE_BY_ID } from './shared/pieces.js';
import { AI_NAMES } from './shared/ai.js';

const SAVE_KEY = 'blokus.rogue';
const BEST_KEY = 'blokus.rogue.best';
const rnd = n => Math.floor(Math.random() * n);
const pick = arr => arr[rnd(arr.length)];
const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = rnd(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

export const PLAYER = 0;   // bleu, en haut à gauche
export const ENEMY = 2;    // rouge, en bas à droite
const TIERS = ['easy', 'medium', 'hard'];

// Le joueur part désavantagé : moins de pièces que le tout premier adversaire.
export const START_DECK = [1, 2, 3, 4, 5, 8, 11];
export const START_GOLD = 15;
const SMALL = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const PENTAS = PIECES.filter(p => p.size === 5).map(p => p.id);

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
  double: { icon: '🌀', name: 'Ubiquité', desc: 'Peut aussi partir du coin en haut à droite.' },
  pickpocket: { icon: '🦹', name: 'Pickpocket', desc: 'Te vole une pièce au hasard pour ce combat.' },
  saboteur: { icon: '💣', name: 'Saboteur', desc: 'Tu perds ta plus grosse pièce pour ce combat.' },
};

function enemyTraits(level) {
  const pool = ['first'];
  if (level >= 6) pool.push('rocks');
  if (level >= 8) pool.push('builder');
  if (level >= 15) pool.push('genius');
  if (level >= 12) pool.push('pickpocket');
  if (level >= 22) pool.push('saboteur');
  if (level >= 30) pool.push('double');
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

// Nombre d'adversaires : 1 au début, 2 à partir du n°10, 3 à partir du n°30.
export const foeCount = level => (level >= 30 ? 3 : level >= 10 ? 2 : 1);
// Couleurs des adversaires : le principal en bas à droite, puis en haut à droite, puis en bas à gauche.
export const FOE_COLORS = [2, 1, 3];

// ---------- Décor : obstacles du plateau ----------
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
    scatter(-2, Math.round(area * 0.008));
  } else if (biome === 'mountain') {
    scatter(-2, Math.round(area * 0.05));
    scatter(TREE, Math.round(area * 0.01));
  } else {
    scatter(TREE, Math.round(area * 0.015));
    scatter(-2, Math.round(area * 0.008));
  }
  if (rocky) scatter(-2, Math.max(2, Math.round(area * (level > 100 ? 0.05 : 0.03))));
  return { obstacles: [...cells.values()], bridges };
}

function pickBiome(level, size) {
  if (level <= 2) return 'plain';
  const pool = ['plain', 'forest'];
  if (size >= 12) pool.push('river', 'river');
  if (level >= 15) pool.push('mountain');
  return pick(pool);
}

function makeFoe(age, deckCount, used) {
  const tier = age <= 25 ? 'easy' : age <= 50 ? 'medium' : 'hard';
  const names = AI_NAMES[tier].filter(nm => !used.includes(nm));
  const name = pick(names.length ? names : AI_NAMES[tier]);
  used.push(name);
  const female = AI_NAMES[tier].indexOf(name) % 2 === 1;
  const deck = SMALL.slice(0, Math.min(deckCount, SMALL.length));
  const pentas = shuffle(PENTAS.slice());
  while (deck.length < deckCount) deck.push(pentas.length ? pentas.shift() : pick(PENTAS));
  // Réserve de pièces en plus : l'adversaire en reçoit quand ton jeu grossit (voir enemyDeckFor).
  const extraPool = shuffle([...PENTAS, ...PENTAS, ...SMALL.slice(4), ...PENTAS]);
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
    foes.push(makeFoe(age, count, used));
  }
  // Ubiquité impossible quand le coin en haut à droite est déjà pris par un autre adversaire.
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

// ----------------------------------------------------------------------
// Bonus (achetés à la boutique avec l'or)
// kind : 'perk' (permanent, cumulable), 'instant' (effet immédiat), 'once' (prochain combat),
//        'unique' (une seule fois), 'power' (charges utilisables en combat), 'quest' (objectif passif).
// ----------------------------------------------------------------------
export const PERKS = {
  // Communes
  hint: { icon: '💡', name: 'Conseil de Mamie', desc: '+1 indice par combat : te montre un très bon coup.', rarity: 'common', kind: 'power' },
  penta: { icon: '⭐', name: 'Maître des pentos', desc: '+1 point pour chaque pièce de 5 posée.', rarity: 'common' },
  perfect: { icon: '🏆', name: 'Perfectionniste', desc: '+12 points si tu poses toutes tes pièces.', rarity: 'common' },
  sleep: { icon: '😴', name: 'Somnifère', desc: 'Le prochain adversaire joue un cran moins fort.', rarity: 'common', kind: 'once' },
  interest: { icon: '💸', name: 'Tirelire', desc: '+15 % d\'or gagné à chaque victoire.', rarity: 'common' },
  qCenter: { icon: '🎯', name: 'Quête : plein centre', desc: 'Passif : couvre une case du centre du plateau → +15 points.', rarity: 'common', kind: 'quest' },
  // Rares
  life: { icon: '❤️', name: 'Cœur en plus', desc: '+1 vie.', rarity: 'rare', kind: 'instant' },
  undo: { icon: '↩️', name: 'Retour en arrière', desc: '+1 annulation par combat : reviens avant ton dernier coup.', rarity: 'rare', kind: 'power' },
  double: { icon: '⏩', name: 'Double tour', desc: '+1 double tour par combat : rejoue juste après ton coup.', rarity: 'rare', kind: 'power' },
  breaker: { icon: '🏓', name: 'Casse-brique', desc: '+1 balle par combat : elle rebondit sur le plateau et casse 4 carrés adverses (ou rochers).', rarity: 'rare', kind: 'power' },
  mono: { icon: '🐭', name: 'Final en beauté', desc: '+10 points si ta dernière pièce posée est le carré seul.', rarity: 'rare' },
  sabotage: { icon: '🧨', name: 'Sabotage', desc: "L'adversaire perd sa plus grosse pièce à chaque combat.", rarity: 'rare' },
  thief: { icon: '🦊', name: 'Petit voleur', desc: "À chaque combat, tu voles une pièce au hasard à l'adversaire.", rarity: 'rare' },
  gold: { icon: '✨', name: 'Pièce en or', desc: 'Une de tes pièces au hasard rapporte le double de points.', rarity: 'rare', kind: 'instant' },
  qCombo: { icon: '🔥', name: 'Quête : combo', desc: 'Passif : pose 3 pièces de 5 d\'affilée → tu rejoues tout de suite.', rarity: 'rare', kind: 'quest' },
  qContact: { icon: '🤜', name: 'Quête : bagarreur', desc: 'Passif : touche 6 fois l\'adversaire par un côté → il perd sa plus grosse pièce restante.', rarity: 'rare', kind: 'quest' },
  sale: { icon: '🏷️', name: 'Carte de fidélité', desc: 'Tout coûte 20 % moins cher à la boutique.', rarity: 'rare', kind: 'unique' },
  // Légendaires
  qCorners: { icon: '🧭', name: 'Quête : explorateur', desc: 'Passif : occupe les coins libres du plateau → la 1re pièce de ton adversaire principal devient la tienne !', rarity: 'legendary', kind: 'quest' },
  first: { icon: '🏁', name: 'Toujours premier', desc: 'Tu joues toujours en premier.', rarity: 'legendary', kind: 'unique' },
  broom: { icon: '🪓', name: 'Bûcheron', desc: 'Plus aucun arbre ni rocher sur tes plateaux (les rivières restent).', rarity: 'legendary', kind: 'unique' },
  start2: { icon: '🚩', name: 'Deuxième départ', desc: 'Tu peux aussi partir du coin en bas à gauche.', rarity: 'legendary', kind: 'unique' },
  heart3: { icon: '💖', name: 'Cœur de lion', desc: '+3 vies.', rarity: 'legendary', kind: 'instant' },
};

export const RARITY = {
  common: { label: 'Commune', price: 12 },
  rare: { label: 'Rare', price: 26 },
  legendary: { label: 'Légendaire', price: 50 },
};

// Cumul maximum de chaque bonus (les quêtes et bonus uniques : 1 seule fois).
export const MAX_STACK = { penta: 2, perfect: 2, mono: 2, interest: 3, sabotage: 2, thief: 2, hint: 3, undo: 3, double: 2, breaker: 3, sleep: 1 };
export function maxStack(k) {
  if (PERKS[k].kind === 'unique' || PERKS[k].kind === 'quest') return 1;
  return MAX_STACK[k] || 99;
}
const isOwnedUnique = (run, k) => (run.perks[k] || 0) >= maxStack(k);

export function priceOf(run, offer) {
  const base = offer.type === 'piece' ? 6 + PIECE_BY_ID[offer.id].size * 3 : RARITY[offer.rarity].price;
  const inflation = 1 + (run.level - 1) * 0.05;
  const sale = run.perks.sale ? 0.8 : 1;
  return Math.max(1, Math.round(base * inflation * sale));
}

function rollRarity(boss) {
  const r = Math.random() * 100;
  if (boss) return r < 30 ? 'legendary' : r < 75 ? 'rare' : 'common';
  return r < 9 ? 'legendary' : r < 40 ? 'rare' : 'common';
}

// Boutique : 2 pièces + 3 bonus (rareté au hasard ; les boss font apparaître de meilleurs bonus).
export function rollShop(run, boss = false) {
  const offers = [];
  const pieceIds = shuffle([...SMALL.slice(2), ...PENTAS, ...PENTAS]);
  const seen = new Set();
  for (const id of pieceIds) {
    if (offers.length >= 2) break;
    if (seen.has(id)) continue;
    seen.add(id);
    offers.push({ type: 'piece', id, rarity: PIECE_BY_ID[id].size === 5 ? 'rare' : 'common' });
  }
  const used = new Set();
  for (let i = 0; i < 3; i++) {
    const rarity = rollRarity(boss);
    let options = Object.keys(PERKS).filter(k => PERKS[k].rarity === rarity && !used.has(k) && !isOwnedUnique(run, k));
    if (!options.length) options = Object.keys(PERKS).filter(k => !used.has(k) && !isOwnedUnique(run, k));
    if (!options.length) break;
    const key = pick(options);
    used.add(key);
    offers.push({ type: 'perk', key, rarity: PERKS[key].rarity });
  }
  return { offers, rerolls: 0, boss };
}

export const rerollPrice = shop => 6 + shop.rerolls * 4;

// Applique un achat. Renvoie un petit texte décrivant l'effet.
export function applyOffer(run, offer) {
  if (offer.type === 'piece') {
    run.deck.push(offer.id);
    return `${PIECE_BY_ID[offer.id].name} rejoint tes pièces !`;
  }
  const k = offer.key;
  if (k === 'life') { run.lives++; return '+1 vie ❤️'; }
  if (k === 'heart3') { run.lives += 3; return '+3 vies 💖'; }
  if (k === 'gold') {
    const choices = [...new Set(run.deck)].filter(id => !run.gold.includes(id));
    const id = choices.length ? pick(choices) : pick(run.deck);
    if (!run.gold.includes(id)) run.gold.push(id);
    return `${PIECE_BY_ID[id].name} devient une pièce en or ✨ (points ×2)`;
  }
  run.perks[k] = (run.perks[k] || 0) + 1;
  return `${PERKS[k].icon} ${PERKS[k].name} !`;
}

// ----------------------------------------------------------------------
// Aventure
// ----------------------------------------------------------------------
export function newRun() {
  const run = {
    v: 2,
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
    earned: 0,
    startedAt: Date.now(),
  };
  run.shop = rollShop(run);
  return run;
}

export function loadRun() {
  try {
    const r = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (!r || !r.enemy || (r.v !== 1 && r.v !== 2)) return null;
    if (r.v === 1) { // ancienne sauvegarde : on ajoute l'or et la boutique
      r.v = 2; r.coins = START_GOLD; r.earned = 0; r.shop = rollShop(r); r.openShop = false; delete r.cards;
    }
    if (!r.enemy.foes) r.enemy = makeEnemy(r.level); // sauvegarde d'avant les adversaires multiples
    return r;
  } catch { return null; }
}
export function saveRun(run) { localStorage.setItem(SAVE_KEY, JSON.stringify(run)); }
export function clearRun() { localStorage.removeItem(SAVE_KEY); }
export function bestLevel() { return +localStorage.getItem(BEST_KEY) || 0; }
export function recordBest(level) { if (level > bestLevel()) localStorage.setItem(BEST_KEY, String(level)); }

// Prépare un combat : pièces de chacun (sabotage, vol), départs, ordre de jeu, niveau de l'IA.
// Pièces de chaque adversaire pour ce combat : son jeu de base, plus des pièces quand le tien grossit
// (3 pièces pour 4 achetées, réparties entre les adversaires).
export function enemyDecksFor(run) {
  const e = run.enemy;
  const foes = e.foes || [{ deck: e.deck, extraPool: e.extraPool }];
  const bought = Math.max(0, run.deck.length - START_DECK.length);
  const extra = Math.ceil((bought * 0.75) / Math.sqrt(foes.length));
  return foes.map(f => {
    const deck = f.deck.slice();
    const pool = f.extraPool || PENTAS;
    for (let i = 0; i < extra; i++) deck.push(pool[i % pool.length]);
    return deck;
  });
}
export const enemyDeckFor = run => enemyDecksFor(run)[0];

export function fightSetup(run) {
  const e = run.enemy;
  const foeDecks = enemyDecksFor(run);
  const nFoes = foeDecks.length;
  const foeColors = FOE_COLORS.slice(0, nFoes);
  const playerDeck = run.deck.slice();
  const biggest = deck => { let bi = 0; deck.forEach((id, j) => { if (PIECE_BY_ID[id].size > PIECE_BY_ID[deck[bi]].size) bi = j; }); return bi; };
  for (const d of foeDecks) {
    for (let i = 0; i < (run.perks.sabotage || 0) && d.length > 1; i++) d.splice(biggest(d), 1);
  }
  const main = foeDecks[0];
  // Traits de l'adversaire qui s'en prennent à tes pièces.
  const lost = [];
  if (e.traits.includes('saboteur') && playerDeck.length > 1) lost.push(playerDeck.splice(biggest(playerDeck), 1)[0]);
  if (e.traits.includes('pickpocket') && playerDeck.length > 1) {
    const id = playerDeck.splice(rnd(playerDeck.length), 1)[0];
    lost.push(id);
    main.push(id);
  }
  const stolen = [];
  for (let i = 0; i < (run.perks.thief || 0) && main.length > 1; i++) {
    const id = main.splice(rnd(main.length), 1)[0];
    stolen.push(id);
    playerDeck.push(id);
  }
  let tier = e.tier;
  let slept = false;
  if (run.perks.sleep > 0) { tier = Math.max(0, tier - 1); slept = true; }
  const n = e.size;
  const extraStarts = {};
  // Deuxième départ : en bas à gauche, ou au milieu du bord gauche si un adversaire y est déjà.
  if (run.perks.start2) extraStarts[PLAYER] = [nFoes >= 3 ? [0, Math.floor(n / 2)] : [0, n - 1]];
  if (e.traits.includes('double') && nFoes === 1) extraStarts[ENEMY] = [[n - 1, 0]];
  const enemyFirst = e.traits.includes('first') && !run.perks.first;
  const decks = { [PLAYER]: playerDeck };
  foeColors.forEach((c, k) => { decks[c] = foeDecks[k]; });
  return {
    size: n,
    numPlayers: 1 + nFoes,
    foeColors,
    decks,
    extraStarts,
    obstacles: (e.obstacles || (e.rocks || []).map(([x, y]) => [x, y, -2])).filter(o => !run.perks.broom || o[2] === WATER),
    bridges: e.bridges || [],
    biome: e.biome || 'plain',
    first: enemyFirst ? ENEMY : PLAYER,
    aiLevel: TIERS[tier],
    slept,
    stolen,
    lost,
  };
}

// ----------------------------------------------------------------------
// Quêtes (objectifs passifs vérifiés après chacun de tes coups)
// ----------------------------------------------------------------------
export const QUESTS = ['qCorners', 'qCenter', 'qCombo', 'qContact'];
export const CONTACT_GOAL = 6;
export const COMBO_GOAL = 3;

export function centerCells(n) {
  const a = Math.floor((n - 1) / 2), b = Math.ceil((n - 1) / 2);
  const out = [];
  for (const y of new Set([a, b])) for (const x of new Set([a, b])) out.push([x, y]);
  return out;
}
// Explorateur : les coins sans adversaire (ou le milieu des bords lointains s'il n'y en a plus).
export function questCorners(g) {
  const n = g.size;
  const corners = [[0, 0], [n - 1, 0], [n - 1, n - 1], [0, n - 1]];
  const free = [1, 3].filter(c => !g.colorsInPlay.includes(c)).map(c => corners[c]);
  return free.length ? free : [[n - 1, Math.floor(n / 2)], [Math.floor(n / 2), n - 1]];
}

// Progrès d'une quête, pour l'affichage : { done, text }.
export function questProgress(k, g, q) {
  const n = g.size;
  const at = ([x, y]) => g.board[y * n + x];
  if (k === 'qCorners') {
    const qc = questCorners(g);
    const got = qc.filter(c => at(c) === PLAYER).length;
    return { done: q.done.qCorners, text: `${got}/${qc.length}` };
  }
  if (k === 'qCenter') return { done: q.done.qCenter, text: q.done.qCenter ? '' : '0/1' };
  if (k === 'qCombo') return { done: q.done.qCombo, text: `${Math.min(q.combo, COMBO_GOAL)}/${COMBO_GOAL}` };
  if (k === 'qContact') return { done: q.done.qContact, text: `${Math.min(q.contacts, CONTACT_GOAL)}/${CONTACT_GOAL}` };
  return { done: false, text: '' };
}

// Score d'un combat : 1 point par carré de ta couleur sur le plateau (×2 pour une pièce en or),
// + bonus des cartes. Les carrés cassés ou volés comptent pour leur nouveau propriétaire.
export function fightScore(g, color, run, extra = 0) {
  const mine = color === PLAYER;
  const n = g.size;
  const parts = [];
  let squares = 0;
  for (const v of g.board) if (v === color) squares++;
  parts.push({ label: 'Carrés sur le plateau', pts: squares });
  if (mine) {
    let goldBonus = 0, pentas = 0;
    for (const ev of g.history) {
      if (ev.pass || ev.c !== color) continue;
      if (ev.cells.length === 5) pentas++;
      if (run.gold.includes(ev.p)) goldBonus += ev.cells.filter(([x, y]) => g.board[y * n + x] === color).length;
    }
    if (goldBonus) parts.push({ label: '✨ Pièces en or', pts: goldBonus });
    if (run.perks.penta && pentas) parts.push({ label: '⭐ Maître des pentos', pts: pentas * run.perks.penta });
    if (run.perks.perfect && g.remaining[color].length === 0) parts.push({ label: '🏆 Perfectionniste', pts: 12 * run.perks.perfect });
    if (run.perks.mono && g.lastPiece[color] === 1) parts.push({ label: '🐭 Final en beauté', pts: 10 * run.perks.mono });
    if (extra) parts.push({ label: '🎯 Quête plein centre', pts: extra });
  }
  return { total: parts.reduce((s, p) => s + p.pts, 0), parts };
}

// Or gagné à la fin d'un combat.
export function goldReward(run, score, won) {
  // Victoire : l'or suit les points, mais de moins en moins vite (pas d'emballement).
  // 20 pts → 13 🪙, 60 → 23 🪙, 150 → 37 🪙. Défaite : un quart.
  const base = Math.sqrt(Math.max(0, score)) * 3 * (won ? 1 : 0.25);
  return Math.round(base * (1 + 0.15 * (won ? run.perks.interest || 0 : 0)));
}

// ----------------------------------------------------------------------
// Casse-brique : trajet d'une balle qui rebondit sur les bords et casse les carrés adverses / rochers.
// Renvoie { path: [[x,y]...], hits: [{ step, x, y }] } sans modifier le plateau.
// ----------------------------------------------------------------------
export function breakerPath(board, n, enemyColors, maxHits = 4) {
  const b = board.slice();
  const solid = (x, y) => { const v = b[y * n + x]; return v === -2 || v === -3 || enemyColors.includes(v); };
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

export const TIER_LABEL = { easy: 'Facile', medium: 'Moyen', hard: 'Difficile' };

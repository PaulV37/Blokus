// Définition des 21 pièces du Blokus et des couleurs.
// Module partagé entre le navigateur et le serveur Node.

export const BOARD_SIZE = 20;

// Ordre de jeu officiel : bleu, jaune, rouge, vert (sens horaire).
export const COLORS = [
  { id: 0, key: 'blue',   name: 'Bleu',  hex: '#2f7dff', light: '#8cbcff', dark: '#123f9e' },
  { id: 1, key: 'yellow', name: 'Jaune', hex: '#ffc21a', light: '#ffe48a', dark: '#b37a00' },
  { id: 2, key: 'red',    name: 'Rouge', hex: '#ff3d5a', light: '#ff9aa9', dark: '#a3112a' },
  { id: 3, key: 'green',  name: 'Vert',  hex: '#1fc46b', light: '#86eab3', dark: '#0b7a3f' },
];

// Coin de départ de chaque couleur [x, y].
export const CORNERS = [
  [0, 0],                          // bleu : haut gauche
  [BOARD_SIZE - 1, 0],             // jaune : haut droite
  [BOARD_SIZE - 1, BOARD_SIZE - 1],// rouge : bas droite
  [0, BOARD_SIZE - 1],             // vert : bas gauche
];

// Numérotation identique à la fiche de règles (1 = carré seul).
const RAW = [
  [1,  'Monomino',     [[0,0]]],
  [2,  'Domino',       [[0,0],[1,0]]],
  [3,  'Trio I',       [[0,0],[1,0],[2,0]]],
  [4,  'Trio V',       [[0,0],[0,1],[1,1]]],
  [5,  'Tétra I',      [[0,0],[1,0],[2,0],[3,0]]],
  [6,  'Tétra T',      [[0,0],[1,0],[2,0],[1,1]]],
  [7,  'Tétra L',      [[0,0],[0,1],[0,2],[1,2]]],
  [8,  'Tétra O',      [[0,0],[1,0],[0,1],[1,1]]],
  [9,  'Tétra Z',      [[0,0],[1,0],[1,1],[2,1]]],
  [10, 'Penta I',      [[0,0],[1,0],[2,0],[3,0],[4,0]]],
  [11, 'Penta L',      [[0,0],[0,1],[0,2],[0,3],[1,3]]],
  [12, 'Penta Y',      [[0,0],[1,0],[2,0],[3,0],[1,1]]],
  [13, 'Penta N',      [[0,0],[1,0],[2,0],[2,1],[3,1]]],
  [14, 'Penta T',      [[0,0],[1,0],[2,0],[1,1],[1,2]]],
  [15, 'Penta V',      [[0,0],[0,1],[0,2],[1,2],[2,2]]],
  [16, 'Penta U',      [[0,0],[2,0],[0,1],[1,1],[2,1]]],
  [17, 'Penta P',      [[0,0],[1,0],[0,1],[1,1],[0,2]]],
  [18, 'Penta W',      [[0,0],[0,1],[1,1],[1,2],[2,2]]],
  [19, 'Penta Z',      [[0,0],[1,0],[1,1],[1,2],[2,2]]],
  [20, 'Penta F',      [[1,0],[2,0],[0,1],[1,1],[1,2]]],
  [21, 'Penta X',      [[1,0],[0,1],[1,1],[2,1],[1,2]]],
];

export function normalize(cells) {
  let minX = Infinity, minY = Infinity;
  for (const [x, y] of cells) { if (x < minX) minX = x; if (y < minY) minY = y; }
  return cells
    .map(([x, y]) => [x - minX, y - minY])
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

export function shapeKey(cells) {
  return normalize(cells).map(c => c[0] + ',' + c[1]).join(';');
}

// Applique un miroir horizontal puis `rot` quarts de tour horaires.
export function transform(cells, rot = 0, flip = false) {
  let out = cells.map(([x, y]) => [flip ? -x : x, y]);
  for (let i = 0; i < ((rot % 4) + 4) % 4; i++) out = out.map(([x, y]) => [-y, x]);
  return normalize(out);
}

function allOrientations(cells) {
  const seen = new Set();
  const out = [];
  for (const flip of [false, true]) {
    for (let r = 0; r < 4; r++) {
      const t = transform(cells, r, flip);
      const k = shapeKey(t);
      if (!seen.has(k)) { seen.add(k); out.push(t); }
    }
  }
  return out;
}

// Pièces originales du mode aventure (jamais utilisées en partie classique).
// power : 'ghost' (posable n'importe où, sans toucher un coin), 'raft' (peut aller sur l'eau),
//         'free' (peut toucher tes pièces par un côté), 'bomb' (explose en arrivant),
//         'magnet' (aspire les carrés adverses collés), 'ice' (tu rejoues), 'rainbow' (points ×2).
// Certaines sont « en pointillés » : leurs carrés ne se touchent que par un coin.
const EXTRA = [
  [22, 'Château',        [[0,0],[1,0],[2,0],[0,1],[2,1],[0,2],[1,2],[2,2]]],
  [23, 'Croix géante',   [[2,0],[2,1],[0,2],[1,2],[2,2],[3,2],[4,2],[2,3],[2,4]]],
  [24, 'Escalier',       [[0,0],[1,0],[1,1],[2,1],[2,2],[3,2]]],
  [25, 'Diagonale',      [[0,0],[1,1],[2,2]]],
  [26, 'Damier',         [[0,0],[2,0],[1,1],[0,2],[2,2]]],
  [27, 'Grand H',        [[0,0],[0,1],[0,2],[1,1],[2,0],[2,1],[2,2]]],
  [28, 'Arche',          [[0,0],[1,0],[2,0],[3,0],[0,1],[3,1]]],
  [29, 'Éclair',         [[2,0],[1,1],[1,2],[0,3]]],
  [30, 'Fer à cheval',   [[0,0],[0,1],[0,2],[1,2],[2,2],[2,1],[2,0]]],
  [31, 'Serpent',        [[0,0],[1,0],[2,0],[2,1],[2,2],[3,2],[4,2]]],
  [32, 'Grand T',        [[0,0],[1,0],[2,0],[1,1],[1,2],[1,3]]],
  [33, 'Brique',         [[0,0],[1,0],[0,1],[1,1],[0,2],[1,2]]],
  [34, 'Mégabloc',       [[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[0,2],[1,2],[2,2]]],
  [35, 'Zigzag',         [[0,0],[1,1],[2,0],[3,1],[4,0]]],
  [36, 'Domino tordu',   [[0,0],[1,1]]],
  [37, 'Crochet',        [[0,0],[1,0],[2,0],[2,1],[2,2],[1,2]]],
  [38, 'Grande ligne',   [[0,0],[1,0],[2,0],[3,0],[4,0],[5,0]]],
  [39, 'Cœur',           [[0,0],[2,0],[0,1],[1,1],[2,1],[1,2]]],
  [40, 'Sapin',          [[2,0],[1,1],[2,1],[3,1],[0,2],[1,2],[2,2],[3,2],[4,2],[2,3]]],
  [41, 'Fantôme',        [[0,0]], 'ghost'],
  [42, 'Fantôme L',      [[0,0],[0,1],[1,1]], 'ghost'],
  [43, 'Radeau',         [[0,0],[1,0],[2,0]], 'raft'],
  [44, 'Bombe',          [[0,0]], 'bomb'],
  [45, 'Caméléon',       [[0,0],[1,0],[2,0],[1,1]], 'free'],
  [46, 'Aimant',         [[0,0],[1,0]], 'magnet'],
  [47, 'Glaçon',         [[0,0],[1,0],[0,1]], 'ice'],
  [48, 'Arc-en-ciel',    [[0,0],[0,1],[1,0],[2,0],[3,0],[4,0],[4,1]], 'rainbow'],
  [49, 'Méga-bombe',     [[0,0],[1,0]], 'bomb'],
];

// Effet de chaque pouvoir, pour l'affichage.
export const POWERS = {
  ghost: { icon: '👻', desc: "se pose n'importe où, sans toucher un coin" },
  raft: { icon: '🛶', desc: "peut se poser sur l'eau" },
  free: { icon: '🦎', desc: 'peut toucher tes pièces par un côté' },
  bomb: { icon: '💣', desc: 'explose : casse les carrés adverses, arbres et rochers autour' },
  magnet: { icon: '🧲', desc: 'aspire les carrés adverses qui la touchent' },
  ice: { icon: '🧊', desc: 'gèle les adversaires : tu rejoues tout de suite' },
  rainbow: { icon: '🌈', desc: 'rapporte le double de points' },
};

const build = ([id, name, cells, power]) => {
  const orientations = allOrientations(cells);
  return {
    id,
    name,
    size: cells.length,
    cells: normalize(cells),
    orientations,
    keys: new Set(orientations.map(shapeKey)),
    ...(power ? { power } : {}),
  };
};
export const PIECES = RAW.map(build);
export const EXTRA_PIECES = EXTRA.map(build);
export const ALL_PIECES = [...PIECES, ...EXTRA_PIECES];

export const PIECE_BY_ID = Object.fromEntries(ALL_PIECES.map(p => [p.id, p]));
export const TOTAL_SQUARES = PIECES.reduce((s, p) => s + p.size, 0); // 89

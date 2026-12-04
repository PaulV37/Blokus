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

export const PIECES = RAW.map(([id, name, cells]) => {
  const orientations = allOrientations(cells);
  return {
    id,
    name,
    size: cells.length,
    cells: normalize(cells),
    orientations,
    keys: new Set(orientations.map(shapeKey)),
  };
});

export const PIECE_BY_ID = Object.fromEntries(PIECES.map(p => [p.id, p]));
export const TOTAL_SQUARES = PIECES.reduce((s, p) => s + p.size, 0); // 89

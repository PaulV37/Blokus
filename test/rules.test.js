// Tests des règles : node test/rules.test.js
import assert from 'node:assert/strict';
import { PIECES, TOTAL_SQUARES, BOARD_SIZE as N } from '../public/js/shared/pieces.js';
import {
  createGame, validateMove, applyMove, generateMoves, canPlace, computeScores,
} from '../public/js/shared/game.js';
import { chooseMove } from '../public/js/shared/ai.js';

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓', name); }
  catch (e) { console.error('  ✗', name); throw e; }
}

test('21 pièces, 89 carrés, bon nombre d\'orientations', () => {
  assert.equal(PIECES.length, 21);
  assert.equal(TOTAL_SQUARES, 89);
  const counts = PIECES.map(p => p.size);
  assert.deepEqual([1, 2, 3, 4, 5].map(s => counts.filter(c => c === s).length), [1, 1, 2, 5, 12]);
  // Nombre total d'orientations distinctes connu : 91.
  assert.equal(PIECES.reduce((s, p) => s + p.orientations.length, 0), 91);
});

test('la première pièce doit couvrir le coin', () => {
  const g = createGame(4);
  assert.equal(validateMove(g, { pieceId: 1, cells: [[1, 1]] }) !== null, true);
  assert.equal(validateMove(g, { pieceId: 1, cells: [[0, 0]] }), null);
});

test('contact par un côté interdit, par un coin obligatoire', () => {
  const g = createGame(4);
  applyMove(g, { pieceId: 1, cells: [[0, 0]] }); // bleu
  applyMove(g, { pieceId: 1, cells: [[N - 1, 0]] }); // jaune
  applyMove(g, { pieceId: 1, cells: [[N - 1, N - 1]] }); // rouge
  applyMove(g, { pieceId: 1, cells: [[0, N - 1]] }); // vert
  assert.equal(g.turn, 0);
  assert.equal(canPlace(g, 0, [[1, 0], [2, 0]]), false, 'côté');
  assert.equal(canPlace(g, 0, [[3, 3], [4, 3]]), false, 'aucun contact');
  assert.equal(canPlace(g, 0, [[1, 1], [2, 1]]), true, 'coin');
});

test('une forme qui ne correspond pas à la pièce est refusée', () => {
  const g = createGame(4);
  assert.notEqual(validateMove(g, { pieceId: 2, cells: [[0, 0], [1, 1]] }), null);
  assert.notEqual(validateMove(g, { pieceId: 5, cells: [[0, 0], [1, 0], [2, 0]] }), null);
});

test('score : bonus 15 / 20 et malus par carré', () => {
  const g = createGame(4);
  g.remaining[0] = [];
  g.lastPiece[0] = 1;
  g.remaining[1] = [];
  g.lastPiece[1] = 10;
  g.remaining[2] = [21, 1];
  const s = computeScores(g);
  assert.equal(s.colors[0], 20);
  assert.equal(s.colors[1], 15);
  assert.equal(s.colors[2], -6);
  assert.equal(s.colors[3], -89);
});

test('2 joueurs en double : deux couleurs chacun, scores additionnés', () => {
  const g = createGame(2, { double: true });
  assert.deepEqual(g.colorsInPlay, [0, 1, 2, 3]);
  assert.deepEqual(g.colorOwner, [0, 1, 0, 1]);
  g.remaining[0] = []; g.lastPiece[0] = 1;   // bleu : tout posé, carré seul en dernier
  g.remaining[2] = []; g.lastPiece[2] = 10;  // rouge : tout posé
  g.remaining[1] = [21];                     // jaune : il reste 5 carrés ; vert : rien posé
  const s = computeScores(g);
  assert.deepEqual(s.seats, [20 + 15, -5 - 89]);
});

test('duel : deux jeux de pièces, on retire un seul exemplaire à la fois', () => {
  const g = createGame(2);
  assert.equal(g.copies, 2);
  assert.equal(g.remaining[0].length, 42);
  applyMove(g, { pieceId: 2, cells: [[0, 0], [1, 0]] });
  assert.equal(g.remaining[0].filter(id => id === 2).length, 1);
  assert.equal(g.remaining[0].length, 41);
  // Le second exemplaire reste jouable.
  assert.ok(generateMoves(g, 0, { pieces: [2] }).length > 0);
  assert.equal(g.turn, 2);
  assert.equal(computeScores(g).colors[0], -(TOTAL_SQUARES * 2 - 2));
  assert.equal(createGame(2, { double: true }).copies, 1);
  assert.equal(createGame(4).copies, 1);
});

test('le mode double est ignoré à 3 et 4 joueurs', () => {
  assert.equal(createGame(4, { double: true }).double, false);
  assert.deepEqual(createGame(3, { double: true }).colorsInPlay, [0, 1, 2]);
});

for (const n of [2, 3, 4]) {
  for (const level of ['easy', 'medium', 'hard']) {
    test(`partie complète IA ${level} à ${n} joueurs`, () => {
      const g = createGame(n);
      let guard = 0;
      while (!g.finished && guard++ < 200) {
        const m = chooseMove(g, g.turn, level);
        assert.ok(m, 'l\'IA doit trouver un coup quand le joueur n\'est pas bloqué');
        assert.equal(validateMove(g, m), null);
        applyMove(g, m);
      }
      assert.ok(g.finished);
      for (const c of g.colorsInPlay) assert.equal(generateMoves(g, c).length, 0);
      const placed = g.board.filter(v => v >= 0).length;
      const left = g.colorsInPlay.reduce((s, c) => s + g.remaining[c].reduce((t, id) => t + PIECES[id - 1].size, 0), 0);
      assert.equal(placed + left, TOTAL_SQUARES * g.copies * g.colorsInPlay.length);
      if (n === 3) assert.equal(g.board.includes(3), false);
      if (n === 2) {
        assert.deepEqual(g.colorsInPlay, [0, 2]);
        assert.equal(g.board.includes(1) || g.board.includes(3), false);
      }
    });
  }
}

for (const level of ['easy', 'hard']) {
  test(`partie complète IA ${level} à 2 joueurs en double`, () => {
    const g = createGame(2, { double: true });
    let guard = 0;
    while (!g.finished && guard++ < 200) {
      const m = chooseMove(g, g.turn, level);
      assert.equal(validateMove(g, m), null);
      applyMove(g, m);
    }
    assert.ok(g.finished);
    assert.equal(g.scores.seats.length, 2);
    assert.equal(g.scores.seats[0], g.scores.colors[0] + g.scores.colors[2]);
  });
}

test('couleurs choisies respectées, le reste tiré au sort', () => {
  for (let t = 0; t < 50; t++) {
    const g = createGame(4, { shuffle: true, prefs: [2, -1, 0, -1] });
    assert.deepEqual(g.seatCols[0], [2]);
    assert.deepEqual(g.seatCols[2], [0]);
    assert.deepEqual([...g.seatCols[1], ...g.seatCols[3]].sort(), [1, 3]);
    assert.equal(g.colorOwner[2], 0);
  }
  // Doublon ignoré : le second siège retombe sur la couleur libre.
  const d = createGame(2, { shuffle: true, prefs: [1, 1] });
  assert.deepEqual(d.seatCols, [[2], [0]]);
  const x = createGame(2, { double: true, prefs: [1, -1] });
  assert.deepEqual(x.seatCols, [[1, 3], [0, 2]]);
});

test('pièces originales : formes en pointillés et pouvoirs', () => {
  // Diagonale (25) : carrés reliés par les coins seulement.
  const g = createGame(2, { size: 8, decks: { 0: [25, 41, 43, 45], 2: [1, 2] } });
  assert.equal(validateMove(g, { pieceId: 25, cells: [[0, 0], [1, 1], [2, 2]] }), null);
  applyMove(g, { pieceId: 25, cells: [[0, 0], [1, 1], [2, 2]] });
  applyMove(g, { pieceId: 1, cells: [[7, 7]] });
  // Fantôme (41) : n'importe où, sans toucher un coin.
  assert.equal(canPlace(g, 0, [[6, 0]], 41), true);
  assert.equal(canPlace(g, 0, [[6, 0]], 1), false);
  // Caméléon (45) : peut toucher ses propres pièces par un côté.
  assert.equal(canPlace(g, 0, [[1, 0], [2, 0], [3, 0], [2, 1]]), false);
  assert.equal(canPlace(g, 0, [[3, 2], [3, 3], [4, 3], [5, 3]], 45), true);
});

test("radeau : se pose sur l'eau, les autres non ; l'IA ne casse pas la rivière", () => {
  const g = createGame(2, { size: 8, decks: { 0: [43, 1], 2: [1] }, rocks: [[0, 1, -4], [1, 1, -4], [2, 1, -4]] });
  assert.equal(canPlace(g, 0, [[0, 0], [1, 0], [2, 0]], 43), true);
  assert.equal(canPlace(g, 0, [[0, 0], [0, 1], [0, 2]], 43), true);
  assert.equal(canPlace(g, 0, [[0, 0], [0, 1], [0, 2]], 3), false);
  assert.equal(canPlace(g, 0, [[0, 1]], 1), false);
  const m = chooseMove(g, 0, 'hard');
  assert.ok(m);
  assert.deepEqual([g.board[8], g.board[9], g.board[10]], [-4, -4, -4]);
});

console.log(`\n${passed} tests réussis.`);

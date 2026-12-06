// Rendu du plateau sur <canvas> : tuiles en plastique brillant, chute animée, particules.
import { BOARD_SIZE, COLORS } from './shared/pieces.js';

// Taille courante du plateau (20 en partie classique, variable en mode aventure).
let N = BOARD_SIZE;
const cornersOf = n => [[0, 0], [n - 1, 0], [n - 1, n - 1], [0, n - 1]];

const easeOutBack = t => { const c1 = 1.6, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const easeOutCubic = t => 1 - Math.pow(1 - t, 3);

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Dessine une tuile en plastique translucide (utilisé aussi pour les vignettes).
export function drawTile(ctx, x, y, s, color, { ghost = false, invalid = false } = {}) {
  const col = COLORS[color];
  const inset = Math.max(0.5, s * 0.04);
  const r = s * 0.2;
  const bx = x + inset, by = y + inset, bs = s - inset * 2;

  ctx.save();
  if (!ghost) {
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = s * 0.18;
    ctx.shadowOffsetY = s * 0.08;
  }
  const g = ctx.createLinearGradient(bx, by, bx + bs, by + bs);
  if (invalid) {
    g.addColorStop(0, '#9aa0b5'); g.addColorStop(1, '#4a4f63');
  } else {
    g.addColorStop(0, col.light); g.addColorStop(0.45, col.hex); g.addColorStop(1, col.dark);
  }
  roundRect(ctx, bx, by, bs, bs, r);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();

  // Biseau clair en haut, sombre en bas.
  ctx.save();
  roundRect(ctx, bx, by, bs, bs, r);
  ctx.clip();
  ctx.lineWidth = s * 0.09;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.moveTo(bx, by + bs * 0.04); ctx.lineTo(bx + bs, by + bs * 0.04); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.moveTo(bx, by + bs * 0.97); ctx.lineTo(bx + bs, by + bs * 0.97); ctx.stroke();

  // Plot central caractéristique des pièces de Blokus.
  const m = bs * 0.27;
  roundRect(ctx, bx + m, by + m, bs - 2 * m, bs - 2 * m, r * 0.6);
  ctx.lineWidth = Math.max(1, s * 0.05);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  ctx.fill();

  // Reflet brillant.
  const hg = ctx.createRadialGradient(bx + bs * 0.28, by + bs * 0.22, 0, bx + bs * 0.28, by + bs * 0.22, bs * 0.6);
  hg.addColorStop(0, 'rgba(255,255,255,0.55)');
  hg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hg;
  ctx.fillRect(bx, by, bs, bs);
  ctx.restore();

  if (col.rim && !invalid) {
    ctx.save();
    roundRect(ctx, bx + s * 0.02, by + s * 0.02, bs - s * 0.04, bs - s * 0.04, r);
    ctx.lineWidth = Math.max(1, s * 0.05);
    ctx.strokeStyle = col.rim;
    ctx.globalAlpha = ghost ? 0.6 : 0.85;
    ctx.stroke();
    ctx.restore();
  }

  if (invalid) {
    ctx.save();
    roundRect(ctx, bx, by, bs, bs, r);
    ctx.lineWidth = Math.max(1.5, s * 0.08);
    ctx.strokeStyle = '#ff5470';
    ctx.stroke();
    ctx.restore();
  }
}

// Bâtiment vu de dessus (mode aventure) : toit + façade, fusionné avec les cases voisines de la même pièce.
// mask : 1 = même bâtiment en haut, 2 = à droite, 4 = en bas, 8 = à gauche. variant : 0-3 (cheminée…).
// Les adversaires (couleurs avec liseré) ont des tours sombres crénelées aux fenêtres lumineuses.
export function drawBuilding(ctx, x, y, s, color, mask = 0, variant = 0) {
  const col = COLORS[color];
  const dark = !!col.rim;
  const up = mask & 1, right = mask & 2, down = mask & 4, left = mask & 8;
  const m = s * 0.07;
  const x0 = x + (left ? 0 : m), x1 = x + s - (right ? 0 : m);
  const y0 = y + (up ? 0 : m), y1 = y + s - (down ? 0 : m * 0.5);
  const wall = down ? 0 : s * 0.26;
  ctx.save();
  // Ombre portée sur l'herbe.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x0 + s * 0.09, y0 + s * 0.09, x1 - x0, y1 - y0);
  // Façade (mur de devant).
  if (wall) {
    const wg = ctx.createLinearGradient(0, y1 - wall, 0, y1);
    wg.addColorStop(0, dark ? '#17131f' : col.dark);
    wg.addColorStop(1, dark ? '#0b0910' : shade(col.dark, -0.25));
    ctx.fillStyle = wg;
    ctx.fillRect(x0, y1 - wall, x1 - x0, wall);
    // Fenêtres (et une porte de temps en temps).
    const win = dark ? col.rim : '#ffe7a0';
    ctx.fillStyle = win;
    if (dark) { ctx.shadowColor = col.rim; ctx.shadowBlur = s * 0.25; }
    const wy = y1 - wall + wall * 0.3, wh = wall * 0.42, ww = s * 0.14;
    if (variant === 1 && !dark) {
      ctx.fillStyle = '#6b4423';
      ctx.fillRect(x + s * 0.42, y1 - wall * 0.78, s * 0.16, wall * 0.78);
    } else {
      ctx.fillRect(x + s * 0.2, wy, ww, wh);
      ctx.fillRect(x + s * 0.66, wy, ww, wh);
    }
    ctx.shadowBlur = 0;
  }
  // Toit.
  const ry1 = y1 - wall;
  const rg = ctx.createLinearGradient(x0, y0, x1, ry1);
  rg.addColorStop(0, col.light); rg.addColorStop(0.5, col.hex); rg.addColorStop(1, col.dark);
  ctx.fillStyle = rg;
  ctx.fillRect(x0, y0, x1 - x0, ry1 - y0);
  ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, ry1 - y0); ctx.clip();
  if (dark) {
    // Dalles de pierre sombre.
    ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = Math.max(1, s * 0.025);
    ctx.beginPath();
    for (let k = 1; k < 3; k++) { ctx.moveTo(x, y + (s * k) / 3); ctx.lineTo(x + s, y + (s * k) / 3); }
    ctx.moveTo(x + s / 2, y); ctx.lineTo(x + s / 2, y + s / 3); ctx.moveTo(x + s / 4, y + s / 3); ctx.lineTo(x + s / 4, y + (2 * s) / 3);
    ctx.stroke();
  } else {
    // Tuiles du toit.
    ctx.strokeStyle = 'rgba(0,0,0,0.16)'; ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.beginPath();
    for (let k = 1; k < 6; k++) { ctx.moveTo(x, y + (s * k) / 6); ctx.lineTo(x + s, y + (s * k) / 6); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(x0, y0, x1 - x0, Math.max(1, s * 0.05));
  }
  ctx.restore();
  ctx.save();
  // Bords du toit (seulement là où le bâtiment s'arrête).
  ctx.strokeStyle = dark ? col.rim : 'rgba(0,0,0,0.35)';
  ctx.lineWidth = Math.max(1, s * (dark ? 0.05 : 0.035));
  if (dark) { ctx.shadowColor = col.rim; ctx.shadowBlur = s * 0.15; }
  ctx.beginPath();
  if (!up) { ctx.moveTo(x0, y0); ctx.lineTo(x1, y0); }
  if (!right) { ctx.moveTo(x1, y0); ctx.lineTo(x1, ry1); }
  if (!left) { ctx.moveTo(x0, y0); ctx.lineTo(x0, ry1); }
  if (!down) { ctx.moveTo(x0, ry1); ctx.lineTo(x1, ry1); }
  ctx.stroke();
  ctx.shadowBlur = 0;
  // Créneaux des tours adverses.
  if (dark && !up) {
    ctx.fillStyle = '#0b0910';
    const cw = (x1 - x0) / 5;
    for (let k = 0; k < 5; k += 2) ctx.fillRect(x0 + k * cw, y0 - s * 0.07, cw, s * 0.08);
  }
  // Cheminée (maisons) ou flamme (tours).
  if (variant === 0 && !up) {
    if (dark) {
      ctx.fillStyle = col.rim; ctx.shadowColor = col.rim; ctx.shadowBlur = s * 0.3;
      ctx.beginPath(); ctx.arc(x + s * 0.5, y0 + s * 0.28, s * 0.06, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#7a4a2e';
      ctx.fillRect(x + s * 0.64, y0 + s * 0.1, s * 0.13, s * 0.2);
      ctx.fillStyle = '#3d2417';
      ctx.fillRect(x + s * 0.64, y0 + s * 0.1, s * 0.13, s * 0.04);
    }
  }
  ctx.restore();
}

// Éclaircit (+) ou assombrit (-) une couleur #rrggbb.
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = v => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

// Petit générateur pseudo-aléatoire reproductible (le décor ne bouge pas d'un rendu à l'autre).
function seeded(seed) {
  let t = seed >>> 0;
  return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}

function drawRock(ctx, px, py, c, i) {
  const m = c * 0.1, rnd = seeded(i * 31 + 7);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = c * 0.15; ctx.shadowOffsetY = c * 0.06;
  ctx.beginPath();
  ctx.moveTo(px + m + c * 0.1 * rnd(), py + c - m);
  ctx.lineTo(px + m, py + c * (0.45 + 0.15 * rnd()));
  ctx.lineTo(px + c * (0.25 + 0.08 * rnd()), py + m + c * 0.08);
  ctx.lineTo(px + c * (0.6 + 0.1 * rnd()), py + m);
  ctx.lineTo(px + c - m, py + c * (0.35 + 0.1 * rnd()));
  ctx.lineTo(px + c - m - c * 0.04, py + c - m);
  ctx.closePath();
  const rg = ctx.createLinearGradient(px, py, px + c, py + c);
  rg.addColorStop(0, '#a3a5b5'); rg.addColorStop(0.5, '#6b6d80'); rg.addColorStop(1, '#3a3c4e');
  ctx.fillStyle = rg; ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.lineWidth = Math.max(1, c * 0.04); ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.moveTo(px + c * 0.35, py + c * 0.3); ctx.lineTo(px + c * 0.5, py + c * 0.55); ctx.lineTo(px + c * 0.45, py + c * 0.75); ctx.stroke();
  ctx.restore();
}

function drawTree(ctx, px, py, c, i, biome) {
  const rnd = seeded(i * 17 + 3);
  const pine = biome === 'forest' || biome === 'mountain' ? rnd() < 0.7 : rnd() < 0.25;
  const cx = px + c / 2;
  ctx.save();
  // Ombre au sol.
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(cx + c * 0.06, py + c * 0.86, c * 0.34, c * 0.1, 0, 0, Math.PI * 2); ctx.fill();
  // Tronc.
  ctx.fillStyle = '#6b4423';
  ctx.fillRect(cx - c * 0.06, py + c * 0.58, c * 0.12, c * 0.28);
  if (pine) {
    const h = 0.32 + rnd() * 0.04;
    for (let k = 0; k < 3; k++) {
      const top = py + c * (0.04 + k * 0.17), w = c * (0.2 + k * 0.1);
      const tg = ctx.createLinearGradient(cx - w, top, cx + w, top + c * h);
      tg.addColorStop(0, '#3f9a4a'); tg.addColorStop(1, '#14522a');
      ctx.fillStyle = tg;
      ctx.beginPath(); ctx.moveTo(cx, top); ctx.lineTo(cx + w, top + c * h); ctx.lineTo(cx - w, top + c * h); ctx.closePath(); ctx.fill();
    }
  } else {
    const blobs = [[0, 0.36, 0.3], [-0.17, 0.46, 0.2], [0.17, 0.46, 0.2], [0, 0.24, 0.2]];
    for (const [dx, dy, r] of blobs) {
      const bx = cx + dx * c, by = py + dy * c;
      const tg = ctx.createRadialGradient(bx - r * c * 0.3, by - r * c * 0.4, r * c * 0.1, bx, by, r * c);
      tg.addColorStop(0, '#7fd06a'); tg.addColorStop(1, '#2f7a32');
      ctx.fillStyle = tg;
      ctx.beginPath(); ctx.arc(bx, by, r * c, 0, Math.PI * 2); ctx.fill();
    }
    if (rnd() < 0.3) { // quelques pommes
      ctx.fillStyle = '#e8434f';
      for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(cx + (rnd() - 0.5) * c * 0.4, py + c * (0.3 + rnd() * 0.2), c * 0.035, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  ctx.restore();
}

export class BoardView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.board = new Array(N * N).fill(-1);
    this.colorsInPlay = [0, 1, 2, 3];
    this.ghost = null;
    this.anchors = null;
    this.lastMove = null;
    this.lastMoveAt = 0;
    this.anims = [];
    this.particles = [];
    this.ripples = [];
    this.hidden = new Set();
    this.shakeAmt = 0;
    this.sprites = {};
    this.bg = null;
    this.size = 0;
    this.raf = null;
    this.onLand = null;
    this.remoteGhost = null;
    this.texts = [];
    this.zaps = [];
    this.taps = [];
    this.starts = null;   // [{ c, x, y }] cases de départ affichées
    this.rocks = [];
    this.rockKey = '';
  }

  // Décor du mode aventure : { biome, bridges } (null = plateau classique).
  setDecor(decor) {
    const key = JSON.stringify(decor);
    if (key === this.decorKey) return;
    this.decorKey = key;
    this.decor = decor;
    this.bg = null;
    this.invalidate();
  }

  // Change la taille du plateau (mode aventure) et les cases de départ à afficher.
  setLayout(n, starts = null) {
    const key = n + '|' + JSON.stringify(starts);
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    N = n;
    this.starts = starts;
    this.board = new Array(N * N).fill(-1);
    this.hidden.clear();
    this.anims = [];
    if (this.canvas.width) this.cell = (this.canvas.width - this.frame * 2) / N;
    this.sprites = {};
    this.bg = null;
    this.invalidate();
  }

  resize(cssSize) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (cssSize === this.size && dpr === this.dpr) return;
    this.size = cssSize;
    this.dpr = dpr;
    this.canvas.style.width = cssSize + 'px';
    this.canvas.style.height = cssSize + 'px';
    this.canvas.width = Math.round(cssSize * dpr);
    this.canvas.height = Math.round(cssSize * dpr);
    const W = this.canvas.width;
    this.frame = W * 0.022;
    this.cell = (W - this.frame * 2) / N;
    this.sprites = {};
    this.bg = null;
    this.invalidate();
  }

  setColorsInPlay(colors) {
    if (colors.join() !== this.colorsInPlay.join()) { this.colorsInPlay = colors; this.bg = null; }
    this.invalidate();
  }

  setBoard(board) {
    this.board = board.slice();
    // Obstacles (rochers -2, arbres -3, eau -4) : dessinés dans le fond, redessiné s'ils changent.
    const rocks = [];
    for (let i = 0; i < board.length; i++) if (board[i] <= -2) rocks.push(i);
    const key = rocks.map(i => i + ':' + board[i]).join(',');
    if (key !== this.rockKey) { this.rockKey = key; this.rocks = rocks; this.bg = null; }
    this.invalidate();
  }
  setGhost(g) { this.ghost = g; this.invalidate(); }
  setAnchors(cells, color) { this.anchors = cells && cells.length ? { cells, color } : null; this.invalidate(); }
  setLastMove(cells) { this.lastMove = cells; this.lastMoveAt = performance.now(); this.invalidate(); }

  // Convertit une position écran en coordonnées de case (flottantes).
  cellFromPoint(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const scale = this.canvas.width / r.width;
    const px = (clientX - r.left) * scale - this.frame;
    const py = (clientY - r.top) * scale - this.frame;
    return { x: px / this.cell, y: py / this.cell };
  }

  cellPx() { return this.cell / this.dpr; }

  // Centre d'une case en coordonnées écran (pour les effets HTML).
  cellToClient(x, y) {
    const r = this.canvas.getBoundingClientRect();
    const s = r.width / this.canvas.width;
    return { x: r.left + (this.frame + (x + 0.5) * this.cell) * s, y: r.top + (this.frame + (y + 0.5) * this.cell) * s };
  }

  animatePlacement(cells, color, { stagger = 45, dur = 380, delay = 0 } = {}) {
    const now = performance.now() + delay;
    // Ordre de chute : du haut vers le bas pour un effet de cascade.
    const ordered = cells.slice().sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    ordered.forEach(([x, y]) => this.hidden.add(y * N + x));
    this.anims.push({ cells: ordered, color, start: now, stagger, dur, landed: new Set() });
    this.invalidate();
    return stagger * (cells.length - 1) + dur;
  }

  burst(x, y, color, n = 10, power = 1) {
    const c = this.cell;
    const cx = this.frame + (x + 0.5) * c, cy = this.frame + (y + 0.5) * c;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.4 + Math.random() * 1.2) * c * 0.11 * power;
      this.particles.push({
        x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - c * 0.05,
        life: 1, decay: 0.018 + Math.random() * 0.02, size: c * (0.1 + Math.random() * 0.16),
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, color,
        spark: Math.random() < 0.35,
      });
    }
    this.invalidate();
  }

  shake(amount = 1) { this.shakeAmt = Math.max(this.shakeAmt, amount * this.cell * 0.18); this.invalidate(); }

  // Pièce que l'adversaire est en train de placer : { cells, color, valid, name }.
  setRemoteGhost(g) {
    if (g) g.since = this.remoteGhost && this.remoteGhost.name === g.name ? this.remoteGhost.since : performance.now();
    this.remoteGhost = g;
    this.invalidate();
  }

  // Cercle à l'endroit où un joueur vient de toucher / cliquer.
  tap(x, y, color) {
    const c = this.cell;
    this.taps.push({ x: this.frame + (x + 0.5) * c, y: this.frame + (y + 0.5) * c, color, t0: performance.now() });
    this.invalidate();
  }

  // Texte qui jaillit puis s'envole (x, y en cases, flottants).
  floatText(x, y, text, color, { scale = 1, delay = 0, dur = 1300, rise = 1.6 } = {}) {
    this.texts.push({ x, y, text, color, scale, t0: performance.now() + delay, dur, rise });
    this.invalidate();
  }

  // Éclairs le long des bords où deux couleurs se touchent. pairs : [[[x1,y1],[x2,y2]], …]
  zap(pairs, color) {
    const c = this.cell, f = this.frame;
    const segs = pairs.map(([[ax, ay], [bx, by]]) => {
      // Segment = côté commun entre les deux cases.
      if (ax !== bx) {
        const x = f + Math.max(ax, bx) * c;
        return [x, f + ay * c, x, f + (ay + 1) * c];
      }
      const y = f + Math.max(ay, by) * c;
      return [f + ax * c, y, f + (ax + 1) * c, y];
    });
    this.zaps.push({ segs, color, t0: performance.now(), dur: 650 });
    for (const [x1, y1, x2, y2] of segs) {
      this.burstPx((x1 + x2) / 2, (y1 + y2) / 2, color, 5, 1.1, true);
    }
    this.invalidate();
  }

  burstPx(cx, cy, color, n, power, sparkOnly = false) {
    const c = this.cell;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.4 + Math.random() * 1.2) * c * 0.11 * power;
      this.particles.push({
        x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - c * 0.05,
        life: 1, decay: 0.025 + Math.random() * 0.02, size: c * (0.1 + Math.random() * 0.12),
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, color,
        spark: sparkOnly || Math.random() < 0.35,
      });
    }
  }

  invalidate() {
    if (this.raf || !this.size) return;
    this.raf = requestAnimationFrame(t => { this.raf = null; this.draw(t); });
  }

  // Couleurs des joueurs bloqués : leurs pièces passent en gris.
  setOut(colors) {
    const key = colors.join();
    if (key === this.outKey) return;
    this.outKey = key;
    this.outColors = new Set(colors);
    this.invalidate();
  }

  sprite(color, opts = {}) {
    const building = this.decor && !opts.ghost && !opts.invalid;
    const key = color + (opts.ghost ? 'g' : '') + (opts.invalid ? 'i' : '') + (opts.dim ? 'd' : '') + (building ? `b${opts.mask || 0}v${opts.variant || 0}` : '');
    if (!this.sprites[key]) {
      const pad = Math.ceil(this.cell * 0.3);
      const s = Math.ceil(this.cell) + pad * 2;
      const cv = document.createElement('canvas');
      cv.width = cv.height = s;
      const sctx = cv.getContext('2d');
      if (building) drawBuilding(sctx, pad, pad, this.cell, color, opts.mask || 0, opts.variant || 0);
      else drawTile(sctx, pad, pad, this.cell, color, opts);
      if (opts.dim) {
        // Désature et assombrit la tuile (fonctionne sur tous les navigateurs).
        const img = sctx.getImageData(0, 0, s, s);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
          d[i] = (l * 0.8 + d[i] * 0.2) * 0.7;
          d[i + 1] = (l * 0.8 + d[i + 1] * 0.2) * 0.7;
          d[i + 2] = (l * 0.8 + d[i + 2] * 0.2) * 0.75;
        }
        sctx.putImageData(img, 0, 0);
      }
      this.sprites[key] = { cv, pad };
    }
    return this.sprites[key];
  }

  drawSprite(ctx, color, x, y, opts, scale = 1) {
    const { cv, pad } = this.sprite(color, opts);
    const c = this.cell;
    if (scale === 1) { ctx.drawImage(cv, x - pad, y - pad); return; }
    const cx = x + c / 2, cy = y + c / 2;
    const s = cv.width * scale;
    ctx.drawImage(cv, cx - s / 2, cy - s / 2, s, s);
  }

  renderBackground() {
    const W = this.canvas.width;
    const cv = document.createElement('canvas');
    cv.width = cv.height = W;
    const ctx = cv.getContext('2d');
    const f = this.frame, c = this.cell;

    if (this.decor) {
      this.renderNature(ctx, W, f, c);
    } else {
      // Cadre du plateau.
      const g = ctx.createLinearGradient(0, 0, W, W);
      g.addColorStop(0, '#2b3360'); g.addColorStop(1, '#151a36');
      roundRect(ctx, 0, 0, W, W, f * 1.4);
      ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = Math.max(1, W * 0.002); ctx.stroke();

      // Cases en creux.
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          const px = f + x * c, py = f + y * c, i = c * 0.08;
          roundRect(ctx, px + i, py + i, c - 2 * i, c - 2 * i, c * 0.16);
          const cg = ctx.createLinearGradient(px, py, px, py + c);
          cg.addColorStop(0, '#0f1329'); cg.addColorStop(1, '#1c2244');
          ctx.fillStyle = cg; ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.045)'; ctx.lineWidth = 1; ctx.stroke();
        }
      }
      // Repères du centre.
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      const q = Math.round(N / 5) - 1, q2 = N - 1 - q, mid = (N - 1) / 2;
      for (const [x, y] of [[q, q], [q2, q], [q, q2], [q2, q2], [mid, mid]]) {
        ctx.beginPath(); ctx.arc(f + (x + 0.5) * c, f + (y + 0.5) * c, c * 0.09, 0, Math.PI * 2); ctx.fill();
      }
      for (const i of this.rocks) if (this.board[i] === -2) drawRock(ctx, f + (i % N) * c, f + Math.floor(i / N) * c, c, i);
    }
    // Coins de départ.
    const starts = this.starts || this.colorsInPlay.map(col => ({ c: col, x: cornersOf(N)[col][0], y: cornersOf(N)[col][1] }));
    for (const { c: col, x, y } of starts) {
      const px = f + x * c, py = f + y * c, i = c * 0.08;
      roundRect(ctx, px + i, py + i, c - 2 * i, c - 2 * i, c * 0.16);
      ctx.fillStyle = COLORS[col].hex + (this.decor ? '66' : '40'); ctx.fill();
      ctx.strokeStyle = COLORS[col].rim || COLORS[col].hex + 'cc'; ctx.lineWidth = Math.max(1.5, c * 0.07); ctx.stroke();
    }
    this.bg = cv;
  }

  // Plateau « décor » : herbe, forêt, rivière avec ponts, arbres et rochers.
  renderNature(ctx, W, f, c) {
    const biome = this.decor.biome || 'plain';
    const PAL = {
      plain: { frame: ['#3d6b2a', '#24451a'], grass: [96, 48, 40], flowers: true },
      forest: { frame: ['#1f4422', '#0f2614'], grass: [122, 38, 27], flowers: false },
      river: { frame: ['#2f6534', '#173a1f'], grass: [104, 44, 36], flowers: true },
      mountain: { frame: ['#4b5448', '#262c27'], grass: [86, 22, 34], flowers: false },
    }[biome] || { frame: ['#3d6b2a', '#24451a'], grass: [96, 48, 40], flowers: true };
    const rand = seeded(N * 7919 + biome.length);

    // Cadre : chemin de terre battue et clôture en bois (le plateau est un terrain à bâtir).
    const g = ctx.createLinearGradient(0, 0, W, W);
    g.addColorStop(0, '#a5845a'); g.addColorStop(1, '#6f5333');
    roundRect(ctx, 0, 0, W, W, f * 1.4);
    ctx.fillStyle = g; ctx.fill();
    ctx.save();
    roundRect(ctx, 0, 0, W, W, f * 1.4); ctx.clip();
    for (let k = 0; k < 420; k++) { // gravillons
      ctx.fillStyle = rand() < 0.5 ? 'rgba(255,240,210,0.25)' : 'rgba(60,40,20,0.25)';
      const side = k % 4, t = rand() * W, d = rand() * f;
      const x = side === 0 ? t : side === 1 ? W - d : side === 2 ? t : d;
      const y = side === 0 ? d : side === 1 ? t : side === 2 ? W - d : t;
      ctx.fillRect(x, y, f * 0.08, f * 0.08);
    }
    ctx.restore();
    // Clôture : deux lisses et des piquets.
    const fi = f * 0.5;
    ctx.strokeStyle = '#7a4c25'; ctx.lineWidth = Math.max(1, f * 0.16);
    roundRect(ctx, fi, fi, W - 2 * fi, W - 2 * fi, f * 0.6); ctx.stroke();
    ctx.strokeStyle = '#a0683a'; ctx.lineWidth = Math.max(1, f * 0.07);
    roundRect(ctx, fi - f * 0.06, fi - f * 0.06, W - 2 * fi + f * 0.12, W - 2 * fi + f * 0.12, f * 0.6); ctx.stroke();
    const post = (x, y) => {
      ctx.fillStyle = '#5a3418'; ctx.fillRect(x - f * 0.17, y - f * 0.17, f * 0.34, f * 0.34);
      ctx.fillStyle = '#c08a55'; ctx.fillRect(x - f * 0.17, y - f * 0.17, f * 0.34, f * 0.09);
    };
    for (let k = 0; k <= N; k += N > 12 ? 2 : 1) {
      const t = f + k * c;
      post(t, fi); post(t, W - fi); post(fi, t); post(W - fi, t);
    }

    // Herbe.
    const water = new Set([...this.rocks.filter(i => this.board[i] === -4), ...(this.decor.water || [])]);
    const bridges = new Set(this.decor.bridges || []);
    ctx.save();
    ctx.beginPath(); ctx.rect(f, f, N * c, N * c); ctx.clip();
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const px = f + x * c, py = f + y * c;
        // Pelouse tondue en bandes.
        const l = PAL.grass[2] + 4 + (rand() - 0.5) * 3 + (x % 2 ? 1.8 : -1.8);
        ctx.fillStyle = `hsl(${PAL.grass[0] + (rand() - 0.5) * 8}, ${PAL.grass[1]}%, ${l}%)`;
        ctx.fillRect(px, py, c + 0.5, c + 0.5);
        // Brins d'herbe et fleurs.
        if (rand() < 0.2) {
          ctx.strokeStyle = `hsla(${PAL.grass[0] + 10}, ${PAL.grass[1] + 10}%, ${l + 12}%, 0.7)`;
          ctx.lineWidth = Math.max(1, c * 0.03);
          const bx = px + c * (0.2 + rand() * 0.6), by = py + c * (0.35 + rand() * 0.5);
          for (const d of [-0.08, 0, 0.08]) { ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + d * c, by - c * 0.16); ctx.stroke(); }
        }
        if (PAL.flowers && rand() < 0.04) {
          ctx.fillStyle = ['#fff6d5', '#ffd1e8', '#ffe066', '#c9b8ff'][Math.floor(rand() * 4)];
          ctx.beginPath(); ctx.arc(px + c * (0.2 + rand() * 0.6), py + c * (0.2 + rand() * 0.6), c * 0.06, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
    // Eau et ponts.
    for (const i of [...water, ...bridges]) {
      const x = i % N, y = Math.floor(i / N), px = f + x * c, py = f + y * c;
      const wg = ctx.createLinearGradient(px, py, px + c, py + c);
      wg.addColorStop(0, '#4fb3e8'); wg.addColorStop(1, '#2378b8');
      ctx.fillStyle = wg;
      ctx.fillRect(px - 0.5, py - 0.5, c + 1, c + 1);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = Math.max(1, c * 0.04);
      for (let k = 0; k < 2; k++) {
        const wy = py + c * (0.3 + k * 0.4), wx = px + c * (0.15 + rand() * 0.2);
        ctx.beginPath(); ctx.moveTo(wx, wy);
        ctx.quadraticCurveTo(wx + c * 0.15, wy - c * 0.08, wx + c * 0.3, wy);
        ctx.quadraticCurveTo(wx + c * 0.45, wy + c * 0.08, wx + c * 0.6, wy);
        ctx.stroke();
      }
    }
    // Berges : liseré sableux autour de l'eau.
    ctx.strokeStyle = 'rgba(230, 210, 150, 0.55)'; ctx.lineWidth = Math.max(1, c * 0.06);
    for (const i of water) {
      const x = i % N, y = Math.floor(i / N), px = f + x * c, py = f + y * c;
      const wet = j => water.has(j) || bridges.has(j);
      ctx.beginPath();
      if (y > 0 && !wet(i - N)) { ctx.moveTo(px, py); ctx.lineTo(px + c, py); }
      if (y < N - 1 && !wet(i + N)) { ctx.moveTo(px, py + c); ctx.lineTo(px + c, py + c); }
      if (x > 0 && !wet(i - 1)) { ctx.moveTo(px, py); ctx.lineTo(px, py + c); }
      if (x < N - 1 && !wet(i + 1)) { ctx.moveTo(px + c, py); ctx.lineTo(px + c, py + c); }
      ctx.stroke();
    }
    for (const i of bridges) {
      const x = i % N, y = Math.floor(i / N), px = f + x * c, py = f + y * c;
      // Sens du pont : perpendiculaire à la rivière.
      const horizontalRiver = water.has(i - 1) || water.has(i + 1);
      ctx.save();
      ctx.translate(px + c / 2, py + c / 2);
      if (!horizontalRiver) ctx.rotate(Math.PI / 2);
      ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = c * 0.12; ctx.shadowOffsetY = c * 0.05;
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = k % 2 ? '#9a6b3c' : '#b07d48';
        ctx.fillRect(-c * 0.5 + k * c * 0.25 + c * 0.01, -c * 0.42, c * 0.23, c * 0.84);
      }
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#6b4423';
      ctx.fillRect(-c * 0.52, -c * 0.46, c * 1.04, c * 0.08);
      ctx.fillRect(-c * 0.52, c * 0.38, c * 1.04, c * 0.08);
      ctx.restore();
    }
    // Quadrillage discret pour garder les repères de jeu.
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.13)'; ctx.lineWidth = Math.max(1, c * 0.02);
    ctx.beginPath();
    for (let k = 1; k < N; k++) {
      ctx.moveTo(f + k * c, f); ctx.lineTo(f + k * c, f + N * c);
      ctx.moveTo(f, f + k * c); ctx.lineTo(f + N * c, f + k * c);
    }
    ctx.stroke();
    this.renderMarks(ctx, f, c);
    ctx.restore();
    // Arbres et rochers (par-dessus, avec leur ombre).
    for (const i of this.rocks) {
      const v = this.board[i], px = f + (i % N) * c, py = f + Math.floor(i / N) * c;
      if (v === -2) drawRock(ctx, px, py, c, i);
      else if (v === -3) drawTree(ctx, px, py, c, i, biome);
    }
  }

  // Repères du mode aventure : centre du plateau (toujours), zone centrale, case du coffre, drapeau.
  renderMarks(ctx, f, c) {
    const marks = (this.decor && this.decor.marks) || {};
    const a = Math.floor((N - 1) / 2), b = Math.ceil((N - 1) / 2);
    const cx = f + ((a + b + 1) / 2) * c, cy = cx;
    ctx.save();
    if (marks.centerZone) {
      const m = (N - 1) / 2, rr = N / 6;
      const cells = [];
      for (let k = 0; k < N; k++) if (Math.abs(k - m) < rr) cells.push(k);
      const z0 = f + cells[0] * c, z1 = f + (cells[cells.length - 1] + 1) * c;
      ctx.fillStyle = 'rgba(255, 213, 74, 0.13)';
      ctx.fillRect(z0, z0, z1 - z0, z1 - z0);
      ctx.setLineDash([c * 0.25, c * 0.15]);
      ctx.strokeStyle = 'rgba(255, 213, 74, 0.8)'; ctx.lineWidth = Math.max(1.5, c * 0.06);
      ctx.strokeRect(z0, z0, z1 - z0, z1 - z0);
      ctx.setLineDash([]);
    }
    // Cible au centre exact du plateau.
    const strong = !!marks.centerQuest;
    if (strong) {
      ctx.fillStyle = 'rgba(255, 80, 80, 0.18)';
      ctx.fillRect(f + a * c, f + a * c, (b - a + 1) * c, (b - a + 1) * c);
    }
    // Les anneaux restent dans la (ou les) case(s) du centre.
    const span = (b - a + 1) / 2;
    const rings = (strong ? [0.9, 0.6, 0.3] : [0.65, 0.32]).map(k => k * span);
    rings.forEach((rr, k) => {
      ctx.strokeStyle = strong ? (k % 2 ? 'rgba(255,255,255,0.85)' : 'rgba(255, 70, 70, 0.9)') : 'rgba(255,255,255,0.3)';
      ctx.lineWidth = Math.max(1.5, c * (strong ? 0.09 : 0.05));
      ctx.beginPath(); ctx.arc(cx, cy, c * rr, 0, Math.PI * 2); ctx.stroke();
    });
    ctx.fillStyle = strong ? '#ff4646' : 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.arc(cx, cy, c * 0.07 * span, 0, Math.PI * 2); ctx.fill();
    // Coffre et drapeau.
    ctx.font = `${c * 0.72}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const [key, icon] of [['chest', '💰'], ['flag', '🚩']]) {
      const p = marks[key];
      if (!p) continue;
      const px = f + (p[0] + 0.5) * c, py = f + (p[1] + 0.5) * c;
      ctx.fillStyle = 'rgba(255, 213, 74, 0.35)';
      ctx.beginPath(); ctx.arc(px, py, c * 0.48, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#000';
      ctx.fillText(icon, px, py + c * 0.04);
    }
    ctx.restore();
  }

  draw(now) {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const f = this.frame, c = this.cell;
    if (!this.bg) this.renderBackground();
    let busy = false;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, W);
    if (this.shakeAmt > 0.3) {
      ctx.translate((Math.random() - 0.5) * this.shakeAmt, (Math.random() - 0.5) * this.shakeAmt);
      this.shakeAmt *= 0.82;
      busy = true;
    } else this.shakeAmt = 0;
    ctx.drawImage(this.bg, 0, 0);

    // Accroches possibles (points pulsants).
    if (this.anchors) {
      const pulse = 0.55 + 0.45 * Math.sin(now / 320);
      const col = COLORS[this.anchors.color];
      for (const [x, y] of this.anchors.cells) {
        if (this.board[y * N + x] !== -1) continue;
        const cx = f + (x + 0.5) * c, cy = f + (y + 0.5) * c;
        ctx.globalAlpha = 0.25 + 0.35 * pulse;
        ctx.fillStyle = col.hex;
        ctx.beginPath(); ctx.arc(cx, cy, c * (0.14 + 0.05 * pulse), 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      busy = true;
    }

    // Pièces posées.
    const same = (j, v) => this.board[j] === v && !this.hidden.has(j);
    for (let i = 0; i < N * N; i++) {
      const v = this.board[i];
      if (v < 0 || this.hidden.has(i)) continue;
      const opts = this.outColors && this.outColors.has(v) ? { dim: true } : {};
      if (this.decor) {
        const x = i % N, y = Math.floor(i / N);
        opts.mask = (y > 0 && same(i - N, v) ? 1 : 0) | (x < N - 1 && same(i + 1, v) ? 2 : 0) | (y < N - 1 && same(i + N, v) ? 4 : 0) | (x > 0 && same(i - 1, v) ? 8 : 0);
        opts.variant = (i * 7 + 3) % 4;
      }
      this.drawSprite(ctx, v, f + (i % N) * c, f + Math.floor(i / N) * c, opts);
    }

    // Halo du dernier coup.
    if (this.lastMove && !this.anims.length) {
      const age = (now - this.lastMoveAt) / 1000;
      const a = age < 1.5 ? 0.9 - age * 0.4 : 0.3;
      ctx.save();
      ctx.strokeStyle = `rgba(255,255,255,${a})`;
      ctx.lineWidth = Math.max(1.5, c * 0.07);
      ctx.shadowColor = 'rgba(255,255,255,0.8)';
      ctx.shadowBlur = c * 0.3;
      const set = new Set(this.lastMove.map(([x, y]) => y * N + x));
      ctx.beginPath();
      for (const [x, y] of this.lastMove) {
        const px = f + x * c, py = f + y * c;
        if (!set.has((y - 1) * N + x) || y === 0) { ctx.moveTo(px, py); ctx.lineTo(px + c, py); }
        if (!set.has((y + 1) * N + x) || y === N - 1) { ctx.moveTo(px, py + c); ctx.lineTo(px + c, py + c); }
        if (!set.has(y * N + x - 1) || x === 0) { ctx.moveTo(px, py); ctx.lineTo(px, py + c); }
        if (!set.has(y * N + x + 1) || x === N - 1) { ctx.moveTo(px + c, py); ctx.lineTo(px + c, py + c); }
      }
      ctx.stroke();
      ctx.restore();
      if (age < 1.5) busy = true;
    }

    // Animations de chute.
    for (const an of this.anims) {
      let done = true;
      an.cells.forEach(([x, y], k) => {
        const t = (now - an.start - k * an.stagger) / an.dur;
        if (t < 0) { done = false; return; }
        const px = f + x * c, py = f + y * c;
        if (t >= 1) {
          if (!an.landed.has(k)) {
            an.landed.add(k);
            this.hidden.delete(y * N + x);
            this.burst(x, y, an.color, 7, 0.8);
            this.ripples.push({ x: px + c / 2, y: py + c / 2, t0: now, color: an.color, big: k === an.cells.length - 1 });
            if (k === an.cells.length - 1) { this.shake(an.cells.length >= 5 ? 1.2 : 0.7); if (this.onLand) this.onLand(an); }
          }
          this.drawSprite(ctx, an.color, px, py, {});
          return;
        }
        done = false;
        const e = easeOutBack(Math.min(1, t));
        const drop = (1 - easeOutCubic(t)) * c * 1.4;
        // Ombre portée qui se resserre à l'atterrissage.
        ctx.save();
        ctx.globalAlpha = 0.35 * t;
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.ellipse(px + c / 2, py + c * 0.6, c * 0.45 * (1.4 - 0.4 * t), c * 0.35 * (1.4 - 0.4 * t), 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.globalAlpha = Math.min(1, t * 2.5);
        this.drawSprite(ctx, an.color, px, py - drop, {}, 1.6 - 0.6 * e);
        ctx.globalAlpha = 1;
      });
      an.done = done;
    }
    if (this.anims.length) { this.anims = this.anims.filter(a => !a.done); busy = true; }

    // Ondes de choc.
    this.ripples = this.ripples.filter(r => {
      const t = (now - r.t0) / (r.big ? 600 : 400);
      if (t >= 1) return false;
      ctx.strokeStyle = COLORS[r.color].light;
      ctx.globalAlpha = (1 - t) * 0.8;
      ctx.lineWidth = c * 0.08 * (1 - t);
      ctx.beginPath();
      ctx.arc(r.x, r.y, c * (0.4 + t * (r.big ? 2.6 : 1)), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      return true;
    });
    if (this.ripples.length) busy = true;

    // Pièce de l'adversaire en train d'être placée (en direct).
    if (this.remoteGhost) {
      const { cells, color, valid, name } = this.remoteGhost;
      const appear = Math.min(1, (now - this.remoteGhost.since) / 250);
      ctx.save();
      ctx.globalAlpha = (valid ? 0.55 : 0.35) * appear;
      for (const [x, y] of cells) {
        if (x < 0 || y < 0 || x >= N || y >= N) continue;
        this.drawSprite(ctx, color, f + x * c, f + y * c, { ghost: true });
      }
      ctx.globalAlpha = appear * (0.6 + 0.4 * Math.sin(now / 150));
      ctx.setLineDash([c * 0.18, c * 0.12]);
      ctx.lineDashOffset = -now / 40;
      ctx.strokeStyle = COLORS[color].light;
      ctx.lineWidth = Math.max(1.5, c * 0.07);
      for (const [x, y] of cells) {
        if (x < 0 || y < 0 || x >= N || y >= N) continue;
        roundRect(ctx, f + x * c + 2, f + y * c + 2, c - 4, c - 4, c * 0.2);
        ctx.stroke();
      }
      ctx.restore();
      if (name) {
        const top = Math.min(...cells.map(q => q[1]));
        const xs = cells.map(q => q[0]);
        const cx = f + ((Math.min(...xs) + Math.max(...xs) + 1) / 2) * c;
        this.pill(ctx, cx, f + top * c - c * 0.55, name, color, appear);
      }
      busy = true;
    }

    // Touches / clics des joueurs.
    this.taps = this.taps.filter(tp => {
      const t = (now - tp.t0) / 700;
      if (t >= 1) return false;
      ctx.save();
      ctx.strokeStyle = COLORS[tp.color].light;
      for (const k of [0, 0.25]) {
        const tt = Math.max(0, t - k);
        ctx.globalAlpha = (1 - tt) * 0.9;
        ctx.lineWidth = c * 0.12 * (1 - tt);
        ctx.beginPath();
        ctx.arc(tp.x, tp.y, c * (0.2 + tt * 1.4), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      return true;
    });
    if (this.taps.length) busy = true;

    // Fantôme de la pièce en cours de placement.
    if (this.ghost) {
      const { cells, color, valid } = this.ghost;
      const bob = Math.sin(now / 200) * c * 0.04;
      ctx.save();
      ctx.globalAlpha = valid ? 0.82 : 0.6;
      for (const [x, y] of cells) {
        if (x < 0 || y < 0 || x >= N || y >= N) continue;
        this.drawSprite(ctx, color, f + x * c, f + y * c + (valid ? bob : 0), { ghost: true, invalid: !valid });
      }
      ctx.restore();
      if (valid) {
        ctx.save();
        ctx.globalAlpha = 0.5 + 0.3 * Math.sin(now / 200);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = Math.max(1, c * 0.04);
        for (const [x, y] of cells) {
          if (x < 0 || y < 0 || x >= N || y >= N) continue;
          roundRect(ctx, f + x * c + 1, f + y * c + 1 + bob, c - 2, c - 2, c * 0.2);
          ctx.stroke();
        }
        ctx.restore();
      }
      // Points rapportés par la pièce.
      if (this.ghost.label) {
        const top = Math.min(...cells.map(q => q[1]));
        const xs = cells.map(q => q[0]);
        const cx = f + ((Math.min(...xs) + Math.max(...xs) + 1) / 2) * c;
        this.pill(ctx, cx, f + top * c - c * 0.55 + bob, this.ghost.label, valid ? color : null, 1);
      }
      busy = true;
    }

    // Éclairs au contact d'une autre couleur.
    this.zaps = this.zaps.filter(z => {
      const t = (now - z.t0) / z.dur;
      if (t >= 1) return false;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.shadowColor = '#fff';
      ctx.shadowBlur = c * 0.5;
      for (const [x1, y1, x2, y2] of z.segs) {
        const steps = 5;
        const pts = [];
        for (let i = 0; i <= steps; i++) {
          const k = i / steps;
          const j = i === 0 || i === steps ? 0 : (Math.random() - 0.5) * c * 0.35;
          // Zigzag perpendiculaire au côté.
          pts.push(x1 === x2 ? [x1 + j, y1 + (y2 - y1) * k] : [x1 + (x2 - x1) * k, y1 + j]);
        }
        for (const [w, col, a] of [[c * 0.16, COLORS[z.color].light, 0.7], [c * 0.06, '#ffffff', 1]]) {
          ctx.globalAlpha = a * (1 - t) * (Math.random() < 0.15 ? 0.3 : 1);
          ctx.strokeStyle = col;
          ctx.lineWidth = w;
          ctx.beginPath();
          pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
          ctx.stroke();
        }
      }
      ctx.restore();
      return true;
    });
    if (this.zaps.length) busy = true;

    // Particules.
    if (this.particles.length) {
      for (const p of this.particles) {
        p.x += p.vx; p.y += p.vy; p.vy += c * 0.006; p.vx *= 0.97; p.rot += p.vr; p.life -= p.decay;
        if (p.life <= 0) continue;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.spark ? '#fff' : COLORS[p.color].light;
        const s = p.size * (p.spark ? 0.5 : 1);
        ctx.fillRect(-s / 2, -s / 2, s, s);
        ctx.restore();
      }
      this.particles = this.particles.filter(p => p.life > 0);
      busy = true;
    }

    // Textes flottants (+5, BLOCAGE, BONUS…), toujours au premier plan.
    if (this.texts.length) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.texts = this.texts.filter(tx => {
        const t = (now - tx.t0) / tx.dur;
        if (t >= 1) return false;
        busy = true;
        if (t < 0) return true;
        const pop = t < 0.2 ? easeOutBack(t / 0.2) : 1;
        const alpha = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
        const px = f + tx.x * c;
        const py = f + tx.y * c - easeOutCubic(t) * tx.rise * c;
        const size = c * 0.9 * tx.scale * pop;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.translate(px, py);
        ctx.rotate(Math.sin(t * 9) * 0.04 * tx.scale);
        ctx.font = `700 ${size}px Fredoka, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = size * 0.22;
        ctx.strokeStyle = 'rgba(10,12,30,0.9)';
        ctx.strokeText(tx.text, 0, 0);
        const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
        g.addColorStop(0, '#fff');
        g.addColorStop(0.5, tx.color != null ? COLORS[tx.color].light : '#fff');
        g.addColorStop(1, tx.color != null ? COLORS[tx.color].hex : '#ffd54a');
        ctx.fillStyle = g;
        ctx.fillText(tx.text, 0, 0);
        ctx.restore();
        return true;
      });
    }

    // Casse-brique : la balle rebondit et casse des carrés.
    if (this.ball) {
      const bl = this.ball;
      const stepF = Math.max(0, (now - bl.t0) / bl.stepMs);
      const last = bl.path.length - 1;
      for (const h of bl.hits) {
        if (!h.fired && h.step <= stepF) { h.fired = true; bl.onHit(h); }
      }
      if (stepF >= last) {
        const done = bl.onDone;
        this.ball = null;
        if (done) done();
      } else {
        const pos = k => {
          const i = Math.min(last, Math.floor(k)), t = Math.min(1, k - i);
          const a = bl.path[i], b = bl.path[Math.min(last, i + 1)];
          return [f + (a[0] + (b[0] - a[0]) * t + 0.5) * c, f + (a[1] + (b[1] - a[1]) * t + 0.5) * c];
        };
        ctx.save();
        for (let k = 8; k >= 1; k--) {
          const [tx, ty] = pos(Math.max(0, stepF - k * 0.18));
          ctx.globalAlpha = 0.5 * (1 - k / 9);
          ctx.fillStyle = '#7fd4ff';
          ctx.beginPath(); ctx.arc(tx, ty, c * 0.22 * (1 - k / 12), 0, Math.PI * 2); ctx.fill();
        }
        const [bx, by] = pos(stepF);
        ctx.globalAlpha = 1;
        ctx.shadowColor = '#bfe9ff'; ctx.shadowBlur = c * 0.8;
        const g2 = ctx.createRadialGradient(bx - c * 0.07, by - c * 0.07, c * 0.02, bx, by, c * 0.26);
        g2.addColorStop(0, '#ffffff'); g2.addColorStop(0.6, '#bfe9ff'); g2.addColorStop(1, '#3aa0ff');
        ctx.fillStyle = g2;
        ctx.beginPath(); ctx.arc(bx, by, c * 0.26, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        busy = true;
      }
    }

    if (busy) this.invalidate();
  }

  // Lance la balle du casse-brique le long d'un trajet (cases), avec un rappel à chaque carré cassé.
  animateBall(path, hits, onHit, onDone, stepMs = 75) {
    this.ball = { path, hits: hits.map(h => ({ ...h })), onHit, onDone, stepMs, t0: performance.now() };
    this.invalidate();
  }

  // Étiquette arrondie (nom du joueur, points de la pièce).
  pill(ctx, cx, cy, text, color, alpha) {
    const c = this.cell;
    const W = this.canvas.width;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `600 ${c * 0.5}px Fredoka, system-ui, sans-serif`;
    const w = ctx.measureText(text).width + c * 0.5;
    const h = c * 0.75;
    const x = Math.max(2, Math.min(W - w - 2, cx - w / 2));
    const y = Math.max(2, cy - h / 2);
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = color != null ? COLORS[color].dark : '#4a4f63';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = Math.max(1, c * 0.04);
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + c * 0.02);
    ctx.restore();
  }
}

// ----------------------------------------------------------------------
// Paysage autour du plateau (mode aventure) : prairie, arbres, rochers… selon le biome.
// ----------------------------------------------------------------------
export function paintScenery(canvas, biome = 'plain', seed = 1) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = Math.round(window.innerWidth * dpr), H = Math.round(window.innerHeight * dpr);
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const rand = seeded(seed * 977 + biome.length * 13);
  const PAL = {
    plain: ['#6fae46', '#3f7a2c', 95],
    forest: ['#2f6b34', '#163d1e', 125],
    river: ['#4f9a48', '#2b5f2d', 105],
    mountain: ['#7d8f6a', '#3f4a3b', 90],
  }[biome] || ['#6fae46', '#3f7a2c', 95];
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, PAL[0]); g.addColorStop(1, PAL[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const u = Math.max(28, Math.min(W, H) / 11); // taille d'un « arbre »
  // Montagnes au loin.
  if (biome === 'mountain') {
    for (let k = 0; k < 7; k++) {
      const x = (k / 6) * W + (rand() - 0.5) * u * 2, h = u * (2.5 + rand() * 2.5);
      ctx.fillStyle = `hsl(220, 8%, ${32 + rand() * 12}%)`;
      ctx.beginPath(); ctx.moveTo(x - h * 1.1, h * 1.2); ctx.lineTo(x, 0 - u * 0.2 + rand() * u); ctx.lineTo(x + h * 1.1, h * 1.2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath(); ctx.moveTo(x - h * 0.25, h * 0.3); ctx.lineTo(x, 0 - u * 0.2); ctx.lineTo(x + h * 0.25, h * 0.3); ctx.closePath(); ctx.fill();
    }
  }
  // Champs (plaine) : bandes de blé.
  if (biome === 'plain') {
    for (let k = 0; k < 5; k++) {
      const x = rand() * W, y = rand() * H, w = u * (3 + rand() * 4), h = u * (2 + rand() * 3);
      ctx.save(); ctx.translate(x, y); ctx.rotate((rand() - 0.5) * 0.5);
      ctx.fillStyle = rand() < 0.5 ? '#d9c45a' : '#b8d45a';
      ctx.globalAlpha = 0.55; ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = 'rgba(120, 90, 20, 0.35)'; ctx.lineWidth = Math.max(1, u * 0.05);
      for (let l = -w / 2; l < w / 2; l += u * 0.3) { ctx.beginPath(); ctx.moveTo(l, -h / 2); ctx.lineTo(l, h / 2); ctx.stroke(); }
      ctx.restore();
    }
  }
  // Rivière qui traverse le paysage.
  if (biome === 'river') {
    ctx.strokeStyle = '#3d9bd6'; ctx.lineWidth = u * 1.2; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-u, H * (0.15 + rand() * 0.2));
    ctx.bezierCurveTo(W * 0.3, H * (0.1 + rand() * 0.5), W * 0.7, H * (0.5 + rand() * 0.4), W + u, H * (0.7 + rand() * 0.2));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = u * 0.12; ctx.setLineDash([u * 0.5, u * 0.7]);
    ctx.stroke(); ctx.setLineDash([]);
  }
  // Herbe, fleurs.
  for (let k = 0; k < (W * H) / (u * u) * 6; k++) {
    const x = rand() * W, y = rand() * H;
    if (rand() < 0.85) {
      ctx.strokeStyle = `hsla(${PAL[2] + rand() * 20 - 10}, 45%, ${30 + rand() * 25}%, 0.55)`;
      ctx.lineWidth = Math.max(1, u * 0.04);
      for (const d of [-0.12, 0, 0.12]) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + d * u, y - u * 0.25); ctx.stroke(); }
    } else if (biome !== 'forest') {
      ctx.fillStyle = ['#fff6d5', '#ffd1e8', '#ffe066', '#c9b8ff'][Math.floor(rand() * 4)];
      ctx.beginPath(); ctx.arc(x, y, u * 0.07, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Arbres et rochers, des plus lointains (en haut) aux plus proches.
  const n = { plain: 26, forest: 90, river: 40, mountain: 30 }[biome] || 30;
  const items = [];
  for (let k = 0; k < n; k++) items.push({ x: rand() * W, y: rand() * H, s: u * (0.9 + rand() * 0.9), rock: rand() < (biome === 'mountain' ? 0.45 : 0.12), i: k });
  items.sort((p, q) => p.y - q.y);
  for (const it of items) {
    if (it.rock) drawRock(ctx, it.x - it.s / 2, it.y - it.s / 2, it.s * 0.8, it.i);
    else drawTree(ctx, it.x - it.s / 2, it.y - it.s, it.s * 1.2, it.i, biome);
  }
  // Assombrit un peu le centre et les bords pour que le jeu reste lisible.
  const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.max(W, H) * 0.75);
  v.addColorStop(0, 'rgba(10, 14, 30, 0.15)'); v.addColorStop(1, 'rgba(10, 14, 30, 0.55)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}

// Rendu du plateau sur <canvas> : tuiles en plastique brillant, chute animée, particules.
import { BOARD_SIZE as N, COLORS, CORNERS } from './shared/pieces.js';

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

  if (invalid) {
    ctx.save();
    roundRect(ctx, bx, by, bs, bs, r);
    ctx.lineWidth = Math.max(1.5, s * 0.08);
    ctx.strokeStyle = '#ff5470';
    ctx.stroke();
    ctx.restore();
  }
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

  setBoard(board) { this.board = board.slice(); this.invalidate(); }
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
    const key = color + (opts.ghost ? 'g' : '') + (opts.invalid ? 'i' : '') + (opts.dim ? 'd' : '');
    if (!this.sprites[key]) {
      const pad = Math.ceil(this.cell * 0.3);
      const s = Math.ceil(this.cell) + pad * 2;
      const cv = document.createElement('canvas');
      cv.width = cv.height = s;
      const sctx = cv.getContext('2d');
      drawTile(sctx, pad, pad, this.cell, color, opts);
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
    for (const [x, y] of [[4, 4], [15, 4], [4, 15], [15, 15], [9.5, 9.5]]) {
      ctx.beginPath(); ctx.arc(f + (x + 0.5) * c, f + (y + 0.5) * c, c * 0.09, 0, Math.PI * 2); ctx.fill();
    }
    // Coins de départ.
    for (const col of this.colorsInPlay) {
      const [x, y] = CORNERS[col];
      const px = f + x * c, py = f + y * c, i = c * 0.08;
      roundRect(ctx, px + i, py + i, c - 2 * i, c - 2 * i, c * 0.16);
      ctx.fillStyle = COLORS[col].hex + '40'; ctx.fill();
      ctx.strokeStyle = COLORS[col].hex + 'cc'; ctx.lineWidth = Math.max(1.5, c * 0.07); ctx.stroke();
    }
    this.bg = cv;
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
    for (let i = 0; i < N * N; i++) {
      const v = this.board[i];
      if (v < 0 || this.hidden.has(i)) continue;
      this.drawSprite(ctx, v, f + (i % N) * c, f + Math.floor(i / N) * c, this.outColors && this.outColors.has(v) ? { dim: true } : {});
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

    if (busy) this.invalidate();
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

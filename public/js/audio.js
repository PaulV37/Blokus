// Effets sonores synthétisés en direct avec WebAudio (aucun fichier à charger).
let ctx = null;
let master = null;
let noiseBuf = null;
let muted = localStorage.getItem('blokus.muted') === '1';

// Gamme pentatonique : chaque couleur a sa note de base.
const COLOR_NOTES = [523.25, 659.25, 392.0, 587.33];

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// Débloque l'audio au premier geste (obligatoire sur iOS).
export function unlock() { ensure(); }

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m;
  localStorage.setItem('blokus.muted', m ? '1' : '0');
  if (master) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.02);
}

function tone({ freq, type = 'sine', t = 0, dur = 0.15, vol = 0.3, slideTo = null, attack = 0.005 }) {
  const c = ensure(); if (!c) return;
  const t0 = c.currentTime + t;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

function noise({ t = 0, dur = 0.08, vol = 0.4, freq = 3000, q = 1, type = 'bandpass', sweepTo = null }) {
  const c = ensure(); if (!c) return;
  const t0 = c.currentTime + t;
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, t0);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t0, Math.random() * 0.3);
  src.stop(t0 + dur + 0.02);
}

// Le "clac" d'une pièce en plastique qui tombe sur le plateau.
// `stagger` correspond au délai d'animation entre chaque carré.
export function place(size = 5, color = 0, stagger = 0.045) {
  if (!ensure()) return;
  for (let i = 0; i < size; i++) {
    const t = 0.12 + i * stagger;
    noise({ t, dur: 0.045, vol: 0.35, freq: 2600 + Math.random() * 1400, q: 2.5 });
    tone({ freq: 1800 + Math.random() * 300, type: 'triangle', t, dur: 0.03, vol: 0.06 });
  }
  const tEnd = 0.12 + (size - 1) * stagger;
  // Le "toc" grave de la pièce qui se pose.
  tone({ freq: 170, slideTo: 60, t: tEnd, dur: 0.18, vol: 0.5 });
  noise({ t: tEnd, dur: 0.12, vol: 0.25, freq: 900, q: 0.8, type: 'lowpass' });
  // Petite note musicale propre à la couleur, plus aiguë pour les grosses pièces.
  const base = COLOR_NOTES[color] || 523.25;
  const f = base * (size >= 5 ? 1.5 : size >= 3 ? 1.25 : 1);
  tone({ freq: f, type: 'sine', t: tEnd + 0.02, dur: 0.5, vol: 0.12 });
  tone({ freq: f * 2, type: 'sine', t: tEnd + 0.05, dur: 0.35, vol: 0.05 });
}

export function select() {
  tone({ freq: 520, slideTo: 880, dur: 0.09, vol: 0.18, type: 'sine' });
}

export function rotate() {
  noise({ dur: 0.05, vol: 0.25, freq: 4200, q: 6 });
  tone({ freq: 1300, type: 'square', dur: 0.025, vol: 0.04 });
}

export function flip() {
  noise({ dur: 0.16, vol: 0.25, freq: 600, sweepTo: 5000, q: 3 });
}

export function invalid() {
  tone({ freq: 140, type: 'sawtooth', dur: 0.09, vol: 0.12 });
  tone({ freq: 120, type: 'sawtooth', t: 0.11, dur: 0.12, vol: 0.12 });
}

export function yourTurn() {
  tone({ freq: 784, dur: 0.18, vol: 0.15 });
  tone({ freq: 1175, t: 0.1, dur: 0.3, vol: 0.13 });
}

export function blocked() {
  tone({ freq: 440, slideTo: 180, type: 'triangle', dur: 0.45, vol: 0.18 });
}

export function finishedColor() {
  [659, 784, 988, 1319].forEach((f, i) => tone({ freq: f, t: i * 0.08, dur: 0.3, vol: 0.12, type: 'triangle' }));
}

export function hover() {
  tone({ freq: 1500, dur: 0.02, vol: 0.025, type: 'sine' });
}

export function emote() {
  tone({ freq: 900, slideTo: 1400, dur: 0.12, vol: 0.12 });
}

export function victory(win = true) {
  const notes = win ? [523, 659, 784, 1047, 784, 1047, 1319] : [392, 370, 349, 330];
  notes.forEach((f, i) => {
    tone({ freq: f, t: i * 0.12, dur: 0.35, vol: 0.14, type: 'triangle' });
    if (win) tone({ freq: f / 2, t: i * 0.12, dur: 0.3, vol: 0.06, type: 'sine' });
  });
  if (win) for (let i = 0; i < 10; i++) noise({ t: 0.9 + i * 0.05, dur: 0.06, vol: 0.12, freq: 6000 + Math.random() * 3000, q: 8 });
}

export function click() {
  tone({ freq: 700, dur: 0.04, vol: 0.08, type: 'triangle' });
}

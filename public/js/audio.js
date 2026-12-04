// Effets sonores synthétisés en direct avec WebAudio (aucun fichier à charger).
let ctx = null;
let master = null;
let noiseBuf = null;
let muted = localStorage.getItem('blokus.muted') === '1';
// Volume de 0 à 1 (courbe au carré : plus naturel à l'oreille).
let volume = (() => { const v = parseFloat(localStorage.getItem('blokus.volume')); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.9; })();
const gainValue = () => (muted ? 0 : volume * volume);

// Gamme pentatonique : chaque couleur a sa note de base.
const COLOR_NOTES = [523.25, 659.25, 392.0, 587.33];

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = gainValue();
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
  if (master) master.gain.setTargetAtTime(gainValue(), ctx.currentTime, 0.02);
}

export function getVolume() { return volume; }
export function setVolume(v) {
  volume = Math.min(1, Math.max(0, v));
  localStorage.setItem('blokus.volume', String(volume));
  if (master) master.gain.setTargetAtTime(gainValue(), ctx.currentTime, 0.02);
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

// Crépitement électrique quand deux couleurs se touchent.
export function zap() {
  if (!ensure()) return;
  for (let i = 0; i < 7; i++) {
    noise({ t: Math.random() * 0.25, dur: 0.03, vol: 0.22, freq: 5000 + Math.random() * 4000, q: 4 });
  }
  tone({ freq: 900, slideTo: 180, type: 'sawtooth', dur: 0.22, vol: 0.06 });
}

// Gros impact quand on coupe des coins à l'adversaire.
export function block(power = 2) {
  if (!ensure()) return;
  tone({ freq: 120, slideTo: 38, dur: 0.5, vol: 0.55 });
  noise({ dur: 0.35, vol: 0.35, freq: 500, sweepTo: 80, q: 0.7, type: 'lowpass' });
  noise({ t: 0.02, dur: 0.25, vol: 0.2, freq: 7000, sweepTo: 2000, q: 1.5 });
  const notes = [392, 466, 554];
  notes.slice(0, Math.min(3, power)).forEach((f, i) => tone({ freq: f, type: 'square', t: 0.08 + i * 0.07, dur: 0.18, vol: 0.05 }));
}

export function bonus() {
  [784, 988, 1175, 1568, 1976].forEach((f, i) => tone({ freq: f, t: i * 0.07, dur: 0.4, vol: 0.11, type: 'triangle' }));
  for (let i = 0; i < 8; i++) noise({ t: 0.3 + i * 0.04, dur: 0.05, vol: 0.1, freq: 8000, q: 10 });
}

// Ping d'une case : petit « bip » de sonar avec son écho (plus grave quand il vient d'un autre joueur).
export function ping(remote = false) {
  const f = remote ? 988 : 1319;
  tone({ freq: f, slideTo: f * 1.06, dur: 0.18, vol: 0.14, type: 'sine', attack: 0.003 });
  tone({ freq: f * 2, dur: 0.08, vol: 0.03, type: 'sine', attack: 0.003 });
  tone({ freq: f, t: 0.13, dur: 0.22, vol: 0.05, type: 'sine', attack: 0.003 });
}

// Oscillateur avec vibrato (pour les sons comiques).
function wobble({ freq, type = 'square', t = 0, dur = 0.3, vol = 0.1, slideTo = null, lfo = 0, lfoDepth = 0, filter = null }) {
  const c = ensure(); if (!c) return;
  const t0 = c.currentTime + t;
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  let last = o;
  if (lfo) {
    const l = c.createOscillator(), lg = c.createGain();
    l.frequency.value = lfo; lg.gain.value = lfoDepth;
    l.connect(lg).connect(o.frequency);
    l.start(t0); l.stop(t0 + dur + 0.05);
  }
  if (filter) {
    const f = c.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = filter;
    last.connect(f); last = f;
  }
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
  g.gain.setValueAtTime(vol, t0 + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  last.connect(g).connect(master);
  o.start(t0); o.stop(t0 + dur + 0.05);
}

// Sons des réactions spéciales.
export const emoteSounds = {
  thumb() { // « ding-ding » satisfait
    tone({ freq: 880, dur: 0.12, vol: 0.12, type: 'triangle' });
    tone({ freq: 1319, t: 0.1, dur: 0.25, vol: 0.12, type: 'triangle' });
  },
  laugh() { // ha-ha-ha-ha qui descend
    for (let i = 0; i < 5; i++) {
      wobble({ freq: 520 - i * 35, type: 'sawtooth', t: i * 0.12, dur: 0.09, vol: 0.08, lfo: 14, lfoDepth: 20, filter: 1600 });
      noise({ t: i * 0.12, dur: 0.05, vol: 0.06, freq: 1800, q: 1 });
    }
  },
  scream() { // aaaaah qui monte
    wobble({ freq: 500, slideTo: 1100, type: 'sawtooth', dur: 0.6, vol: 0.08, lfo: 11, lfoDepth: 40, filter: 2600 });
    noise({ dur: 0.6, vol: 0.06, freq: 2500, q: 0.8 });
  },
  angry() { // grognement
    wobble({ freq: 85, slideTo: 70, type: 'sawtooth', dur: 0.5, vol: 0.2, lfo: 28, lfoDepth: 15, filter: 700 });
    noise({ dur: 0.45, vol: 0.12, freq: 400, q: 1.5, type: 'lowpass' });
  },
  fire() { // fwoosh + crépitements
    noise({ dur: 0.6, vol: 0.3, freq: 300, sweepTo: 2500, q: 0.7 });
    for (let i = 0; i < 8; i++) noise({ t: 0.2 + Math.random() * 0.5, dur: 0.02, vol: 0.25, freq: 3000 + Math.random() * 3000, q: 6 });
  },
  clap() { // applaudissements
    for (let i = 0; i < 16; i++) noise({ t: i * 0.06 + Math.random() * 0.03, dur: 0.04, vol: 0.3 + Math.random() * 0.15, freq: 1200 + Math.random() * 1200, q: 1.2 });
  },
  honk() { // klaxon de clown
    for (const t of [0, 0.22]) {
      wobble({ freq: 440, type: 'square', t, dur: 0.18, vol: 0.09, lfo: 30, lfoDepth: 25, filter: 1800 });
      wobble({ freq: 554, type: 'square', t, dur: 0.18, vol: 0.07, lfo: 30, lfoDepth: 25, filter: 1800 });
    }
  },
  rattle() { // os qui s'entrechoquent
    for (let i = 0; i < 14; i++) noise({ t: i * 0.035 + Math.random() * 0.01, dur: 0.025, vol: 0.3, freq: 1800 + Math.random() * 1500, q: 8 });
    tone({ freq: 220, slideTo: 110, type: 'triangle', t: 0.5, dur: 0.3, vol: 0.12 });
  },
  snore() { // ron… pchhh
    wobble({ freq: 70, type: 'sawtooth', dur: 0.9, vol: 0.12, lfo: 22, lfoDepth: 20, filter: 500 });
    noise({ t: 1.0, dur: 0.6, vol: 0.15, freq: 3000, sweepTo: 1200, q: 0.6 });
  },
  turtle() { // sifflet qui descend tout doucement
    wobble({ freq: 1200, slideTo: 300, type: 'sine', dur: 1.6, vol: 0.12, lfo: 6, lfoDepth: 30 });
  },
  popcorn() {
    for (let i = 0; i < 9; i++) {
      const t = Math.random() * 0.9;
      noise({ t, dur: 0.04, vol: 0.4, freq: 1200 + Math.random() * 1500, q: 3 });
      tone({ freq: 500 + Math.random() * 400, slideTo: 200, t, dur: 0.05, vol: 0.08 });
    }
  },
  party() { // corne de fête + accord
    wobble({ freq: 300, slideTo: 620, type: 'sawtooth', dur: 0.45, vol: 0.09, lfo: 18, lfoDepth: 15, filter: 2500 });
    [523, 659, 784].forEach((f, i) => tone({ freq: f, t: 0.45 + i * 0.05, dur: 0.5, vol: 0.09, type: 'triangle' }));
  },
  fart() { // prout
    wobble({ freq: 95, slideTo: 60, type: 'sawtooth', dur: 0.55, vol: 0.22, lfo: 34, lfoDepth: 35, filter: 380 });
    noise({ dur: 0.5, vol: 0.12, freq: 220, q: 1.2, type: 'lowpass' });
  },
  boom() {
    tone({ freq: 100, slideTo: 30, dur: 0.8, vol: 0.6 });
    noise({ dur: 0.9, vol: 0.45, freq: 1500, sweepTo: 60, q: 0.5, type: 'lowpass' });
    for (let i = 0; i < 6; i++) noise({ t: 0.1 + i * 0.08, dur: 0.05, vol: 0.12, freq: 4000 + Math.random() * 3000, q: 5 });
  },
  evil() { // mouhahaha
    [0, 0.17, 0.34, 0.51].forEach((t, i) => wobble({ freq: 180 - i * 12, type: 'sawtooth', t, dur: 0.14, vol: 0.1, lfo: 9, lfoDepth: 12, filter: 1200 }));
    [110, 131, 156].forEach(f => tone({ freq: f, t: 0.7, dur: 0.8, vol: 0.06, type: 'sawtooth' }));
  },
  freeze() { // brrr + cristaux de glace
    noise({ dur: 0.7, vol: 0.18, freq: 5000, q: 0.7, type: 'highpass' });
    wobble({ freq: 140, type: 'square', dur: 0.6, vol: 0.06, lfo: 32, lfoDepth: 30, filter: 900 });
    for (let i = 0; i < 6; i++) tone({ freq: 2400 + Math.random() * 1800, t: 0.15 + i * 0.09, dur: 0.25, vol: 0.05 });
  },
  puke() { // beuaaargh
    wobble({ freq: 220, slideTo: 70, type: 'sawtooth', dur: 0.8, vol: 0.14, lfo: 16, lfoDepth: 40, filter: 900 });
    noise({ t: 0.25, dur: 0.6, vol: 0.18, freq: 600, sweepTo: 200, q: 1, type: 'lowpass' });
  },
  quack() { // coin coin
    for (const t of [0, 0.22]) {
      wobble({ freq: 620, slideTo: 420, type: 'sawtooth', t, dur: 0.16, vol: 0.1, lfo: 40, lfoDepth: 30, filter: 1500 });
      noise({ t, dur: 0.1, vol: 0.08, freq: 1100, q: 3 });
    }
  },
  goat() { // mêêêêê
    wobble({ freq: 460, slideTo: 380, type: 'sawtooth', dur: 0.9, vol: 0.11, lfo: 9, lfoDepth: 45, filter: 2200 });
    wobble({ freq: 920, slideTo: 760, type: 'square', dur: 0.9, vol: 0.03, lfo: 9, lfoDepth: 80, filter: 3000 });
  },
  nerd() { // bip-boup d'ordinateur
    for (let i = 0; i < 7; i++) tone({ freq: [880, 1175, 660, 1319, 990, 1568, 784][i], type: 'square', t: i * 0.07, dur: 0.06, vol: 0.05 });
  },
  melt() { // ça fond…
    wobble({ freq: 900, slideTo: 110, type: 'triangle', dur: 1.3, vol: 0.1, lfo: 5, lfoDepth: 25 });
    for (let i = 0; i < 4; i++) tone({ freq: 1300 - i * 150, slideTo: 500, t: 0.5 + i * 0.18, dur: 0.1, vol: 0.05 });
  },
  rocket() { // compte à rebours + décollage
    [0, 0.12, 0.24].forEach(t => tone({ freq: 880, t, dur: 0.06, vol: 0.06, type: 'square' }));
    noise({ t: 0.36, dur: 1.1, vol: 0.32, freq: 150, sweepTo: 4000, q: 0.6 });
    tone({ freq: 110, slideTo: 900, t: 0.36, dur: 1.1, vol: 0.12, type: 'sawtooth' });
  },
  ghost() { // houuuuu
    wobble({ freq: 330, slideTo: 520, type: 'sine', dur: 1.4, vol: 0.12, lfo: 4, lfoDepth: 60 });
    wobble({ freq: 495, slideTo: 780, type: 'sine', t: 0.1, dur: 1.3, vol: 0.05, lfo: 4.5, lfoDepth: 80 });
  },
  angel() { // aaaah céleste
    [523, 659, 784, 1047].forEach((f, i) => wobble({ freq: f, type: 'sine', t: i * 0.05, dur: 1.2, vol: 0.06, lfo: 5, lfoDepth: 4 }));
    for (let i = 0; i < 6; i++) tone({ freq: 2093 + i * 200, t: 0.3 + i * 0.1, dur: 0.3, vol: 0.03 });
  },
};

export function click() {
  tone({ freq: 700, dur: 0.04, vol: 0.08, type: 'triangle' });
}

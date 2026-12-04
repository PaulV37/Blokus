// Réactions automatiques des IA (partagé navigateur / serveur).
// On prend une « photo » avant un coup, puis on compare après pour décider qui réagit.
import { getAnchors } from './game.js';

const pick = arr => arr[Math.floor(Math.random() * arr.length)];

export function botSnapshot(g) {
  return g.colorsInPlay.map(c => ({ c, anchors: g.out[c] ? 0 : getAnchors(g, c).length, out: g.out[c] }));
}

// Renvoie des candidats { seat, e, p } (p = probabilité d'envoyer). L'appelant ne garde que les sièges IA.
export function botReactions(g, snap, mover) {
  const res = [];
  const moverSeat = g.colorOwner[mover];
  for (const { c, anchors, out } of snap) {
    const seat = g.colorOwner[c];
    if (out) continue;
    if (g.out[c]) {
      if (g.remaining[c].length === 0) res.push({ seat, e: pick(['🎉', '😈', '🔥']), p: 0.9 });
      else {
        res.push({ seat, e: pick(['😡', '💀', '😱', '😴', '🥶', '🫠', '👻']), p: 0.7 });
        if (seat !== moverSeat) res.push({ seat: moverSeat, e: pick(['😈', '😂', '🤡', '🤓', '🐐']), p: 0.5 });
      }
      continue;
    }
    if (seat === moverSeat) continue;
    const lost = anchors - getAnchors(g, c).length;
    if (lost >= 3) {
      res.push({ seat, e: pick(['😡', '😱', '💩', '🤯', '🤮']), p: 0.45 });
      res.push({ seat: moverSeat, e: pick(['😈', '🔥', '😂', '🚀']), p: 0.35 });
    }
  }
  // De temps en temps, un petit mot sans raison.
  res.push({ seat: moverSeat, e: pick(['👍', '🍿', '😂', '🔥', '🙏', '🦆', '🐐', '🤓']), p: 0.05 });
  if (g.finished && g.scores) {
    for (const r of g.scores.ranking) {
      res.push({ seat: r.seat, e: r.rank === 1 ? pick(['🎉', '😈', '🔥']) : pick(['👏', '💀', '😡']), p: 0.8 });
    }
  }
  return res;
}

// Choisit au plus une réaction par siège IA, en respectant un délai entre deux réactions.
export function pickBotEmotes(cands, isAi, lastAt, now = Date.now(), cooldown = 5000) {
  const out = [];
  const done = new Set();
  for (const r of cands) {
    if (done.has(r.seat) || !isAi(r.seat) || Math.random() > r.p) continue;
    if (lastAt[r.seat] && now - lastAt[r.seat] < cooldown) continue;
    done.add(r.seat);
    lastAt[r.seat] = now;
    out.push({ seat: r.seat, e: r.e, delay: 500 + out.length * 700 + Math.random() * 600 });
  }
  return out;
}

// Une IA s'impatiente quand un humain réfléchit longtemps.
export const SLOW_TURN_MS = 45000;
export const slowEmote = () => pick(['🐢', '😴', '🍿']);

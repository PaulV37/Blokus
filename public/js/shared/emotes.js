// Réactions disponibles (partagé navigateur / serveur).
// fx : effet spécial côté navigateur (son + animation).
export const EMOTES = [
  { e: '👍', fx: null },
  { e: '😂', fx: null },
  { e: '😱', fx: null },
  { e: '😡', fx: null },
  { e: '🔥', fx: null },
  { e: '👏', fx: null },
  { e: '🤡', fx: 'honk' },     // klaxon de clown
  { e: '💀', fx: 'rattle' },   // os qui claquent + tremblement
  { e: '😴', fx: 'snore' },    // ronflement + pluie de 💤
  { e: '🐢', fx: 'turtle' },   // « trop lent » : la tortue traverse le plateau
  { e: '🍿', fx: 'popcorn' },  // pop pop + pluie de pop-corn
  { e: '🎉', fx: 'party' },    // corne de fête + confettis
  { e: '💩', fx: 'fart' },     // prout
  { e: '🤯', fx: 'boom' },     // explosion + plateau secoué
  { e: '😈', fx: 'evil' },     // rire diabolique
  { e: '🙏', fx: 'angel' },    // chœur céleste
];

export const EMOTE_SET = new Set(EMOTES.map(x => x.e));

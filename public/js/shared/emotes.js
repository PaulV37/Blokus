// Réactions disponibles (partagé navigateur / serveur).
// fx : son (et parfois animation) côté navigateur ; special : effet visuel marqué dans la barre.
export const EMOTES = [
  { e: '👍', fx: 'thumb' },
  { e: '😂', fx: 'laugh' },
  { e: '😱', fx: 'scream' },
  { e: '😡', fx: 'angry' },
  { e: '🔥', fx: 'fire' },
  { e: '👏', fx: 'clap' },
  { e: '🤡', fx: 'honk', special: true },     // klaxon de clown
  { e: '💀', fx: 'rattle', special: true },   // os qui claquent + tremblement
  { e: '😴', fx: 'snore', special: true },    // ronflement + pluie de 💤
  { e: '🐢', fx: 'turtle', special: true },   // « trop lent » : la tortue traverse le plateau
  { e: '🍿', fx: 'popcorn', special: true },  // pop pop + pluie de pop-corn
  { e: '🎉', fx: 'party', special: true },    // corne de fête + confettis
  { e: '💩', fx: 'fart', special: true },     // prout
  { e: '🤯', fx: 'boom', special: true },     // explosion + plateau secoué
  { e: '😈', fx: 'evil', special: true },     // rire diabolique
  { e: '🙏', fx: 'angel', special: true },    // chœur céleste
];

export const EMOTE_SET = new Set(EMOTES.map(x => x.e));

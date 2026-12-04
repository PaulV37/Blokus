# Blokus entre amis

Blokus jouable dans le navigateur, sur ordinateur comme sur téléphone.

- **2 à 4 joueurs** (à 2, au choix : duel bleu contre rouge depuis des coins opposés avec deux jeux de 21 pièces chacun, ou deux couleurs chacun ; à 3, le vert n'est pas joué).
- **En ligne** : on crée une partie, on partage le code ou le lien, les amis rejoignent.
- **IA** : chaque place libre peut être donnée à une IA (facile, moyen, difficile). Un joueur déconnecté peut être remplacé par une IA en cours de partie.
- **Sur un seul appareil** : jeu à tour de rôle et/ou contre des IA, sans serveur.
- Pièces animées (chute, rebond, particules), sons synthétisés à la volée, vibrations sur mobile, émoticônes en ligne.

## Lancer en local

Prérequis : [Node.js](https://nodejs.org) 18 ou plus.

```bash
npm install
npm start
```

Puis ouvrir <http://localhost:3000>. Pour jouer depuis un téléphone sur le même Wi-Fi : `http://<IP-du-PC>:3000`.

Tests des règles et de l'IA :

```bash
npm test
```

## Mettre en ligne gratuitement (Render)

1. Pousser ce dépôt sur GitHub.
2. Sur <https://render.com>, choisir **New → Blueprint** et sélectionner le dépôt : le fichier `render.yaml` configure tout (offre gratuite).
3. Partager l'adresse `https://<nom>.onrender.com`.

Sur l'offre gratuite, le serveur s'endort après 15 minutes sans visite : le premier chargement peut prendre environ 30 secondes.

## Organisation du code

| Fichier | Rôle |
|---|---|
| `server.js` | Serveur HTTP + WebSocket : salons, sièges, validation des coups, IA côté serveur |
| `public/js/shared/pieces.js` | Les 21 pièces, couleurs, coins de départ, rotations |
| `public/js/shared/game.js` | Règles : placement, coups légaux, passage de tour, score |
| `public/js/shared/ai.js` | IA à trois niveaux |
| `public/js/board.js` | Rendu du plateau sur canvas et animations |
| `public/js/audio.js` | Effets sonores WebAudio |
| `public/js/app.js` | Interface, contrôles souris/tactile, réseau |

## Commandes

- **Ordinateur** : choisir une pièce, survoler le plateau, cliquer pour poser. Molette, clic droit ou `R` pour tourner, `F` pour retourner, flèches + `Entrée` au clavier, `Échap` pour annuler.
- **Téléphone** : choisir une pièce (elle se place toute seule sur un emplacement valide), la faire glisser du doigt, tourner/retourner avec les boutons, puis **✔ Poser**.

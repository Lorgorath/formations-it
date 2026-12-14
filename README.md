# Formations IT

Application e-learning installable sur téléphone : 15 parcours pour s'acculturer aux métiers de l'informatique (cloud, réseaux, identités, RGPD, ISO 27001, IA, cybersécurité, ITIL, support, agilité, gestion de projet, données, frontend, backend, DevOps) et un glossaire de 245 termes, avec XP, niveaux, badges, série de jours et un quiz éclair.

- Ouvrir le site publié par GitHub Pages, puis « Ajouter à l'écran d'accueil » (iPhone : bouton Partager dans Safari ; Android : menu ⋮ de Chrome, « Installer l'application »).
- Une fois ouverte une première fois, l'application fonctionne sans réseau. La progression est gardée sur le téléphone.

Contenus pédagogiques de sensibilisation, sourcés dans chaque module.

## Veille IA (onglet « Veille »)

Un robot (`.github/workflows/veille.yml`, GitHub Actions) tourne toutes les heures :

- une fois par jour, à partir de 6 h (heure de Paris), il lit les flux RSS officiels de 15 revues scientifiques
  (`scripts/actus.mjs`) et met à jour `actus.json` (45 jours d'articles) ;
- s'il y a des nouveautés, il republie le site ;
- si le push est configuré, il envoie les notifications à l'heure choisie dans l'appli (`scripts/push.mjs`,
  règles communes dans `veille-regles.js`).

Notifications push : secrets du dépôt `VAPID_PUBLIC`, `VAPID_PRIVATE` (clés du serveur) et `ABONNEMENT_PUSH`
(le code copié depuis l'appli, onglet Veille → Notifications → « Par le robot GitHub »).
Relancer le robot à la main : onglet Actions → « Veille IA et site » → Run workflow.

## Application Android (.apk)

`android/` = petite application Android qui affiche le site en plein écran (hors ligne après le premier lancement,
liens externes dans le navigateur) et envoie les notifications de la veille IA toute seule (`VeilleJob`, toutes les heures,
mêmes règles que `veille-regles.js`). Fabriquée par `.github/workflows/apk.yml` (à chaque changement de `android/`, ou à la main),
essayée sur un téléphone virtuel (captures dans les « artifacts » du robot), publiée ici :
https://github.com/Lorgorath/formations-it/releases/latest/download/formations-it.apk

La clé de signature est créée par le robot et gardée dans le cache des Actions (jamais dans le dépôt) ; le robot horaire
de la veille la garde active. Si elle disparaissait, la nouvelle APK ne pourrait pas remplacer l'ancienne : il faudrait
désinstaller puis réinstaller (copier sa progression avant, page « Installer sur mon téléphone »).

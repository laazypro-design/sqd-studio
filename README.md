# SQD STUDIO

**Ton espace de création musicale dans le navigateur.**

SQD STUDIO est un studio audio web en développement, construit avec React, TypeScript, Vite et les Web Audio APIs.

## Fonctions présentes dans la branche V1.1
- Import de fichiers audio pris en charge par le navigateur.
- Enregistrement micro via MediaRecorder, avec placement de la prise à la position de timeline sélectionnée.
- Lecture des pistes alignée sur leur position de timeline.
- Navigation dans la timeline par clic et déplacement de la tête de lecture; zoom temporel.
- Décalage des clips par glisser-déposer et commandes de décalage fin.
- Contrôles de volume par piste, master, mute et solo.
- Projets multiples locaux : création, renommage, ouverture, duplication et suppression.
- Sauvegarde automatique des projets et des blobs audio dans IndexedDB.
- Export du mixage en WAV PCM stéréo via OfflineAudioContext.
- Import de beats depuis des fichiers audio fournis par l'utilisateur.

## Démarrer en local

```bash
npm install
npm run dev
```

Build de production :

```bash
npm run typecheck
npm run build
npm run preview
```

## Stockage et confidentialité — limite actuelle

La V1.1 utilise IndexedDB dans le navigateur. Les projets sont conservés sur le même navigateur et le même appareil. Ils ne sont pas synchronisés dans le cloud, ne sont pas associés à une identité utilisateur et peuvent être effacés par l'utilisateur ou le navigateur.

**Il n'y a pas encore d'inscription, de connexion, de réinitialisation de mot de passe ni de contrôle d'accès serveur.** Ne stockez pas de données sensibles dans SQD STUDIO avant l'intégration et les tests d'un backend d'authentification et de stockage privé (par exemple Supabase Auth + PostgreSQL RLS + Storage policies).

## YouTube et droits audio

Le champ YouTube sert uniquement à saisir une référence. SQD STUDIO ne télécharge ni n'extrait l'audio d'une vidéo YouTube. Pour importer un beat, demandez un fichier au producteur ou utilisez une source qui autorise explicitement le téléchargement et la réutilisation, puis importez le fichier MP3/WAV.

## Limites fonctionnelles connues

- L'enregistrement utilise MediaRecorder puis place le clip au temps de départ sélectionné; l'horloge d'enregistrement n'est pas encore pilotée par une horloge audio partagée. Monitoring temps réel, pause/reprise et sélection d'entrée restent à faire.
- Les clips sont encore un seul bloc par piste : découpe non destructive, sélection de plage, duplication de clip et déplacement avec aimantation restent à faire.
- Undo/Redo, effets audio, automation, plugins, export MP3 et collaboration temps réel restent à faire.
- Le mixage WAV est rendu localement dans le navigateur et dépend des formats audio décodables par celui-ci. Les très longs projets peuvent dépasser la mémoire disponible.
- La persistance IndexedDB est locale à l'appareil; aucune sauvegarde cloud ni restauration multi-appareils.

## Déploiement GitHub Pages

Le workflow `.github/workflows/deploy.yml` construit et publie le site lors d'un push sur `main`.

Dans GitHub : **Settings → Pages → Build and deployment → Source → GitHub Actions**.

URL : https://laazypro-design.github.io/sqd-studio/

## Sécurité

Ne jamais committer de clés API, secrets ou fichiers `.env`. Les futures intégrations privées doivent passer par un backend et des règles d'autorisation vérifiées côté serveur.

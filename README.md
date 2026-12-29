# SQD STUDIO

**Ton espace de création musicale dans le navigateur.**

SQD STUDIO est un studio audio web en cours de construction. Cette V1 pose les fondations visuelles et les premières fonctions audio.

## V1 — disponible
- Interface studio responsive, thème sombre violet/orange.
- Import de fichiers audio pris en charge par le navigateur.
- Enregistrement depuis le microphone via MediaRecorder.
- Lecture et pause des pistes importées.
- Contrôle du volume général et mute par piste.
- Vue Pistes et première vue Mixeur.
- Déploiement automatisé GitHub Pages sur la branche `main`.

## Démarrer en local

```bash
npm install
npm run dev
```

Créer un build de production :

```bash
npm run build
npm run preview
```

## Déploiement GitHub Pages

Le workflow `.github/workflows/deploy.yml` construit et publie le site lors d'un push sur `main`.

Dans GitHub : **Settings → Pages → Build and deployment → Source → GitHub Actions**.

URL attendue : https://laazypro-design.github.io/sqd-studio/

## Limites connues de cette V1
- Le mixage multipiste synchronisé et l'export WAV/MP3 sont encore à construire.
- Le bouton Exporter télécharge le fichier source lorsqu'une seule piste est présente.
- Les effets, l'autotune, la collaboration en temps réel, les projets cloud et l'assistant IA ne sont pas encore connectés.
- Les pistes restent dans la session du navigateur : aucun compte ni stockage cloud n'est encore configuré.

## Stack
React · TypeScript · Vite · Web Media APIs · Lucide

## Sécurité
Ne jamais committer de clés API, secrets ou fichiers `.env`. Les intégrations privées devront passer par un backend.

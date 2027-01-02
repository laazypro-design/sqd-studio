# SQD Crate — extension Chrome

## Installation
1. Télécharge l'artefact **sqd-crate-extension** depuis le workflow GitHub Actions.
2. Décompresse le fichier ZIP.
3. Ouvre `chrome://extensions`, active le **Mode développeur**.
4. Clique **Charger l'extension non empaquetée** et sélectionne le dossier `sqd-crate`.
5. Ouvre YouTube, clique sur l'icône SQD Crate, puis connecte-toi avec ton compte SQD Studio.

## Fonctionnement
L'extension lit les métadonnées publiques de la page YouTube active et sauvegarde uniquement le lien, l'identifiant vidéo, le titre, la chaîne, la miniature, les tags et les notes. Elle ne télécharge ni n'extrait l'audio.

La session Supabase est conservée dans le stockage local privé de Chrome. Elle utilise le même e-mail et mot de passe que SQD Studio. Chaque requête est contrôlée par les politiques RLS de `prod_library`.

La clé publishable Supabase est publique par conception et n'accorde aucun accès sans authentification et politiques RLS. Ne jamais placer une clé `service_role` dans cette extension.

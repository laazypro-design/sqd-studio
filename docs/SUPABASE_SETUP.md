# Supabase — préparation du backend privé SQD STUDIO

Cette migration prépare le modèle serveur, mais **ne connecte pas encore l'application à Supabase**. Tant que l'authentification et le client serveur ne sont pas intégrés, l'application reste en stockage IndexedDB local.

## Ce que crée la migration

- `profiles` : profil lié à `auth.users`.
- `projects` : projets appartenant à un utilisateur, avec BPM et état de timeline JSON.
- `project_assets` : métadonnées des fichiers liés à un projet.
- Bucket Storage privé `project-audio` avec limite par objet de 500 MiB.
- RLS sur les trois tables.
- Policies Storage qui imposent le chemin `<user_id>/<project_id>/<filename>` et vérifient que le projet appartient à l'utilisateur authentifié.

## Appliquer sur ton projet Supabase

1. Crée un projet dans Supabase et conserve son URL et sa clé publishable/anon.
2. Installe la Supabase CLI et authentifie-toi.
3. Depuis la racine du dépôt, lie ton projet :

```bash
supabase login
supabase link --project-ref TON_PROJECT_REF
supabase db push
```

4. Dans Supabase Dashboard → Authentication → URL Configuration, configure l'URL de production et les URLs locales de redirection.
5. Active la confirmation d'adresse e-mail et configure SMTP avant d'ouvrir l'inscription au public.

## Tests de sécurité à exécuter avant lancement

Créer deux utilisateurs de test A et B. Avec A, créer un projet et téléverser un objet vers `A/project-id/audio.wav`. Avec B, vérifier que les opérations SELECT, UPDATE et DELETE sur le projet de A retournent zéro ligne / refus et que la lecture, l'upload et la suppression du fichier de A sont refusés. Répéter en changeant les UUID dans les requêtes. Vérifier également qu'un utilisateur anonyme n'accède à aucune table ni au bucket.

Ne jamais utiliser la clé `service_role` dans le navigateur. Les opérations du client doivent utiliser la session utilisateur et les policies RLS.

## Prochaine intégration applicative requise

- Ajouter `@supabase/supabase-js` et un client utilisant `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`.
- Créer les pages inscription, connexion, déconnexion et récupération de mot de passe.
- Protéger les routes privées et écouter les changements de session.
- Remplacer progressivement IndexedDB par les tables `projects` et `project_assets`, tout en gardant un mode hors-ligne explicite.
- Téléverser les blobs vers le bucket privé en utilisant les chemins imposés.
- Créer des URLs signées courtes uniquement après vérification de session.
- Ajouter des tests d'intégration automatisés pour prouver l'isolation A/B.

La migration seule ne rend pas les comptes actifs et ne constitue pas une preuve de sécurité en production.

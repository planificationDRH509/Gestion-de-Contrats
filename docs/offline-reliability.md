# Fiabilité du mode hors ligne

## Garanties mises en place

- Les modifications métier et leur file d'envoi sont confirmées après une transaction IndexedDB. Les erreurs de stockage remontent à l'appelant ; une sauvegarde qui échoue n'est pas annoncée comme réussie.
- La migration du cache historique conserve l'ancien stockage jusqu'à la confirmation de la nouvelle copie. Les anciens lots de modifications sont séparés par contrat pour permettre une résolution individuelle.
- Les valeurs du cache principal et du cache React Query sont chiffrées avec AES-GCM et une clé d'appareil non exportable. Les clés des enregistrements et métadonnées de stockage restent locales au navigateur. Ce mécanisme ne protège pas contre du code malveillant exécuté dans l'origine ou l'accès à une session navigateur déjà ouverte.
- Les écritures portent uniquement sur les enregistrements modifiés. Une comparaison atomique des versions protège les écritures concurrentes ; des changements divergents sont refusés. BroadcastChannel actualise les copies des autres onglets, et Web Locks sérialise les envois réseau lorsque disponible.
- Les contrats et dossiers comparent les champs locaux à leur version d'origine. Les modifications indépendantes du serveur sont conservées. Les conflits de champs des contrats, de leur état et des dossiers liés peuvent être résolus depuis l'indicateur existant.
- Les tâches disposent d'une clé locale indépendante du jeton de connexion. Les sessions renouvelées migrent les anciens caches et la déconnexion conserve les opérations en attente. Un cache indéchiffrable n'est jamais remplacé silencieusement.
- Après 15 minutes d'inactivité, le déverrouillage vérifie d'abord l'empreinte locale du mot de passe, même avec Internet, et conserve le jeton de session existant. Le serveur intervient si cette vérification locale n'est pas disponible. La limite d'essais, les suspensions connues et les contrôles de compte en arrière-plan restent actifs.
- Les opérations de tâches envoyées sont immuables. Les modifications faites pendant l'envoi restent dans la file. Le serveur conserve un reçu par opération pour empêcher les doublons après une réponse perdue.
- La synchronisation des tâches fonctionne aussi lorsque leur page n'est pas ouverte. L'historique des impressions est mis en attente et envoyé avec un identifiant stable.
- « Disponible hors ligne » nécessite un premier téléchargement complet. Avec la migration de synchronisation incrémentale, les vérifications suivantes récupèrent uniquement les changements, y compris les suppressions et les relations. Le bouton « Actualiser maintenant » lance immédiatement cette vérification. Une copie incomplète ou une révision incompatible nécessite un nouveau téléchargement complet.
- Les requêtes Supabase ont un délai maximal de 15 secondes ; les erreurs de programmation ne sont plus toutes assimilées à une panne réseau.

## Import et synchronisation incrémentale

Après le premier téléchargement, la vérification des NIF, des NINU et des contrats du même exercice utilise la base locale, même en ligne. L’application enregistre jusqu’à 200 créations simples par transaction locale et envoie jusqu’à 50 paires fiche-contrat par requête. Si la validation locale échoue, elle réduit les groupes à 50 avant de traiter les lignes problématiques individuellement. Le journal précède l’enregistrement local et chaque ligne conserve son identifiant de reprise et son historique d’annulation. Les arbitrages de doublons restent individuels.

La migration `20261212041251_offline_import_batches_and_changes.sql` active les envois groupés et les téléchargements incrémentaux. Sur un serveur sans cette migration, le client utilise les envois individuels et la vérification de révision précédente. Après activation, la première synchronisation initialise le nouveau repère par un téléchargement complet.

Le serveur confirme les créations dans l’ordre et s’arrête avant la première exception. Le traitement individuel reprend à cette ligne. En cas de coupure, les opérations non confirmées restent en attente. Pour les téléchargements, l’application récupère toutes les pages avant de faire avancer la révision locale. Les lots concernés et les catégories de suggestions modifiées sont relus séparément.

Les tests `src/data/supabase/importBatches.test.ts` et `supabase/tests/offline_import_batches_and_changes.sql` couvrent les deux protocoles et la reprise. Le test SQL s’exécute dans une transaction annulée à la fin.

## Sauvegarde sur ordinateur

Sur ordinateur, ouvrez l’état de synchronisation, puis **Sauvegarde sur ordinateur**. Cliquez sur **Générer ma clé** et conservez la clé dans un gestionnaire de mots de passe indépendant de ce navigateur. Sans cette clé, le fichier est illisible après effacement du navigateur. La clé ne donne aucun droit de connexion.

Dans Chrome ou Edge, choisissez **Activer la sauvegarde automatique** et autorisez l’écriture dans un dossier privé. L’application ouverte regroupe les modifications enregistrées, chiffre la copie sur l’appareil et vérifie sa relecture avant de faire tourner les trois dernières versions valides de ce compte et de cette installation. La date dans le menu indique la dernière écriture vérifiée. Si l’accès est interrompu, utilisez **Réautoriser et sauvegarder**. Choisissez **Sauvegarder maintenant** avant d’effacer volontairement le navigateur. Un arrêt brutal, le refus d’accès, un disque plein ou une copie de plus de 256 Mio peuvent laisser des modifications plus récentes que la dernière copie.

**Télécharger une copie** permet aussi de garder un fichier indépendant de cette rotation. Sur Safari et Firefox, utilisez ce téléchargement manuel. L’écriture des fichiers ne consomme pas de trafic Supabase.

Les copies contiennent les données disponibles sur cet appareil dans l’espace du compte, notamment les dossiers, contrats, fiches, lots, étiquettes et impressions, les données privées du compte, les imports enregistrés, les restrictions et les opérations en attente. Les formulaires non enregistrés, mots de passe et jetons de session sont exclus.

Après effacement complet, reconnectez-vous au même compte dès que le service est disponible. Dans le même menu, choisissez **Restaurer**, sélectionnez le dernier fichier `.contribution`, entrez sa clé et confirmez. Conservez le fichier jusqu’à la fin de la synchronisation. Si un conflit est signalé, gardez les deux copies. Les opérations gardent leurs identifiants pour la reprise. Le navigateur mémorise la dernière version restaurée de chaque série pour prévenir une réimportation. Après effacement, générez et conservez la nouvelle clé et autorisez à nouveau le dossier pour les futures copies.

## Limites conservées

Le premier chargement, une nouvelle connexion, les changements de mot de passe et certaines fonctions d'administration exigent Internet. Le navigateur doit rester ouvert pour synchroniser. Les mises à jour des autres appareils ne sont connues qu'après connexion. Effacer le profil ou les données du navigateur efface aussi les opérations non synchronisées et les clés : le cache ne remplace pas une sauvegarde.

Une opération sur une liste scellée, une identité incompatible ou un compte dont les droits ont changé peut toujours nécessiter une correction métier. Les changements refusés restent conservés. Les anciens caches privés dont le jeton a déjà été perdu avant cette mise à jour ne peuvent pas être déchiffrés rétroactivement.

## Vérification

- `npm test` : stockage transactionnel, saturation, conflits entre contextes, fusion de champs, reprise, confidentialité et sessions.
- `npm run build` : TypeScript, bundle et précache PWA.
- `npm run test:browser` : Chrome installé ; migration réelle de 5 207 enregistrements, deux contextes simultanés, rotation de session et rechargement de la PWA avec le réseau désactivé. Les profils et données utilisés sont isolés.
- `supabase/tests/offline_tasks.sql` et `supabase/tests/offline_workspace_revision.sql` : tests serveur avec données temporaires et `ROLLBACK`.

Migrations : `20260926134411_harden_offline_sync.sql` et `20260926135601_offline_workspace_revision.sql`. Les deux migrations ont été appliquées au projet configuré et leurs tests SQL ont réussi le 26 septembre 2026. Les fonctions publiques utilisent un wrapper invoker, des fonctions privées et les sessions opaques existantes de l'application. Les reçus ne sont pas accessibles directement aux rôles API.

## Constat serveur distinct

Le contrôle Supabase a signalé neuf tables existantes sans RLS, dont `app_users`, `identification` et `contrat`. Ce problème préexistait aux migrations ci-dessus. Le corriger exige d'adapter les accès directs et l'authentification historique de l'application ; activer RLS sans cette adaptation couperait les accès actuels. Il n'est pas corrigé par le chiffrement du cache.

Référence : https://supabase.com/docs/guides/database/database-linter?lint=0013_rls_disabled_in_public


## Lecture et écriture locales prioritaires

Les contrats actifs (recherche, filtres, pagination et sélection multiple), identités, dossiers et étiquettes sont lus dans le dernier instantané complet, y compris en ligne. Un résultat vide reste un résultat local valide. Le premier chargement sans instantané et les fiches absentes du cache peuvent encore interroger le serveur. Les listes utilisent leur cache dédié.

Les créations et modifications courantes, imports, changements d’état/durée/dossier, suppressions récupérables, étiquettes, tâches et épingles sont enregistrés localement avant toute synchronisation. La réponse attend la persistance locale, pas le réseau. Les tâches déchiffrées et les référentiels en cache s’affichent pendant leur actualisation distante.

Lorsque la page est visible et que l’appareil est en ligne, l’application vérifie les changements toutes les 30 minutes. Le retour dans un onglet ne déclenche la lecture que si elle est due. La reconnexion et l’action « Actualiser maintenant » dans l’état de synchronisation permettent de vérifier les changements sans attendre. Les modifications locales restent envoyées dès que possible. Les contrôles de sécurité des comptes conservent leur fréquence.

Les modifications indépendantes d’une même fiche, d’un contrat ou d’un dossier sont fusionnées en comparant chaque champ à sa valeur d’origine. Pour un même champ, la modification la plus récente l’emporte et le serveur garde sa valeur à égalité. Les changements de NIF ambigus nécessitent une résolution explicite. Le compteur inclut les opérations de l’espace, les tâches privées, les rapports d’import et les restrictions. Les données privées restent dans leur stockage distinct.

Restent tributaires du serveur : première connexion, administration des comptes, premier chargement des données absentes du cache, pièces jointes et suppression définitive. Aucun nouveau libellé n’est ajouté dans l’interface.


## Référentiels, exports et corbeille

Les adresses, postes, institutions, prépositions, grilles salariales et ministres acceptent des modifications persistées dans la file locale en mode Supabase. Les vues projettent les opérations en attente sur le dernier instantané serveur ; une actualisation ou un redémarrage ne doit pas annuler une modification locale. Les caches de suggestions sont séparés par espace de travail. Le cache historique est conservé et attribué une seule fois à l'espace actif lors de la migration.

Les exports utilisent les références déjà disponibles ; seule une référence jamais téléchargée peut encore nécessiter le réseau. L'apprentissage des suggestions ne retarde plus la sauvegarde d'une ligne. La synchronisation des contrats inclut désormais la corbeille, qui est ensuite consultée localement.

La migration `20261013024743_offline_reference_changes.sql`, appliquée au projet Supabase configuré le 13 octobre 2026 et vérifiée avec des tests SQL annulés par `ROLLBACK`, ajoute une synchronisation atomique avec reçus par compte et opération, vérification des droits et contrôle des versions. Une réponse perdue peut être rejouée sans appliquer deux fois une modification. Les conflits restent conservés dans la file avec l'erreur visible par l'indicateur existant. Les pièces jointes ne sont ni téléchargées automatiquement ni ajoutées à cette file.

Vérifications ciblées : `references.localFirst.test.tsx`, exports des listes, parité des instantanés et `supabase/tests/offline_references.sql` (transactions annulées après les tests).


### Reprise des contrats à corriger

Les rejets de saisie et les conflits de contrats ou de fiches d’identification sont persistés dans la file locale. Dans « Nouveaux contrats », les contrats concernés apparaissent une seule fois dans la zone de saisie, avant « Contrats récents », indépendamment de sa pagination ou de son repli. Les nouvelles lignes et les brouillons restent intacts. La sélection respecte l’espace et l’auteur de la modification (y compris lorsqu’il corrige un contrat créé par un collègue).

La correction remplace l’opération rejetée à sa position initiale avec un nouvel identifiant de file, mais conserve l’UUID du contrat et sa version serveur de départ. Les réponses d’anciennes requêtes ne peuvent donc pas supprimer une correction plus récente. Une création déjà reçue par le serveur est corrigée sur le même UUID, avec contrôle des conflits. Les lignes restent présentes jusqu’à confirmation serveur, et au-delà si une nouvelle saisie non enregistrée est en cours. Les conflits proposent les valeurs appareil/serveur depuis l’indicateur existant.

Les coupures réseau, délais dépassés, HTTP 408/429/5xx et erreurs transitoires PostgreSQL restent en reprise automatique. Ils ne produisent pas de nouvelle ligne de correction. Les erreurs de session, de droits ou de références partagées restent dans leur circuit de synchronisation. Les pièces jointes restent exclusivement en ligne.

## Mode de secours Supabase

Une réponse HTTP 402 suspend les appels au projet et active l’état « Hors ligne » existant. Le navigateur conserve l’échéance de la prochaine vérification entre les onglets et les réouvertures. Tant que la restriction persiste, le contrôle de compte vérifie la disponibilité toutes les 30 minutes environ. « Actualiser maintenant » permet de lancer cette vérification plus tôt si l’appareil est connecté. Une nouvelle connexion volontaire reste possible dès que Supabase répond. Les suspensions de compte en attente restent prioritaires.

La reprise des envois exige une session déverrouillée. Avant de renvoyer les opérations de l’espace, le navigateur relit la file persistée et en conserve une copie chiffrée dans IndexedDB. Il vérifie cette copie avant le premier envoi. Si cette étape échoue, la file reste en attente. Une autre interruption conserve les identifiants et les modifications non confirmées. Les écritures locales gardent leur ordre, les téléchargements reprennent depuis la dernière révision complète et les règles de fusion habituelles s’appliquent.

La copie technique contient la dernière file de travail non vide au moment de la reprise. Elle se lit avec `readRecoveryCheckpoint(origin)` sur le même profil et ne doit jamais être renvoyée en bloc. Elle peut inclure des opérations déjà confirmées. Les tâches privées, les rapports et les restrictions gardent leurs stockages et mécanismes de reprise distincts. Effacer les données du site détruit aussi la copie locale et sa clé.

### Se reconnecter pendant une coupure

Lors d’une déconnexion sans réseau ou sous restriction HTTP 402, le navigateur ferme l’accès dans les onglets ouverts. Si le mot de passe a déjà été vérifié sur cet appareil et que le stockage est disponible, il conserve une seule session chiffrée avec son vérificateur local. Le dernier utilisateur peut saisir son identifiant et son mot de passe dans le formulaire habituel sur le même navigateur. Les huit tentatives et les suspensions restent applicables. La reconnexion locale conserve les opérations en attente et la pause des échanges avec Supabase.

Une déconnexion en ligne qui révoque la session, un refus d’accès du serveur pour ce compte ou la connexion d’un autre utilisateur suppriment cette possibilité. Le bouton « Verrouiller la session » demande le mot de passe sans quitter le compte, y compris après rechargement.

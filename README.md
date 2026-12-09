# GTV-MEDIA-SALES-V02

## Pages de l’application

- **Espace Ventes (`/ventes`)** : tableau de bord commercial, devis, bons de commande, factures, avoirs, clients et catalogue des prestations. Les rôles **ADMIN** et **COMMERCIAL** créent, modifient et valident; le rôle **VIEWER** consulte en lecture seule.
- **Admin** : espace Ventes, Demandes de devis, Facturation interne et Paramétrage (documents et taxes; utilisateurs : créer, activer/désactiver et changer le mot de passe).
- **Commercial** : espace Ventes, Demandes de devis, Messagerie et Facturation interne.
- **Client** : Dashboard, création de devis, consultation des commandes/factures/avoirs, modification du mot de passe et consultation des catalogues et tarifs.
- **Direction (`VIEWER`)** : espace Ventes en lecture seule, Demandes de devis, Facturation interne et tableau de bord de direction.

Les listes et tableaux de bord concernés proposent l’export Excel `.xlsx` et PDF par impression. La création d’une demande de devis client reste accessible via `/campagne`; cette page et sa confirmation sont des étapes du parcours Devis, pas des rubriques de navigation supplémentaires. Pour un visiteur, le parcours campagne suit cinq étapes : découvrir et choisir les formats, décrire la campagne, vérifier le récapitulatif, vérifier l’adresse e-mail, puis transmettre la demande. Un client connecté à son espace suit quatre étapes, sans nouvelle vérification d’e-mail : choisir les formats, décrire la campagne, vérifier, puis transmettre la demande.

Les rôles **ADMIN** et **COMMERCIAL** peuvent générer un devis depuis une demande client, créer un bon de commande depuis un devis accepté (avec la référence du bon client), créer une facture depuis un devis accepté, créer un avoir depuis une facture émise et créer une fiche client. La page Demandes de devis (`/devis`) affiche le pipeline historique des demandes et permet leur traitement sans étapes de prospection ou de négociation; le cycle de vente chiffré se déroule dans l’espace `/ventes`. La création d’une fiche client demande le nom et l’e-mail du contact principal et lie cette fiche à un annonceur/contact utilisable par le portail. Le client ouvre `/espace-client`, saisit cette adresse et reçoit un code à usage unique; il peut ensuite définir son mot de passe dans son interface. Les anciennes fiches sans contact doivent être complétées par **ADMIN**. La modification et l’activation/désactivation des fiches clients restent réservées à **ADMIN**.

La restructuration retire les pages et liens hors de cette fiche sans supprimer les API, migrations ni données existantes. Les sections techniques suivantes documentent des services serveur conservés; elles ne signifient pas que des écrans correspondants sont accessibles dans l’application.

## Espace d’administration

La route `/admin` est réservée au rôle `ADMIN`. Elle regroupe le tableau de bord, les clients, les catalogues et tarifs, ainsi que le paramétrage des documents, taxes et utilisateurs. Plusieurs grilles tarifaires peuvent être publiées simultanément. Les rôles et mots de passe peuvent être administrés sans révéler les mots de passe stockés. La désactivation d’un compte prend effet sur les requêtes suivantes et aucun changement de rôle ne peut supprimer le dernier administrateur actif.

Appliquer les migrations dans l’ordre : `001` à `026` (la migration `012_quote_pdf_commercial_pipeline.sql` précède `013_audience_campaign_portal_notifications.sql`; la migration `026_client_direct_messages.sql` ajoute la messagerie directe par annonceur). La migration `005` garantit l’unicité des adresses e-mail sans distinction de casse et des lignes tarifaires sans support associé. La migration `006` ajoute l’état actif/inactif des clients. La migration `007` permet de révoquer les sessions existantes après une réinitialisation de mot de passe. La migration `008` ajoute les actions de suivi et rappels des projets. La migration `009` permet de publier plusieurs grilles tarifaires tout en désignant une grille par défaut pour les projets internes. La migration `014_quote_created_at.sql` ajoute l’horodatage des devis utilisé par le portail et le pipeline. La migration `015_auth_login_attempts.sql` stocke les compteurs partagés de limitation des connexions. La migration `016_orders_credit_notes_settings.sql` ajoute les bons de commande, les avoirs, les paramètres documentaires, les identifiants client par mot de passe et la limitation de leurs tentatives de connexion. La migration `017_css_tax_and_document_snapshots.sql` ajoute le taux et le montant CSS, initialise son réglage à 1 % et conserve à 0 % les nouveaux champs CSS des documents historiques. La migration `018_client_portal_access.sql` relie les fiches client à leur annonceur et à leur contact principal pour permettre la connexion au portail. La migration `019_format_images.sql` permet à l’administration de stocker et remplacer les visuels JPEG, PNG et WebP des formats du catalogue. La migration `020_sales_workspace.sql` ajoute le domaine Ventes complet (clients, catalogue, documents, encaissements, événements, numérotation et triggers d’intégrité). La migration `021_sales_client_contact_view.sql` expose le contact principal du client pour préremplir et figer le destinataire des documents.

La TVA reste configurable selon le paramétrage existant; la CSS est configurable et initialisée à 1 %. Les deux taux sont enregistrés sur chaque nouveau devis, puis recopiés sur le bon de commande et la facture; les avoirs utilisent les mêmes taux que la facture d’origine. Les taux des documents historiques ne sont pas recalculés. L’administrateur doit vérifier et configurer le taux de TVA applicable dans **Paramétrage · Documents et taxe**. Les factures et bons de commande disposent d’un PDF individuel avec lignes, taxes, totaux, coordonnées disponibles et filigrane « BROUILLON » tant que le document n’est pas finalisé.

## Module Ventes (devis, commandes, factures, avoirs)

L’espace `/ventes` reprend le cycle de vente complet de l’application GTV Gestion. Il s’appuie sur l’annonceur existant comme fiche client unique et conserve les documents historiques (devis du portail, commandes et factures des migrations `016`/`017`) sans les modifier.

- **Clients** : code automatique `CLI-000001`, coordonnées, NIF/RCCM, contact principal et archivage réversible. Le contact principal est recopié sur le document au moment de sa création.
- **Catalogue** : prestations codifiées (spot, parrainage, production, location, forfait…) avec prix unitaire HT, unité et état actif. Le bouton **Importer les grilles médias** convertit les lignes des grilles tarifaires actives en prestations, sans écraser les codes existants.
- **Documents** : `DEVIS`, `BON_COMMANDE`, `FACTURE`, `AVOIR`. Un brouillon reste librement modifiable; la validation attribue un numéro définitif (`DEV-2026-000001`, `BC-…`, `FAC-…`, `AV-…`) et fige les lignes.
- **Calculs** : total de ligne = quantité × prix × (1 − remise ligne); total brut; remise globale; net; commission d’agence; HT; TVA et CSS calculées séparément sur le HT; TTC. Le serveur recalcule tous les montants : le navigateur n’affiche qu’un aperçu.
- **Cycle de vie** : devis → bon de commande ou facture; bon de commande → facture; facture → avoir. Un avoir doit référencer une facture validée et ne peut dépasser son solde non crédité. Un encaissement ne peut dépasser le reste dû. Ces règles sont vérifiées par des triggers PostgreSQL (`P0001`) en plus du contrôle applicatif.
- **Encaissements** : virement, chèque, espèces, mobile money, compensation ou autre. Le solde et le statut affiché (à encaisser, partiel, payé, en retard) sont calculés par la vue `v_sales_document_balance`.
- **Documents liés et historique** : chaque conversion, validation, changement de statut ou encaissement est journalisé dans `sales_document_event`.
- **PDF** : chaque document dispose d’un PDF A4 autonome (lignes, remises, commission, TVA/CSS, montant en toutes lettres, coordonnées bancaires et filigrane pour les brouillons), généré côté serveur sans dépendance externe.

Les préfixes, la raison sociale, le NIF/RCCM, la banque, les conditions de règlement, le signataire, la validité des devis, le délai de paiement et les taux TVA/CSS par défaut sont modifiables dans **Catalogue → Paramètres documents** (réservé à `ADMIN`). Les réglages sont stockés dans la table `setting` (`sales_*`, `business_*`).

Pour remplir une base locale de démonstration avec des clients, projets et demandes fictifs, exécuter `db/seeds/002_admin_demo_workflow.sql` après les migrations et le seed `001_demo_fictif.sql`. Pour ajouter les 20 grilles brouillon et les options de format `AUTRE` fictives, exécuter ensuite `db/seeds/003_demo_other_rate_cards.sql`. Les seeds sont réexécutables sans remplacer les enregistrements existants; les contacts utilisent le domaine réservé `example.invalid`.

## Formulaire progressif « e-mail d'abord »

Le parcours annonceur commence par la saisie de l'e-mail et une vérification par code à usage unique. Le code expire après 10 minutes, est limité à cinq tentatives et les demandes sont limitées par adresse et par adresse IP. L'API ne révèle pas si une adresse est déjà connue avant la validation du code.

Après validation :
- les contacts existants sont retrouvés et leurs coordonnées enregistrées sont réutilisées ;
- les nouveaux visiteurs renseignent leur nom, prénom et téléphone ;
- la case « Mémoriser mes informations pour mes prochains devis » est facultative et décochée par défaut ;
- les demandes sans profil mémorisé restent enregistrées comme demandes commerciales, mais ne sont pas réutilisées comme profil lors d'une prochaine visite.

La mémorisation crée un profil commercial réutilisable à partir du contact annonceur. Elle ne crée pas de compte de connexion et ne touche pas aux comptes internes `ADMIN` et `COMMERCIAL`.

Appliquer la migration `010_email_first_visitor.sql` après les migrations `001` à `009`.

Configurer les paramètres suivants dans `.env` (SMTP TLS implicite sur le port 465) :
`EMAIL_OTP_SECRET` (secret aléatoire d'au moins 32 caractères), `SMTP_HOST`, `SMTP_PORT=465`, `SMTP_USER`, `SMTP_PASSWORD` et, facultativement, `SMTP_FROM`. Pour Gmail, utiliser un mot de passe d'application. Sans cette configuration, le démarrage de la vérification renvoie une erreur explicite et aucun devis n'est soumis sans adresse vérifiée.

 
## Inventaire publicitaire et tableau de bord de direction

La migration `011_ad_inventory.sql` ajoute la programmation des capacités publicitaires et les réservations rattachées aux demandes de devis.

- Les créneaux sont créés à partir d'une ligne tarifaire publiée et valide pour la date prévue.
- Un créneau possède une date, une plage horaire et une capacité en unités.
- Un commercial peut maintenir une capacité pendant 48 heures pour une demande de devis; il doit ensuite confirmer ou libérer la réservation.
- Les contrôles de capacité sont réalisés dans une transaction avec verrouillage du créneau afin d'éviter les doubles réservations.
- La fermeture ou la réduction d'un créneau est bloquée lorsqu'elle rendrait incohérentes les réservations actives.
- L'inventaire est accessible aux rôles ADMIN et COMMERCIAL; la création et la modification des capacités sont réservées à ADMIN.

Le tableau de bord `/direction` est accessible aux rôles ADMIN et VIEWER. Il présente en lecture seule les indicateurs de devis, clients et activité commerciale. Les montants sont des montants HT de devis; ils ne représentent pas des paiements encaissés.

## Intelligence audience, campagnes et espace annonceur

La migration `013_audience_campaign_portal_notifications.sql` ajoute :
- l'historique versionné des imports d'audience et le stockage des lots de prévisualisation;
- la création automatique d'une campagne quand un devis est accepté, avec ses lignes de diffusion;
- le suivi des résultats réels et les rapports de performance PDF;
- les factures, paiements partiels et soldes;
- l'authentification du portail annonceur par code e-mail et les sessions révocables;
- la boîte de notifications interne et la file d'envoi e-mail.

### Import des audiences

Le service d’import d’audience est conservé côté serveur, mais son écran n’est pas exposé dans la navigation actuelle. Il accepte des lots CSV ou Excel `.xlsx` (8 Mo maximum, 20 000 lignes maximum) avec les colonnes obligatoires `format_code, daypart, channel, period_start, period_end, source, target_segment` et les colonnes facultatives `grp, reach_pct, affinity_index`.

### Suivi des campagnes et rapports

L'acceptation d'un devis ouvre une campagne et initialise les placements à partir du plan média accepté. Les utilisateurs ADMIN et COMMERCIAL peuvent saisir les insertions réelles, le GRP, la couverture et l'audience constatés, puis télécharger le rapport PDF. Les valeurs réelles doivent être fournies et vérifiées par les équipes de diffusion; elles ne sont pas extrapolées du scoring.

### Portail annonceur et documents

Le portail est disponible à `/espace-client`. L'accès se fait par code OTP envoyé à l'adresse déjà connue dans le dossier annonceur. Les sessions sont stockées sous forme de hachage et peuvent être révoquées à la déconnexion. La rubrique **Messages** propose d'abord une **discussion directe** avec l'équipe commerciale : le client écrit sans devoir sélectionner une demande de devis. La table `client_direct_message` conserve ce fil par annonceur; le commercial le retrouve dans l'onglet **Clients** de sa page **Messagerie** (`/messagerie`), accessible depuis la navigation et depuis le tableau de bord. Les conversations historiques par demande de devis restent disponibles dans le second onglet. La cloche de notifications ouvre directement la conversation concernée. Les documents existants sont téléchargeables uniquement si leur chemin relatif est situé dans `DOCUMENT_STORAGE_DIR`; ne placez jamais ce répertoire sous `public/`. Définir `DOCUMENT_STORAGE_DIR` dans `.env` et conserver les chemins `document.file_path` relatifs à ce répertoire.

### Notifications

La cloche du portail et celle de l'espace **Commercial** actualisent les messages toutes les 15 secondes. Le son fourni dans `public/notifications/` est désactivé par défaut; l'utilisateur peut l'activer depuis la cloche après interaction avec la page, conformément aux restrictions de lecture automatique du navigateur. La discussion directe est réservée aux clients, aux commerciaux et aux administrateurs; la direction n'y a pas accès. La file de notifications e-mail est conservée côté serveur et utilise les variables `SMTP_HOST`, `SMTP_PORT=465`, `SMTP_USER`, `SMTP_PASSWORD` et `SMTP_FROM`. Les notifications WhatsApp ne sont pas activées dans cette version.

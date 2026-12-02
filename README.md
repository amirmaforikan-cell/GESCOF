# GESCOF – Gestion légère de restaurant

Application web simple pour gérer un restaurant au quotidien : prise de commande, encaissement, tables, menu, stock, dépenses et rapports.

**Aucune installation, aucun serveur, aucune connexion Internet nécessaire** : il suffit d'ouvrir `index.html` dans un navigateur (Chrome, Edge, Firefox…), sur ordinateur, tablette ou téléphone.

## Fonctionnalités

| Module | Ce qu'il permet |
|---|---|
| **Tableau de bord** | CA du jour, commandes encaissées / en cours, panier moyen, dépenses, ventes des 7 derniers jours, plats les plus vendus, alertes stock |
| **Caisse** | Prise de commande tactile par catégorie, choix de la table ou « à emporter », note pour la cuisine, bon cuisine imprimable, encaissement (espèces, Mobile Money, carte…), remise, calcul de la monnaie à rendre, ticket de caisse |
| **Commandes** | Historique par date et statut, reprise d'une commande en cours, réimpression des tickets |
| **Tables** | Vue des tables libres / occupées, ouverture directe de la commande d'une table |
| **Menu** | Plats, catégories, prix, disponibilité, lien optionnel avec un article de stock (déduction automatique à chaque vente) |
| **Stock** | Articles, entrées (avec coût ajouté automatiquement aux dépenses), sorties (pertes, casse), seuils d'alerte |
| **Dépenses** | Saisie par catégorie, totaux mensuels |
| **Rapports** | CA, dépenses, résultat, ventes par plat / catégorie / mode de paiement sur une période, export CSV (Excel) |
| **Paramètres** | Nom, adresse, téléphone, devise (FCFA par défaut), message du ticket, sauvegarde / restauration |

## Démarrage

1. Téléchargez le dossier (ou clonez le dépôt).
2. Ouvrez `index.html` dans le navigateur.
3. Dans **Paramètres**, renseignez le nom et les coordonnées du restaurant.
4. Adaptez le **Menu**, les **Tables** et le **Stock** (des exemples sont fournis).

## Utilisation sur plusieurs appareils (caisse, tablettes, téléphones)

Pour que la caisse, les tablettes des serveurs et le téléphone du gérant partagent **les mêmes données en temps réel**, lancez le petit serveur fourni sur un ordinateur du restaurant.

### Installation (une seule fois)
1. Installez **Node.js** (version LTS) depuis <https://nodejs.org> sur l'ordinateur qui servira de serveur (souvent l'ordinateur de caisse).
2. Copiez le dossier GESCOF sur cet ordinateur.

### Démarrage
- **Windows** : double-cliquez sur `demarrer-serveur.bat`.
- **Mac / Linux** : lancez `./demarrer-serveur.sh` (ou `node server.js`).

La fenêtre affiche :
```
  Sur cet ordinateur :      http://localhost:8080
  Sur les autres appareils : http://192.168.1.20:8080
  Code d'accès : 482913
```
Sur chaque tablette ou téléphone **connecté au même Wi-Fi**, ouvrez l'adresse « autres appareils » dans le navigateur, puis saisissez le code d'accès (demandé une seule fois par appareil). Astuce : ajoutez la page à l'écran d'accueil.

Laissez la fenêtre du serveur ouverte pendant le service.

### Fonctionnement
- Les commandes, encaissements, stock, dépenses, menu… sont partagés : une commande prise sur une tablette apparaît sur la caisse en quelques secondes.
- Les **numéros de commande** sont attribués par le serveur : jamais de doublon.
- Le **stock** est déduit une seule fois par le serveur, même si une commande est encaissée sur deux appareils en même temps ; les entrées de stock faites simultanément s'additionnent.
- **Coupure Wi-Fi** : chaque appareil continue de fonctionner ; l'indicateur passe à « 🟠 Hors ligne » et les modifications sont envoyées automatiquement au retour de la connexion (les nouvelles commandes reçoivent alors leur numéro).
- Au premier démarrage, le serveur reprend les données du premier appareil qui s'y connecte (utile si vous utilisiez déjà GESCOF en mode local sur cet appareil).

### Données et sauvegardes du serveur
- Les données sont dans `data/gescof.json`.
- Une copie est faite automatiquement chaque jour dans `data/sauvegardes/` (60 jours conservés). Copiez régulièrement ce dossier sur une clé USB.
- Changer le code d'accès : `node server.js --code 1234`. Changer de port : `node server.js --port 3000`.

### Sécurité
Le serveur est prévu pour le réseau local du restaurant. Ne l'exposez pas directement sur Internet. Si le Wi-Fi est aussi ouvert aux clients, gardez le code d'accès secret (ou utilisez un réseau séparé pour le personnel).

## ⚠️ Sauvegarde des données (mode sans serveur)

Sans serveur, les données sont enregistrées **dans le navigateur de l'appareil utilisé** (localStorage). Elles ne sont pas partagées entre appareils et peuvent être perdues si l'historique / les données du navigateur sont effacés.

➡ Utilisez **Paramètres › Exporter une sauvegarde** régulièrement (idéalement chaque soir) et gardez le fichier `.json` en lieu sûr. Le bouton **Restaurer** permet de le recharger, y compris sur un autre appareil.

## Impression

Les tickets sont mis en page pour les imprimantes thermiques 80 mm, mais fonctionnent aussi sur une imprimante classique. Dans la fenêtre d'impression, choisissez l'imprimante et désactivez les en-têtes/pieds de page du navigateur.

## Structure

```
index.html   page principale
style.css    mise en forme (responsive)
app.js       logique de l'application (et synchronisation)
server.js    serveur de partage multi-appareils (Node.js, sans dépendance)
demarrer-serveur.bat / .sh   lanceurs du serveur
```

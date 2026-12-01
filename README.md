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

## ⚠️ Sauvegarde des données

Les données sont enregistrées **dans le navigateur de l'appareil utilisé** (localStorage). Elles ne sont pas partagées entre appareils et peuvent être perdues si l'historique / les données du navigateur sont effacés.

➡ Utilisez **Paramètres › Exporter une sauvegarde** régulièrement (idéalement chaque soir) et gardez le fichier `.json` en lieu sûr. Le bouton **Restaurer** permet de le recharger, y compris sur un autre appareil.

## Impression

Les tickets sont mis en page pour les imprimantes thermiques 80 mm, mais fonctionnent aussi sur une imprimante classique. Dans la fenêtre d'impression, choisissez l'imprimante et désactivez les en-têtes/pieds de page du navigateur.

## Structure

```
index.html   page principale
style.css    mise en forme (responsive)
app.js       logique de l'application
```

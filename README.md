# 🛒 MarketSup

**Ton budget. Ta liste de courses. Zéro prise de tête.**

MarketSup est une application web qui compose **les repas de la semaine** et **la liste de courses**
correspondante à partir de ton **budget**, de ton **supermarché** et de **qui mange à la maison**.
Pensée pour les étudiants, les sportifs, les familles et tous ceux qui ne savent pas quoi acheter.

- 🏪 14 enseignes (Carrefour, E.Leclerc, Lidl, Aldi, Auchan, Intermarché, Super U, Monoprix…) et recherche des magasins autour de toi
- 👨‍👩‍👧 Portions adaptées à chaque personne (enfant, petit appétit, ado, gros mangeur, sportif)
- 💶 Budget respecté au centime près, avec de **vrais formats de paquets** et les **fruits & légumes au détail**
- 🥗 Styles : équilibré, gourmand, protéiné, petit budget, rapide, familial, plus végétal
- 🌱 Végétarien, vegan, sans porc, sans poisson, sans produits laitiers, sans gluten
- 📖 57 recettes simples avec étapes, valeurs nutritionnelles et prix par portion

---

## 🚀 Installation

Il faut seulement **Python 3.10 ou plus récent**. Aucune bibliothèque à installer.

```bash
git clone https://github.com/Codzn/marketSup.git
cd marketSup
python3 server.py
```

Ouvre ensuite **http://localhost:8000** dans ton navigateur (ordinateur ou téléphone sur le même réseau).

> Autre port : `PORT=8080 python3 server.py`

---

## 📱 Comment l'utiliser

### 1. Choisis un profil rapide (facultatif)

En haut de la page **Planifier**, un clic préremplit tout :

| Profil | Personnes | Budget | Ce qu'il privilégie |
|---|---|---|---|
| 🎓 Étudiant | 1 | 35 € | pas cher, rapide, restes du soir pour le midi |
| 💪 Sportif | 1 sportif | 80 € | protéines, 4 repas par jour (petit-déj + collation) |
| 💑 Couple | 2 | 90 € | équilibré et gourmand |
| 👨‍👩‍👧‍👦 Famille | 2 adultes + 2 enfants | 140 € | plats familiaux, cuisine en double |

Tu peux ensuite tout ajuster.

### 2. Ton supermarché

- **📍 Autour de moi** : autorise la localisation et choisis ton magasin dans la liste (avec la distance).
- **Ville ou code postal** : si tu ne veux pas partager ta position.
- **Ou une enseigne** directement : les prix s'adaptent au niveau de prix de l'enseigne (€, €€, €€€).

### 3. Qui mange ?

Ajoute chaque personne et son profil. C'est ce qui évite d'avoir faim :

| Profil | Portion | Protéines |
|---|---|---|
| 🧒 Enfant | × 0,6 | × 0,6 |
| 🙂 Petit appétit | × 0,8 | × 0,8 |
| 😋 Normal | × 1 | × 1 |
| 🧑 Ado | × 1,15 | × 1,15 |
| 🍽️ Gros mangeur | × 1,35 | × 1,3 |
| 💪 Sportif | × 1,3 | **× 1,75** |

### 4. Ton budget et ta semaine

- Budget de **5 € à 600 €**, pour **1 à 7 jours**.
- Coche les repas à prévoir : petit-déjeuner, déjeuner, dîner, collation.
- Repère : compte environ **3 à 5 € par personne et par jour** pour 2 repas en « Petit budget »,
  **8 à 12 €** pour 4 repas sportifs.

### 5. Ton style et tes restrictions

Combine plusieurs styles (ex. *Protéiné + Rapide*), choisis un régime et tes exclusions.

### 6. Options

- **J'ai déjà les basiques** : huile, farine et épices ne sont pas ajoutés à la liste (on te rappelle juste de vérifier tes placards).
- **Cuisiner en double** : le dîner sert aussi de déjeuner le lendemain. Moins de cuisine, moins cher.

### 7. Génère !

Clique sur **✨ Générer ma semaine & ma liste de courses**.

---

## 📅 Ma semaine

- Le **total** comparé à ton budget, ce que tu consommes vraiment et la valeur des **restes** (riz, pâtes… qui servent la semaine suivante).
- Les **apports par personne** (calories, protéines) comparés à un repère selon le profil.
- **Même panier ailleurs** : le prix de ta liste dans chaque enseigne. Touche une enseigne pour basculer dessus.
- Le **planning** jour par jour. Touche un plat pour voir la recette, ou **🔄** pour le remplacer
  (l'app indique combien ça change le total).
- **🔀 Autre proposition** génère une nouvelle semaine avec les mêmes réglages.

Si le budget est impossible à tenir, l'app affiche le **minimum nécessaire** et ce qui peut le faire baisser.

## 🧾 Courses

- Liste **rangée par rayon**, dans l'ordre du magasin.
- Pour chaque article : le **format à prendre** (ex. *boîte de 6*, *filet 1 kg*, *au détail : 3 carottes ≈ 300 g*),
  la quantité utile, ce qu'il restera, et les recettes concernées.
- Coche au fur et à mesure dans le magasin (la progression est gardée sur ton appareil).
- **📋 Copier**, **📤 Partager** (téléphone) ou **🖨️ Imprimer** la liste et les menus.

## 📖 Recettes

Recherche par nom ou ingrédient, filtre par style ou régime, trie par prix, temps ou protéines.
Chaque fiche donne les quantités **pour ton foyer**, les étapes et les valeurs nutritionnelles.

---

## 💶 D'où viennent les prix ?

Les supermarchés ne proposent pas d'accès public à leurs prix. MarketSup utilise donc des **prix de référence
estimés**, calés sur des relevés publics, puis un **indice par enseigne**.

- **Produits** : prix de produits marque distributeur dans une grande surface de référence (Carrefour hyper = 1,00),
  avec plusieurs formats (ex. riz 500 g ou 1 kg, œufs par 6 ou 12) et les fruits & légumes **au kilo**.
  L'app choisit automatiquement la combinaison la moins chère pour la quantité nécessaire.
- **Indices d'enseignes** : calés sur les comparatifs de prix de l'UFC-Que Choisir 2025-2026
  (Lidl la moins chère, E.Leclerc à environ +2,5 %, Carrefour environ 6 à 7 % au-dessus de Leclerc,
  Auchan environ 10 % au-dessus de Lidl ; les magasins de proximité sont plus chers).

Les prix réels varient selon le magasin, la région et les promotions : considère le total comme une **estimation
fiable à quelques euros près**, pas comme un ticket de caisse exact.

**Mettre tes propres prix** : modifie le prix d'un produit dans [`data.py`](data.py) (liste `_P`, formats
supplémentaires dans `EXTRA_PACKS`, prix au kilo dans `BULK`) ou l'indice d'une enseigne dans `CHAINS`.

---

## 🛠️ Pour les développeurs

```
marketSup/
├── server.py          # Serveur HTTP + API JSON (bibliothèque standard)
├── planner.py         # Moteur : score des recettes, optimisation sous budget, liste de courses
├── data.py            # Enseignes, produits, formats, recettes, profils
├── static/            # Interface (HTML / CSS / JS sans framework, responsive, mode sombre)
└── tests/             # Tests unitaires
```

Lancer les tests :

```bash
python3 -m unittest discover tests
```

API :

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/api/meta` | enseignes, profils, styles, recettes |
| POST | `/api/plan` | génère une semaine `{settings}` |
| POST | `/api/evaluate` | recalcule une semaine `{settings, assignment}` |
| POST | `/api/alternatives` | recettes de remplacement `{settings, assignment, group}` |
| GET | `/api/nearby?lat=&lon=` | supermarchés proches (OpenStreetMap) |
| GET | `/api/geocode?q=` | ville / code postal → coordonnées (api-adresse.data.gouv.fr) |

**Comment le moteur choisit** : chaque recette reçoit un score selon tes styles (légumes, protéines, temps,
prix…). L'algorithme construit des centaines de semaines possibles en tenant compte des ingrédients déjà
achetés (un sachet de riz ouvert sert à plusieurs plats), puis garde la meilleure qui tient dans le budget,
sans jamais servir deux fois le même plat dans la journée.

**Données externes** : la recherche de magasins utilise l'API Overpass d'OpenStreetMap (plusieurs serveurs
interrogés en parallèle, car ils sont parfois saturés) et le géocodage de la Base Adresse Nationale.
Sans connexion, le choix d'une enseigne fonctionne toujours.

---

Données cartographiques © les contributeurs d'[OpenStreetMap](https://www.openstreetmap.org/copyright).

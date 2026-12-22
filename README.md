# AuBloc

Suivi d'avions pour un agent de piste au Bourget : une immatriculation, et l'appli suit l'avion jusqu'au parking.

## Mise en ligne (une fois, sur un ordinateur)

Il faut [Node.js](https://nodejs.org) version 22 ou plus et un compte Cloudflare gratuit.

```
npm install
npx wrangler login
npx wrangler deploy
```

La dernière commande affiche l'adresse de l'appli, du type `https://aubloc.<compte>.workers.dev`.
Ouvre-la tout de suite, choisis ton prénom et ton code : la première personne qui ouvre la page devient responsable de l'équipe.

## Sur le téléphone

1. Ouvre l'adresse et entre le code.
2. Ajoute la page à l'écran d'accueil. Sur iPhone c'est obligatoire pour les notifications (iOS 16.4 ou plus).
3. Ouvre AuBloc depuis son icône, puis Réglages > Activer les notifications > Envoyer un essai.
4. Réglages > Emplacements des sociétés : place Jet Aviation sur la photo aérienne, puis les autres si besoin.

## Ma journée, ajout et sociétés

- **Ma journée** montre les arrivées (bleu) et les départs (jaune) dans l'ordre de l'heure, uniquement pour les avions ajoutés. Eux seuls sont suivis et déclenchent des alertes.
- **Recherche** : une immatriculation ajoute l'avion. Un code OACI (LFPB, LFMN, EGGW…) ouvre l'onglet Ajouter et affiche les avions présents, à ajouter un par un.
- **Société** : reconnue par l'endroit où l'avion se gare. Sur la fiche d'un avion garé, choisis la société : l'emplacement est retenu. Avant l'arrivée, l'appli affiche la société du planning, ou celle de la dernière visite.

## Équipe (15 personnes au plus)

Le responsable invite chaque personne dans Réglages > Équipe et lui envoie son code. Tout le monde voit le même planning.

- **Je m'en occupe** : les autres voient qui prend l'avion. « Personne dessus » s'affiche en rouge 20 min avant.
- Les services cochés indiquent qui et à quelle heure.
- Chacun choisit ses notifications, par exemple seulement ses avions et ceux que personne n'a pris.
- Un vol retiré par erreur se remet depuis Dernières actions.
- Retirer une personne coupe son accès et ses notifications tout de suite.

Ne partage le planning qu'avec des personnes autorisées à le voir.

## Veille des imprévus

Entre 6 h et 23 h (réglable), l'appli surveille l'aéroport même fermée. Un avion absent du planning s'affiche en rouge, en haut de Ma journée, avec une notification insistante :

| Situation | Affichage | Quand |
|---|---|---|
| Habitué de Jet Aviation qui semble venir | Imprévu possible | Souvent en vol, jusqu'à 90 min avant |
| Avion qui roule vers le parking Jet Aviation | Imprévu | Pendant le roulage |
| Avion garé chez Jet Aviation | Imprévu | Dès l'arrêt |
| Arrivée dont la société est inconnue | Ligne discrète « société inconnue » | En finale |

Un avion devient un habitué quand il figure dans un planning importé, ou quand il s'est garé dans la zone. « Pas pour nous » le masque 12 heures.

**Limite :** un avion jamais venu ne peut pas être attribué à une société tant qu'il est en vol.

## Contrôles

Type différent du planning, vol fait par un autre avion, immatriculations proches, avion pas parti alors qu'il devrait, avion garé ailleurs, avion qui bouge avec des services non cochés. Ces alertes arrivent avec quelques secondes de retard : elles aident, elles ne remplacent aucune procédure de sécurité.

## Antenne (facultatif)

Il faut un Raspberry Pi, une clé USB RTL-SDR et une antenne 1090 MHz, avec un décodeur readsb, tar1090 ou dump1090-fa déjà installé. Pour capter les avions au sol, l'antenne doit voir les pistes. Demande l'accord du propriétaire du lieu.

1. Dans AuBloc : Réglages > Antenne > Créer une clé.
2. Copie le dossier `antenne` sur le Raspberry Pi.
3. Lance `sudo sh installer.sh https://aubloc.<compte>.workers.dev CLE`. La dernière ligne doit afficher « OK ».

## Captures du planning

Ajouter > choisis, glisse ou colle (Ctrl+V) des captures du tableau Handlings. Elles sont lues sur l'appareil, sans envoi ni clé. L'appli montre ce qui est nouveau, modifié ou inchangé avant d'enregistrer. La ligne de titres du tableau doit être visible, et une ligne coupée est signalée.

## Fonds de carte

Plan (OpenStreetMap), Satellite (photo aérienne IGN, France seulement), IGN (Plan IGN) et VAC. Pour la carte VAC ou de stationnement : télécharge le PDF sur le site du SIA, choisis-le dans Carte > VAC, puis touche deux repères pour la placer. Elle reste sur l'appareil et n'est pas mise à jour toute seule : remplace-la à chaque nouvelle édition.

## Options

| Commande | Effet |
|---|---|
| `npx wrangler secret put ADSBLOL_KEY` | Utilise une clé adsb.lol, avec un quota plus élevé |

## Comment les heures sont obtenues

| Étape | Méthode |
|---|---|
| Décollage | Passage du sol à l'air. Si l'avion est découvert en vol, la trace du jour est relue |
| Atterrissage | Passage de l'air au sol, avec la piste. Relevé toutes les 4 secondes en finale |
| Au parking | Immobile 40 secondes dans une zone connue, 2 minutes ailleurs. L'heure notée est celle de l'arrêt, donc l'alerte arrive un peu après |
| Estimations | Distance restante, vitesse et profil d'approche, puis temps de roulage moyen observé |

Une heure marquée « estimée » veut dire que le signal a été perdu. Le bouton Pointer permet d'imposer l'heure vue sur place.

## Limites

- Un avion sans ADS-B, ou transpondeur coupé, reste invisible. Un avion à adresse masquée peut l'être aussi.
- Passagers, services, poste et destination ne sont pas publics : ils viennent du planning importé.
- adsb.fi et airplanes.live réservent leur accès gratuit à un usage personnel et non commercial. Un usage officiel par une entreprise demande leur accord ou une offre payante.
- Heures indicatives, sans valeur opérationnelle officielle.

## Si les sources sont refusées

Réglages > Sources affiche l'état de chaque réseau. Si les trois restent en pause, les serveurs Cloudflare sont probablement bloqués par ces réseaux. Pour vérifier, lance `npx wrangler dev` sur l'ordinateur et ouvre `http://localhost:8787` : si le trafic s'affiche là, il faut une clé adsb.lol ou un hébergement chez soi.

## Développement

`npm test` lance les tests du moteur. `/?demo` ouvre la démo avec des vols fictifs.
Données : adsb.lol (ODbL), adsb.fi, airplanes.live, OurAirports, aviationweather.gov. Cartes : OpenStreetMap, IGN.

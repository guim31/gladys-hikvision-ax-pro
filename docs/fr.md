# Hikvision AX PRO

## Présentation

Cette intégration relie Gladys à une centrale d'alarme sans fil **Hikvision AX PRO** (et à l'AX Hub)
**sur votre réseau local**, par l'interface ISAPI de la centrale, celle qu'utilise sa page web. Pas de
cloud ni de compte Hik-Connect : Gladys parle directement à la centrale.

Vous obtenez :

- un appareil par **partition** de la centrale (son mode, l'alarme en cours) ;
- un appareil par **zone** (ce que voit son détecteur, sa pile, son signal radio, son
  autoprotection…) ;
- des déclencheurs de scène quand une partition passe en alarme ou change de mode, une action de scène
  pour armer ou désarmer, et un widget de tableau de bord.

> **Développée sans le matériel : retours bienvenus.** Elle a été écrite d'après le code et les
> réponses publiées de l'intégration Home Assistant `hikaxpro_hacs`, et testée contre une fausse
> centrale. Dites ce qui marche et ce qui ne marche pas dans les
> [tickets](https://github.com/guim31/gladys-hikvision-ax-pro/issues). Cette intégration n'est pas
> affiliée à Hikvision.

L'intégration `prohand/gladys-hikvision` du store couvre les caméras et enregistreurs Hikvision, pas
l'alarme AX PRO : les deux peuvent être installées côte à côte.

## Prérequis

- Une centrale Hikvision AX PRO (DS-PWA32, DS-PWA64, DS-PWA96…) ou un AX Hub, joignable depuis Gladys
  sur le réseau local. Donnez-lui une adresse fixe dans votre box.
- Un **compte de la centrale au rôle Administrateur**. Le rôle Installateur, ou un compte installateur
  avec la même adresse e-mail, empêche d'armer (connu sous Home Assistant). Souvent le compte est
  `admin`, ou l'adresse e-mail du compte Hik-Connect qui a installé la centrale.
- Firmware : les utilisateurs de Home Assistant signalent le firmware 1.2.9 comme le plus stable.

## Configuration

### Adresse de la centrale

L'adresse IP (ou le nom) de la centrale, par exemple `192.168.1.50`. Un port peut suivre
(`192.168.1.50:8080`). HTTP par défaut ; écrivez `https://…` si votre centrale a un certificat valide.

### Utilisateur de la centrale et Mot de passe

Le compte et le mot de passe avec lesquels Gladys se connecte. **Après quelques refus, la centrale
bloque le compte** (souvent 30 minutes) : au premier refus, l'intégration arrête de lire la centrale
jusqu'à un changement de configuration, une recherche d'appareils, ou un appui sur « Tester la
connexion ».

### Méthode de connexion

- **Session (page web)** : la connexion de la page web de la centrale, celle qu'utilise Home
  Assistant. Par défaut.
- **HTTP Digest** : la connexion ISAPI standard. À essayer si la session échoue avec votre firmware.

### Armement depuis Gladys

- **Désactivé (états seuls)** : Gladys affiche l'alarme sans jamais la changer.
- **Armer seulement** (par défaut) : le widget et l'action de scène peuvent armer.
- **Armer et désarmer** : ils peuvent aussi désarmer. Quiconque utilise vos tableaux de bord et vos
  scènes peut alors désarmer votre alarme.

L'alarme ne se commande jamais comme un interrupteur, ni par un assistant vocal : toutes les
fonctionnalités sont en lecture seule.

### Lecture de la centrale

Toutes les 10 secondes, **toutes les 30 secondes** (par défaut, comme Home Assistant) ou toutes les
minutes. Chaque lecture fait deux requêtes à la centrale. La centrale ne pousse rien : une alarme ou un
changement de mode se voit à la lecture suivante. Lire très souvent peut rendre instables les petites
centrales.

### Langue des noms et des textes

La langue des noms des fonctionnalités, et des partitions et zones sans nom sur la centrale (français
par défaut). Gladys garde les noms choisis à l'ajout d'un appareil.

### Actions

**Tester la connexion** se connecte à la centrale et lit ses partitions et zones. Rien n'est armé ni
désarmé. Un compte refusé ou bloqué est essayé une fois de plus.

## Les appareils

Dans **Intégrations → Hikvision AX PRO → Découverte**, ajoutez les appareils voulus.

**Une partition** (sous-système de la centrale, « AX PRO House ») :

| Fonctionnalité     | Valeurs                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------- |
| Mode               | Désarmé, Armé total, Armé partiel, Armé vacances, Temporisation de sortie               |
| Alarme en cours    | 1 tant que la partition est en alarme, jusqu'au désarmement                             |
| Centrale joignable | 0 tant que la centrale ne répond pas (les autres valeurs sont alors les dernières lues) |

**Une zone** (un détecteur), selon son type et ce qu'elle signale :

| Fonctionnalité                                                           | Valeurs                                                                 |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Ouverture, Mouvement, Fumée, Fuite d'eau, Monoxyde de carbone, Déclenché | Ce que voit le détecteur (un détecteur d'ouverture : 0 ouvert, 1 fermé) |
| Alarme en cours                                                          | 1 tant que la zone est en alarme                                        |
| Autoprotection                                                           | 1 quand l'autoprotection est ouverte                                    |
| Batterie, Pile faible                                                    | Niveau en % et pile faible (détecteurs sans fil)                        |
| Signal                                                                   | Signal radio tel que la centrale le donne (détecteurs sans fil)         |
| Température, Humidité                                                    | Quand le détecteur les mesure                                           |
| Détecteur joignable                                                      | 0 quand la centrale a perdu le détecteur                                |

## Le widget

Ajoutez le widget **Alarme AX PRO** à un tableau de bord. Il affiche le mode des partitions (ou de la
partition choisie dans **Partition (vide : toutes)**), les zones en détection à cet instant, les
défauts des zones (pile faible, autoprotection, injoignable), et les boutons **Armer total**, **Armer
partiel** et **Désarmer** que permet « Armement depuis Gladys ». Désarmer demande une confirmation. Le
mode en cours est marqué d'une coche.

Réglages : **Afficher les zones en détection**, **Afficher les défauts**, **Afficher les boutons**.

## Déclencheurs de scène

- **Alarme AX PRO déclenchée** : une partition est passée en alarme. Filtre : la partition. Variables :
  la partition, les zones en alarme.
- **AX PRO armée ou désarmée** : une partition s'est stabilisée dans un autre mode (Désarmé, Armé
  total, Armé partiel, Armé vacances), depuis un clavier, une télécommande, Hik-Connect ou Gladys.
  Filtres : la partition, le nouveau mode. Variables : le nouveau mode, la partition.

Au démarrage de l'intégration, une alarme déjà en cours déclenche une fois « Alarme AX PRO déclenchée » (le conteneur peut redémarrer pendant une intrusion) ; le mode en cours ne déclenche rien. Une temporisation de sortie annulée n'est pas un changement de mode.

## Action de scène

**Armer ou désarmer l'AX PRO** : arme en total, en partiel ou désarme une partition, ou toutes quand
aucune partition n'est choisie. La sortie donne le mode lu juste après la commande (souvent la
temporisation de sortie). Si la centrale refuse (zone ouverte, défaut, droits du compte), la scène
affiche l'erreur.

## Exemples de scènes

- Quand **Alarme AX PRO déclenchée** : envoyer un message avec les zones en alarme, allumer les
  lumières.
- Quand tout le monde a quitté la maison : **Armer ou désarmer l'AX PRO**, Armer total.
- Quand **AX PRO armée ou désarmée** avec le mode Désarmé : éteindre les lumières d'alarme.

## Dépannage

- **« La centrale a refusé l'utilisateur ou le mot de passe »** : vérifiez-les dans la configuration.
  Gladys s'arrête au premier refus pour que la centrale ne bloque pas le compte.
- **« La centrale a bloqué le compte »** : attendez le déblocage (souvent 30 minutes), vérifiez le mot
  de passe, puis enregistrez la configuration.
- **« La centrale ne répond pas »** : vérifiez l'adresse, et que Gladys atteint le réseau de la
  centrale.
- **« La centrale répond, mais pas comme une AX PRO »** : vérifiez l'adresse, ou choisissez l'autre
  méthode de connexion.
- **La centrale refuse d'armer** : fermez les zones ouvertes, vérifiez les piles, et utilisez un compte
  au rôle Administrateur. Le diagnostic de Hik-Connect dit pourquoi la centrale n'arme pas.

Pour voir ce que fait l'intégration, réglez le niveau de journal `LOG_LEVEL=debug`.

## Limites

- Lecture périodique seulement : une alarme apparaît dans Gladys à la lecture suivante (30 secondes par
  défaut).
- Pas encore d'exclusion de zone, de commande de sirène ou de relais, ni d'appareils clavier ou
  répéteur.
- Le mode vacances est affiché, mais pas proposé comme commande.
- Le signal radio est le nombre que donne la centrale, sans unité.

## Données et sécurité

L'adresse, le compte et le mot de passe restent dans la configuration de Gladys. L'intégration ne
stocke rien dans `/data`, ne parle qu'à la centrale, sur le réseau local, et n'écrit jamais le mot de
passe ni la session dans ses journaux. À l'arrêt, elle ferme sa session sur la centrale.

Crédits : le protocole et les réponses publiées viennent de
[petrleocompel/hikaxpro_hacs](https://github.com/petrleocompel/hikaxpro_hacs) et
[petrleocompel/hikaxpro](https://github.com/petrleocompel/hikaxpro) (MIT).

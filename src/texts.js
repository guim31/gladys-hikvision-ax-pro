// -----------------------------------------------------------------------------
// Every user-facing text the container produces, in the four languages of the
// Gladys interface (German says "du", Spanish "usted"). Brands stay as they
// are. test/i18n.test.js checks the languages and the lengths.
// -----------------------------------------------------------------------------

/** The table of a language, English when unknown. */
export const pick = (table, language) => table[language] ?? table.en;

export const WORDS = {
  en: { area: 'Area', zone: 'Zone', none: 'None', all: 'All areas' },
  fr: { area: 'Partition', zone: 'Zone', none: 'Aucune', all: 'Toutes les partitions' },
  de: { area: 'Bereich', zone: 'Zone', none: 'Keine', all: 'Alle Bereiche' },
  es: { area: 'Partición', zone: 'Zona', none: 'Ninguna', all: 'Todas las particiones' },
};

// Feature names, by feature key (src/devices.js). Frozen at the creation of a
// device in Gladys: the language setting only names new devices.
export const FEATURE_NAMES = {
  en: {
    state: 'Mode',
    alarm: 'Alarm in progress',
    panel_online: 'Panel reachable',
    opening: 'Opening',
    motion: 'Motion',
    smoke: 'Smoke',
    leak: 'Water leak',
    co: 'Carbon monoxide',
    triggered: 'Triggered',
    tamper: 'Tamper',
    battery: 'Battery',
    battery_low: 'Low battery',
    signal: 'Signal',
    temperature: 'Temperature',
    humidity: 'Humidity',
    online: 'Detector reachable',
  },
  fr: {
    state: 'Mode',
    alarm: 'Alarme en cours',
    panel_online: 'Centrale joignable',
    opening: 'Ouverture',
    motion: 'Mouvement',
    smoke: 'Fumée',
    leak: "Fuite d'eau",
    co: 'Monoxyde de carbone',
    triggered: 'Déclenché',
    tamper: 'Autoprotection',
    battery: 'Batterie',
    battery_low: 'Pile faible',
    signal: 'Signal',
    temperature: 'Température',
    humidity: 'Humidité',
    online: 'Détecteur joignable',
  },
  de: {
    state: 'Modus',
    alarm: 'Alarm läuft',
    panel_online: 'Zentrale erreichbar',
    opening: 'Öffnung',
    motion: 'Bewegung',
    smoke: 'Rauch',
    leak: 'Wasserleck',
    co: 'Kohlenmonoxid',
    triggered: 'Ausgelöst',
    tamper: 'Sabotage',
    battery: 'Batterie',
    battery_low: 'Batterie schwach',
    signal: 'Signal',
    temperature: 'Temperatur',
    humidity: 'Luftfeuchtigkeit',
    online: 'Melder erreichbar',
  },
  es: {
    state: 'Modo',
    alarm: 'Alarma en curso',
    panel_online: 'Central accesible',
    opening: 'Apertura',
    motion: 'Movimiento',
    smoke: 'Humo',
    leak: 'Fuga de agua',
    co: 'Monóxido de carbono',
    triggered: 'Activado',
    tamper: 'Sabotaje',
    battery: 'Batería',
    battery_low: 'Batería baja',
    signal: 'Señal',
    temperature: 'Temperatura',
    humidity: 'Humedad',
    online: 'Detector accesible',
  },
};

// Labels of the states of an area (src/axpro/model.js ARMING_STATES).
export const STATE_NAMES = {
  en: {
    disarmed: 'Disarmed',
    away: 'Armed away',
    stay: 'Armed stay',
    vacation: 'Armed vacation',
    arming: 'Exit delay',
  },
  fr: {
    disarmed: 'Désarmé',
    away: 'Armé total',
    stay: 'Armé partiel',
    vacation: 'Armé vacances',
    arming: 'Temporisation de sortie',
  },
  de: {
    disarmed: 'Unscharf',
    away: 'Extern scharf',
    stay: 'Intern scharf',
    vacation: 'Urlaub scharf',
    arming: 'Ausgangsverzögerung',
  },
  es: {
    disarmed: 'Desarmada',
    away: 'Armada total',
    stay: 'Armada parcial',
    vacation: 'Armada vacaciones',
    arming: 'Retardo de salida',
  },
};

// Labels of the commands (widget buttons), src/axpro/model.js COMMANDS.
export const COMMAND_NAMES = {
  en: { away: 'Arm away', stay: 'Arm stay', disarm: 'Disarm' },
  fr: { away: 'Armer total', stay: 'Armer partiel', disarm: 'Désarmer' },
  de: { away: 'Extern scharf', stay: 'Intern scharf', disarm: 'Unscharf' },
  es: { away: 'Armar total', stay: 'Armar parcial', disarm: 'Desarmar' },
};

const DONE = {
  away: {
    en: 'Arming (away) sent to the panel.',
    fr: 'Armement total envoyé à la centrale.',
    de: 'Extern-Scharfschaltung an die Zentrale gesendet.',
    es: 'Armado total enviado a la central.',
  },
  stay: {
    en: 'Arming (stay) sent to the panel.',
    fr: 'Armement partiel envoyé à la centrale.',
    de: 'Intern-Scharfschaltung an die Zentrale gesendet.',
    es: 'Armado parcial enviado a la central.',
  },
  disarm: {
    en: 'Disarming sent to the panel.',
    fr: 'Désarmement envoyé à la centrale.',
    de: 'Unscharfschaltung an die Zentrale gesendet.',
    es: 'Desarmado enviado a la central.',
  },
};

/** The message of a command the panel accepted. */
export const commandDone = (command) => DONE[command];

export const MESSAGES = {
  failed: {
    en: 'The command could not be run.',
    fr: "La commande n'a pas pu être exécutée.",
    de: 'Der Befehl konnte nicht ausgeführt werden.',
    es: 'No se pudo ejecutar la orden.',
  },
  controlOff: {
    en: 'Arming from Gladys is off in the configuration of the integration.',
    fr: "L'armement depuis Gladys est désactivé dans la configuration de l'intégration.",
    de: 'Scharfschalten über Gladys ist in der Konfiguration der Integration aus.',
    es: 'El armado desde Gladys está desactivado en la configuración de la integración.',
  },
  disarmOff: {
    en: 'Disarming from Gladys is off: choose “Arm and disarm” in the configuration.',
    fr: 'Le désarmement depuis Gladys est désactivé : choisissez « Armer et désarmer » dans la configuration.',
    de: 'Unscharfschalten über Gladys ist aus: Wähle „Scharf- und unscharfschalten“ in der Konfiguration.',
    es: 'El desarmado desde Gladys está desactivado: elija «Armar y desarmar» en la configuración.',
  },
  unknownDevice: {
    en: 'This area is not one of this panel. Pick it again in the scene or the widget.',
    fr: "Cette partition n'appartient pas à cette centrale. Choisissez-la à nouveau dans la scène ou le widget.",
    de: 'Dieser Bereich gehört nicht zu dieser Zentrale. Wähle ihn in der Szene oder im Widget neu aus.',
    es: 'Esta partición no pertenece a esta central. Elíjala de nuevo en la escena o el widget.',
  },
  refused: {
    en: 'The panel refused the command (open zone, fault or user rights). Check it in Hik-Connect.',
    fr: 'La centrale a refusé la commande (zone ouverte, défaut ou droits du compte). Vérifiez dans Hik-Connect.',
    de: 'Die Zentrale hat den Befehl abgelehnt (offene Zone, Störung oder Benutzerrechte). Prüfe es in Hik-Connect.',
    es: 'La central rechazó la orden (zona abierta, avería o permisos del usuario). Compruébelo en Hik-Connect.',
  },
  readOnly: {
    en: 'The alarm is driven from the widget or a scene action only.',
    fr: "L'alarme se commande seulement depuis le widget ou une action de scène.",
    de: 'Die Alarmanlage wird nur über das Widget oder eine Szenen-Aktion gesteuert.',
    es: 'La alarma solo se maneja desde el widget o una acción de escena.',
  },
  lowPrivilege: {
    en: 'The panel refused: this user may not do it. Use an administrator account of the panel.',
    fr: "La centrale a refusé : ce compte n'en a pas le droit. Utilisez un compte administrateur de la centrale.",
    de: 'Die Zentrale hat abgelehnt: Dieser Benutzer darf das nicht. Nutze ein Administratorkonto der Zentrale.',
    es: 'La central lo rechazó: este usuario no tiene permiso. Use una cuenta de administrador de la central.',
  },
};

export const CONNECTION_TEXT = {
  notConfigured: {
    en: 'Fill in the address of the panel, the user and the password in the configuration.',
    fr: "Renseignez l'adresse de la centrale, l'utilisateur et le mot de passe dans la configuration.",
    de: 'Gib die Adresse der Zentrale, den Benutzer und das Passwort in der Konfiguration ein.',
    es: 'Indique la dirección de la central, el usuario y la contraseña en la configuración.',
  },
  authRefused: {
    en: 'The panel refused the user or the password. Reads are stopped until the configuration changes, so the panel does not lock the user.',
    fr: "La centrale a refusé l'utilisateur ou le mot de passe. Lectures arrêtées jusqu'à un changement de configuration, pour que la centrale ne bloque pas le compte.",
    de: 'Die Zentrale hat Benutzer oder Passwort abgelehnt. Abfragen gestoppt, bis sich die Konfiguration ändert, damit die Zentrale den Benutzer nicht sperrt.',
    es: 'La central rechazó el usuario o la contraseña. Lecturas detenidas hasta un cambio de configuración, para que la central no bloquee la cuenta.',
  },
  locked: {
    en: 'The panel locked the user after failed logins. Check the password, wait for the unlock (often 30 min), then save the configuration.',
    fr: 'La centrale a bloqué le compte après des échecs de connexion. Vérifiez le mot de passe, attendez le déblocage (souvent 30 min), puis enregistrez la configuration.',
    de: 'Die Zentrale hat den Benutzer nach Fehlversuchen gesperrt. Prüfe das Passwort, warte auf die Entsperrung (oft 30 min) und speichere dann die Konfiguration.',
    es: 'La central bloqueó la cuenta tras intentos fallidos. Compruebe la contraseña, espere el desbloqueo (a menudo 30 min) y guarde la configuración.',
  },
  loginFailed: {
    en: 'The panel did not accept the login. Reads are stopped: check the user, or try the other login method, then save the configuration.',
    fr: "La centrale n'a pas accepté la connexion. Lectures arrêtées : vérifiez le compte, ou essayez l'autre méthode de connexion, puis enregistrez la configuration.",
    de: 'Die Zentrale hat die Anmeldung nicht angenommen. Abfragen gestoppt: Prüfe den Benutzer oder probiere die andere Anmeldemethode, dann speichere die Konfiguration.',
    es: 'La central no aceptó la conexión. Lecturas detenidas: compruebe el usuario o pruebe el otro método de conexión, y guarde la configuración.',
  },
  unreachable: {
    en: 'The panel does not answer: check its address and that it is on the network of Gladys.',
    fr: "La centrale ne répond pas : vérifiez son adresse et qu'elle est sur le réseau de Gladys.",
    de: 'Die Zentrale antwortet nicht: Prüfe ihre Adresse und ob sie im Netzwerk von Gladys ist.',
    es: 'La central no responde: compruebe su dirección y que está en la red de Gladys.',
  },
  protocol: {
    en: 'The panel answers, but not as an AX PRO: check the address, or try the other login method.',
    fr: "La centrale répond, mais pas comme une AX PRO : vérifiez l'adresse, ou essayez l'autre méthode de connexion.",
    de: 'Die Zentrale antwortet, aber nicht wie eine AX PRO: Prüfe die Adresse oder probiere die andere Anmeldemethode.',
    es: 'La central responde, pero no como una AX PRO: compruebe la dirección o pruebe el otro método de conexión.',
  },
};

export const INIT_FAILED = {
  en: 'The integration could not start. Restart it; if it persists, open an issue.',
  fr: "L'intégration n'a pas pu démarrer. Redémarrez-la ; si cela persiste, ouvrez un ticket.",
  de: 'Die Integration konnte nicht starten. Starte sie neu; falls es bleibt, eröffne ein Issue.',
  es: 'La integración no pudo arrancar. Reiníciela; si persiste, abra una incidencia.',
};

/** The answer of "Test the connection". */
export function connectedReport({ model, subsystems, zones }) {
  const name = model || 'AX PRO';
  return {
    en: `Connected to ${name}: ${subsystems} area(s), ${zones} zone(s).`,
    fr: `Connecté à ${name} : ${subsystems} partition(s), ${zones} zone(s).`,
    de: `Verbunden mit ${name}: ${subsystems} Bereich(e), ${zones} Zone(n).`,
    es: `Conectado a ${name}: ${subsystems} partición(es), ${zones} zona(s).`,
  };
}

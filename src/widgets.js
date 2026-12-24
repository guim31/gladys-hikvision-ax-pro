// -----------------------------------------------------------------------------
// The `alarm` dashboard widget: the mode of the areas (one chosen area, or all
// of them), the zones detecting right now, the faults of the zones, and the
// arming buttons the configuration allows.
//
// Budget of the core: 8 components, 2 texts. Here: one heading, one status
// list (10 rows at most), up to three buttons (or a caption when arming from
// Gladys is off). Each optional block has a setting to hide it. The current
// mode is marked by the check-circle icon, never by the `primary` style,
// invisible in dark mode (Gladys#3153). Disarming asks for a confirmation.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { ARMING_STATES, COMMANDS } from './axpro/model.js';
import { UserError, WIDGET_KEY } from './hub.js';
import { COMMAND_NAMES, MESSAGES, commandDone, pick } from './texts.js';

// Texts of the widget, by language.
export const TEXT = {
  en: {
    alarm: 'ALARM IN PROGRESS',
    noZone: 'None',
    active: 'Detecting zones',
    faults: 'Faults',
    none: 'None',
    battery: 'low battery',
    tamper: 'tamper',
    unreachable: 'unreachable',
    panel: 'Panel',
    offline: 'Unreachable',
    controlOff: 'Arming from Gladys is off (configuration).',
    empty: 'Fill in the panel in the configuration of the integration.',
    unknownArea: 'This area is not one of the panel: choose it again in the settings.',
  },
  fr: {
    alarm: 'ALARME EN COURS',
    noZone: 'Aucune',
    active: 'Zones en détection',
    faults: 'Défauts',
    none: 'Aucun',
    battery: 'pile faible',
    tamper: 'autoprotection',
    unreachable: 'injoignable',
    panel: 'Centrale',
    offline: 'Injoignable',
    controlOff: 'Armement depuis Gladys désactivé (configuration).',
    empty: "Renseignez la centrale dans la configuration de l'intégration.",
    unknownArea: "Cette partition n'est pas celle de la centrale : choisissez-la à nouveau.",
  },
  de: {
    alarm: 'ALARM LÄUFT',
    noZone: 'Keine',
    active: 'Auslösende Zonen',
    faults: 'Störungen',
    none: 'Keine',
    battery: 'Batterie schwach',
    tamper: 'Sabotage',
    unreachable: 'nicht erreichbar',
    panel: 'Zentrale',
    offline: 'Nicht erreichbar',
    controlOff: 'Scharfschalten über Gladys ist aus (Konfiguration).',
    empty: 'Gib die Zentrale in der Konfiguration der Integration ein.',
    unknownArea: 'Dieser Bereich gehört nicht zur Zentrale: Wähle ihn neu aus.',
  },
  es: {
    alarm: 'ALARMA EN CURSO',
    noZone: 'Ninguna',
    active: 'Zonas en detección',
    faults: 'Averías',
    none: 'Ninguna',
    battery: 'batería baja',
    tamper: 'sabotaje',
    unreachable: 'inaccesible',
    panel: 'Central',
    offline: 'Inaccesible',
    controlOff: 'El armado desde Gladys está desactivado (configuración).',
    empty: 'Indique la central en la configuración de la integración.',
    unknownArea: 'Esta partición no es de la central: elíjala de nuevo en los ajustes.',
  },
};

const STATE_STYLE = {
  [ARMING_STATES.DISARMED]: { color: WIDGET_COLORS.NEUTRAL, icon: 'shield-off' },
  [ARMING_STATES.ARMING]: { color: WIDGET_COLORS.WARNING, icon: 'clock' },
  [ARMING_STATES.AWAY]: { color: WIDGET_COLORS.SUCCESS, icon: 'shield' },
  [ARMING_STATES.STAY]: { color: WIDGET_COLORS.SUCCESS, icon: 'home' },
  [ARMING_STATES.VACATION]: { color: WIDGET_COLORS.SUCCESS, icon: 'briefcase' },
};
const UNKNOWN_STYLE = { color: WIDGET_COLORS.NEUTRAL, icon: 'help-circle' };

// The state a command leads to, to mark the current one.
const STATE_OF_COMMAND = {
  away: ARMING_STATES.AWAY,
  stay: ARMING_STATES.STAY,
  disarm: ARMING_STATES.DISARMED,
};
const COMMAND_ICONS = { away: 'lock', stay: 'home', disarm: 'unlock' };

// Areas listed in the status block, the other rows keep their place.
const MAX_AREAS = 6;

const clip = (value, max = 40) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

// A boolean setting may arrive as a string; absent means shown.
const shown = (value) => value !== false && value !== 'false';

export function readSettings(settings = {}) {
  return {
    area: typeof settings.area === 'string' && settings.area ? settings.area : null,
    zones: shown(settings.show_zones),
    faults: shown(settings.show_faults),
    buttons: shown(settings.show_buttons),
  };
}

function faultsText(view, t) {
  const parts = [];
  if (view.lowBattery > 0) parts.push(`${view.lowBattery} ${t.battery}`);
  if (view.tamper > 0) parts.push(`${view.tamper} ${t.tamper}`);
  if (view.unreachable > 0) parts.push(`${view.unreachable} ${t.unreachable}`);
  return parts.length > 0 ? clip(parts.join(', ')) : null;
}

function statusItems(view, t, show) {
  const items = view.areas.slice(0, MAX_AREAS).map((area) => {
    // An alarm stays red, even when the panel stops answering (a cut panel).
    if (area.alarm) {
      return { label: clip(area.name), value: t.alarm, color: WIDGET_COLORS.DANGER, icon: 'bell' };
    }
    if (!view.online) {
      // The last mode read, greyed: the panel no longer answers.
      return {
        label: clip(area.name),
        value: clip(area.stateLabel),
        color: WIDGET_COLORS.NEUTRAL,
        icon: 'help-circle',
      };
    }
    const style = STATE_STYLE[area.state] ?? UNKNOWN_STYLE;
    return {
      label: clip(area.name),
      value: clip(area.stateLabel),
      color: style.color,
      icon: style.icon,
    };
  });
  if (show.zones) {
    items.push({
      label: t.active,
      value:
        view.active.length > 0
          ? clip(`(${view.active.length}) ${view.active.join(', ')}`)
          : t.noZone,
      color: view.active.length > 0 ? WIDGET_COLORS.INFO : WIDGET_COLORS.SUCCESS,
      icon: view.active.length > 0 ? 'activity' : 'check',
    });
  }
  if (show.faults) {
    const faults = faultsText(view, t);
    items.push({
      label: t.faults,
      value: faults ?? t.none,
      color: faults ? WIDGET_COLORS.WARNING : WIDGET_COLORS.SUCCESS,
      icon: faults ? 'alert-circle' : 'check',
    });
  }
  if (!view.online) {
    items.push({ label: t.panel, value: t.offline, color: WIDGET_COLORS.DANGER, icon: 'wifi-off' });
  }
  return items;
}

function buttons(view, language) {
  const names = pick(COMMAND_NAMES, language);
  const states = new Set(view.areas.map((area) => area.state));
  const current = states.size === 1 ? [...states][0] : null;
  const commands = COMMANDS.filter((command) => command !== 'disarm' || view.canDisarm);
  return commands.map((command) => ({
    type: 'button',
    label: names[command],
    // The current mode is marked by its icon (the primary style does not show in dark mode).
    icon: STATE_OF_COMMAND[command] === current ? 'check-circle' : COMMAND_ICONS[command],
    style: command === 'disarm' ? 'danger' : 'secondary',
    action: {
      key: command,
      params: { command },
      ...(command === 'disarm' ? { confirm: true } : {}),
    },
  }));
}

export function alarmContent(hub, { language = 'en', settings = {} } = {}) {
  const t = TEXT[language] ?? TEXT.en;
  const show = readSettings(settings);
  let view;
  try {
    view = hub.view(language, show.area);
  } catch (err) {
    if (!(err instanceof UserError)) throw err;
    return {
      ttl_seconds: 60,
      components: [{ type: 'text', variant: 'body', text: t.unknownArea }],
    };
  }
  if (!view) {
    // Never read: why, in the words of the connection status.
    const status = hub.connectionStatus();
    const text = hub.client && !status.ok ? (status.text[language] ?? status.text.en) : t.empty;
    return { ttl_seconds: 60, components: [{ type: 'text', variant: 'body', text }] };
  }
  const components = [
    { type: 'text', variant: 'heading', text: clip(view.title) },
    { type: 'status', items: statusItems(view, t, show) },
  ];
  if (show.buttons) {
    if (view.canArm) components.push(...buttons(view, language));
    else components.push({ type: 'text', variant: 'caption', text: t.controlOff });
  }
  return { ttl_seconds: 30, components };
}

export const WIDGETS = {
  [WIDGET_KEY]: {
    get: (hub, request) => alarmContent(hub, request),
    async action(hub, { params = {}, settings = {} }) {
      const command = String(params.command ?? '');
      if (!COMMANDS.includes(command)) throw new UserError(MESSAGES.failed);
      await hub.setMode(command, { area: readSettings(settings).area, origin: 'widget' });
      return commandDone(command);
    },
  },
};

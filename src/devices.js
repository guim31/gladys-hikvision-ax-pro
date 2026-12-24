// -----------------------------------------------------------------------------
// The Gladys devices of an AX PRO panel and the values of their features,
// pure functions of the data parsed by src/axpro/model.js.
//
// External ids: `<type>:<serial of the panel>-<id given by the panel>`, type
// `area` (a subsystem) or `zone`. Feature keys are permanent: never rename one.
//
//   - an area: mode (text/select, always read-only: the alarm is armed from
//     the widget and the scene action, as the configuration allows, never like
//     a switch nor by a voice assistant), alarm in progress, panel reachable;
//   - a zone: what its detector sees (opening: 0 open / 1 closed as Gladys
//     wants it, motion, smoke, water leak, CO, or "triggered"), alarm in
//     progress, then what the zone reports: tamper, battery level and low
//     battery, radio signal, temperature, humidity, detector reachable.
//
// Every feature is read-only. The panel is read by the container's own timer
// (should_poll: false, GladysAssistant/Gladys#3198).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
} from '@gladysassistant/integration-sdk';
import { ARMING_STATES, ZONE_KINDS, batteryLow, zoneDetecting } from './axpro/model.js';
import { FEATURE_NAMES, STATE_NAMES, WORDS, pick } from './texts.js';

export const AREA_TYPE = 'area';
export const ZONE_TYPE = 'zone';

export const AREA_KEYS = Object.freeze({
  STATE: 'state',
  ALARM: 'alarm',
  PANEL_ONLINE: 'panel_online',
});

export const ZONE_KEYS = Object.freeze({
  ALARM: 'alarm',
  TAMPER: 'tamper',
  BATTERY: 'battery',
  BATTERY_LOW: 'battery_low',
  SIGNAL: 'signal',
  TEMPERATURE: 'temperature',
  HUMIDITY: 'humidity',
  ONLINE: 'online',
});

// The detection feature of a zone, by kind: its key and its Gladys couple.
// Opening sensor: 0 = open, 1 = closed (OPENING_SENSOR_STATE of the core).
export const DETECTION = Object.freeze({
  [ZONE_KINDS.OPENING]: { key: 'opening', category: C.OPENING_SENSOR, type: T.SENSOR.BINARY },
  [ZONE_KINDS.MOTION]: { key: 'motion', category: C.MOTION_SENSOR, type: T.SENSOR.BINARY },
  [ZONE_KINDS.SMOKE]: { key: 'smoke', category: C.SMOKE_SENSOR, type: T.SENSOR.BINARY },
  [ZONE_KINDS.LEAK]: { key: 'leak', category: C.LEAK_SENSOR, type: T.SENSOR.BINARY },
  [ZONE_KINDS.CO]: { key: 'co', category: C.CO_SENSOR, type: T.SENSOR.BINARY },
  [ZONE_KINDS.OTHER]: { key: 'triggered', category: C.INPUT, type: T.INPUT.BINARY },
});

// Radio signal as the panel gives it (Hik-Connect shows the same number).
const SIGNAL_MAX = 255;

export const areaIds = (gladys, serial, id) => gladys.externalIds(AREA_TYPE, `${serial}-${id}`);
export const zoneIds = (gladys, serial, id) => gladys.externalIds(ZONE_TYPE, `${serial}-${id}`);

function feature(ids, key, language, category, type, extra = {}) {
  return {
    name: pick(FEATURE_NAMES, language)[key],
    external_id: ids.feature(key),
    category,
    type,
    min: 0,
    max: 1,
    read_only: true,
    has_feedback: false,
    keep_history: true,
    ...extra,
  };
}

const binary = (ids, key, language, category = C.INPUT, type = T.INPUT.BINARY) =>
  feature(ids, key, language, category, type);

/** The display name of an area: its name, or "Partition 2". */
export function areaName(area, language) {
  return area.name ?? `${pick(WORDS, language).area} ${area.id}`;
}

/** The display name of a zone: its name, or "Zone 3" (the panel counts from 0, its pages from 1). */
export function zoneName(zone, language) {
  return zone.name ?? `${pick(WORDS, language).zone} ${zone.id + 1}`;
}

const clip = (text, max = 80) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The device of an area. */
export function buildAreaDevice(gladys, panel, area, language) {
  const ids = areaIds(gladys, panel.serial, area.id);
  const states = pick(STATE_NAMES, language);
  return {
    name: clip(`AX PRO ${areaName(area, language)}`),
    external_id: ids.device,
    model: panel.model ? `Hikvision ${panel.model}` : 'Hikvision AX PRO',
    should_poll: false,
    features: [
      feature(ids, AREA_KEYS.STATE, language, C.TEXT, T.TEXT.SELECT, {
        max: 0,
        supported_options: Object.values(ARMING_STATES).map((value, index) => ({
          value,
          label: states[value],
          sort_order: index,
        })),
      }),
      binary(ids, AREA_KEYS.ALARM, language),
      binary(ids, AREA_KEYS.PANEL_ONLINE, language),
    ],
  };
}

/** The optional features a zone report shows, by feature key. */
export function zoneShape(zone) {
  const shape = new Set();
  if (zone.tamper !== null) shape.add(ZONE_KEYS.TAMPER);
  if (zone.chargeValue !== null) shape.add(ZONE_KEYS.BATTERY);
  if (zone.charge !== null) shape.add(ZONE_KEYS.BATTERY_LOW);
  if (zone.signal !== null) shape.add(ZONE_KEYS.SIGNAL);
  if (zone.temperature !== null) shape.add(ZONE_KEYS.TEMPERATURE);
  if (zone.humidity !== null) shape.add(ZONE_KEYS.HUMIDITY);
  if (zone.reachable !== null) shape.add(ZONE_KEYS.ONLINE);
  return shape;
}

/**
 * The device of a zone. `shape`: the optional features it ever reported
 * (the hub keeps them, so a value missing from one report does not change
 * the structure and make Gladys offer an update).
 */
export function buildZoneDevice(gladys, panel, zone, language, shape = zoneShape(zone)) {
  const ids = zoneIds(gladys, panel.serial, zone.id);
  const detection = DETECTION[zone.kind];
  const features = [
    binary(ids, detection.key, language, detection.category, detection.type),
    binary(ids, ZONE_KEYS.ALARM, language),
  ];
  if (shape.has(ZONE_KEYS.TAMPER)) {
    features.push(binary(ids, ZONE_KEYS.TAMPER, language, C.TAMPER, T.TAMPER.BINARY));
  }
  if (shape.has(ZONE_KEYS.BATTERY)) {
    features.push(
      feature(ids, ZONE_KEYS.BATTERY, language, C.BATTERY, T.BATTERY.INTEGER, {
        unit: U.PERCENT,
        max: 100,
      }),
    );
  }
  if (shape.has(ZONE_KEYS.BATTERY_LOW)) {
    features.push(
      binary(ids, ZONE_KEYS.BATTERY_LOW, language, C.BATTERY_LOW, T.BATTERY_LOW.BINARY),
    );
  }
  if (shape.has(ZONE_KEYS.SIGNAL)) {
    features.push(
      feature(ids, ZONE_KEYS.SIGNAL, language, C.SIGNAL, T.SENSOR.INTEGER, { max: SIGNAL_MAX }),
    );
  }
  if (shape.has(ZONE_KEYS.TEMPERATURE)) {
    features.push(
      feature(ids, ZONE_KEYS.TEMPERATURE, language, C.TEMPERATURE_SENSOR, T.SENSOR.DECIMAL, {
        unit: U.CELSIUS,
        min: -40,
        max: 85,
      }),
    );
  }
  if (shape.has(ZONE_KEYS.HUMIDITY)) {
    features.push(
      feature(ids, ZONE_KEYS.HUMIDITY, language, C.HUMIDITY_SENSOR, T.SENSOR.DECIMAL, {
        unit: U.PERCENT,
        max: 100,
      }),
    );
  }
  if (shape.has(ZONE_KEYS.ONLINE)) features.push(binary(ids, ZONE_KEYS.ONLINE, language));
  return {
    name: clip(zoneName(zone, language)),
    external_id: ids.device,
    model: zone.detectorType ? `Hikvision AX PRO (${zone.detectorType})` : 'Hikvision AX PRO',
    should_poll: false,
    features,
  };
}

const bit = (value) => (value ? 1 : 0);

/** The values of an area, by feature key: a number, `{ text }`, or absent when unknown. */
export function areaValues(area, online) {
  const values = { [AREA_KEYS.PANEL_ONLINE]: bit(online) };
  if (!online) return values;
  if (area.state) values[AREA_KEYS.STATE] = { text: area.state };
  values[AREA_KEYS.ALARM] = bit(area.alarm);
  return values;
}

/** The values of a zone, by feature key. */
export function zoneValues(zone) {
  const values = {};
  // A detector the panel cannot reach tells nothing of what it sees.
  const detecting = zone.reachable === false ? null : zoneDetecting(zone);
  if (detecting !== null) {
    const key = DETECTION[zone.kind].key;
    // Gladys: an opening sensor is 1 when CLOSED.
    values[key] = zone.kind === ZONE_KINDS.OPENING ? bit(!detecting) : bit(detecting);
  }
  if (zone.alarm !== null) values[ZONE_KEYS.ALARM] = bit(zone.alarm);
  if (zone.tamper !== null) values[ZONE_KEYS.TAMPER] = bit(zone.tamper);
  if (zone.chargeValue !== null) {
    values[ZONE_KEYS.BATTERY] = Math.max(0, Math.min(100, zone.chargeValue));
  }
  const low = batteryLow(zone);
  if (low !== null) values[ZONE_KEYS.BATTERY_LOW] = bit(low);
  if (zone.signal !== null)
    values[ZONE_KEYS.SIGNAL] = Math.max(0, Math.min(SIGNAL_MAX, zone.signal));
  if (zone.temperature !== null) values[ZONE_KEYS.TEMPERATURE] = zone.temperature;
  if (zone.humidity !== null) values[ZONE_KEYS.HUMIDITY] = zone.humidity;
  if (zone.reachable !== null) values[ZONE_KEYS.ONLINE] = bit(zone.reachable);
  return values;
}

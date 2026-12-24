// -----------------------------------------------------------------------------
// ISAPI answers of the AX PRO → plain objects. Shapes taken from the Home
// Assistant integration petrleocompel/hikaxpro_hacs (MIT; its model.py and the
// payloads of its tests), which follows the published panels.
//
//   GET /ISAPI/SecurityCP/status/subSystems → { SubSysList: [{ SubSys: {
//       id, arming: away|stay|vacation|disarm|arming, alarm, enabled, name?,
//       delayTime? } }] }
//   GET /ISAPI/SecurityCP/status/zones → { ZoneList: [{ Zone: { id, name,
//       status: online|trigger|offline|breakDown|heartbeatAbnormal|notRelated,
//       magnetOpenStatus?, tamperEvident?, alarm?, bypassed?, charge?,
//       chargeValue?, signal?, temperature?, humidity?, subSystemNo,
//       detectorType, zoneAttrib, model?, version? } }] }
//   GET /ISAPI/System/deviceInfo → XML DeviceInfo (deviceName, model,
//       serialNumber, firmwareVersion, macAddress)
// Unknown values are tolerated: a new firmware may add some.
// -----------------------------------------------------------------------------

import { xmlValue } from './auth.js';

// Values of the subsystem state, as published in the Gladys feature and the
// scene triggers: permanent once released.
export const ARMING_STATES = Object.freeze({
  DISARMED: 'disarmed',
  AWAY: 'away',
  STAY: 'stay',
  VACATION: 'vacation',
  // Exit delay running.
  ARMING: 'arming',
});

// The states a subsystem rests in (what the trigger `alarm_mode_changed` tells).
export const SETTLED_STATES = Object.freeze([
  ARMING_STATES.DISARMED,
  ARMING_STATES.AWAY,
  ARMING_STATES.STAY,
  ARMING_STATES.VACATION,
]);

const PANEL_ARMING = {
  disarm: ARMING_STATES.DISARMED,
  away: ARMING_STATES.AWAY,
  stay: ARMING_STATES.STAY,
  vacation: ARMING_STATES.VACATION,
  arming: ARMING_STATES.ARMING,
};

// Commands of the scene action and the widget: permanent once released.
export const COMMANDS = Object.freeze(['away', 'stay', 'disarm']);

// What a zone detects, from its detector type: chooses its Gladys feature.
export const ZONE_KINDS = Object.freeze({
  OPENING: 'opening',
  MOTION: 'motion',
  SMOKE: 'smoke',
  LEAK: 'leak',
  CO: 'co',
  OTHER: 'other',
});

const OPENING_TYPES = new Set([
  'magneticContact',
  'slimMagneticContact',
  'wirelessExternalMagnetDetector',
  'magnetShockDetector',
  'singleInfraredDetector',
]);
const MOTION_TYPES = new Set([
  'passiveInfraredDetector',
  'pircam',
  'motionDetector',
  'dualTechnologyPirDetector',
  'tripleTechnologyPirDetector',
  'indoorDualTechnologyDetector',
  'wirelesTriTechDetector',
  'curtainInfraredDetector',
  'wirelessPIRCurtainDetector',
  'wirelessDTAMCurtainDetector',
  'wirelessPIRCeilingDetector',
  'wirelessDoublePIRDetector',
  'wireless180PanoramicDetector',
]);
const SMOKE_TYPES = new Set(['smokeDetector', 'wirelessSmokeDetector', 'wirelessHeatDetector']);
const LEAK_TYPES = new Set(['waterDetector', 'waterLeakDetector']);
const CO_TYPES = new Set(['wirelessCODetector']);

// Zone statuses where the detector does not answer the panel.
const UNREACHABLE = new Set(['offline', 'breakDown', 'heartbeatAbnormal']);

const int = (value) => (Number.isInteger(value) ? value : null);
const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const bool = (value) => (typeof value === 'boolean' ? value : null);
const str = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

export function zoneKind(detectorType) {
  if (OPENING_TYPES.has(detectorType)) return ZONE_KINDS.OPENING;
  if (MOTION_TYPES.has(detectorType)) return ZONE_KINDS.MOTION;
  if (SMOKE_TYPES.has(detectorType)) return ZONE_KINDS.SMOKE;
  if (LEAK_TYPES.has(detectorType)) return ZONE_KINDS.LEAK;
  if (CO_TYPES.has(detectorType)) return ZONE_KINDS.CO;
  return ZONE_KINDS.OTHER;
}

/** DeviceInfo XML → { name, model, serial, firmware, mac }; null without a serial. */
export function parseDeviceInfo(xml) {
  const serial = xmlValue(xml, 'serialNumber');
  if (!serial) return null;
  return {
    name: xmlValue(xml, 'deviceName'),
    model: xmlValue(xml, 'model'),
    serial,
    firmware: xmlValue(xml, 'firmwareVersion'),
    mac: xmlValue(xml, 'macAddress'),
  };
}

/**
 * The enabled subsystems, by id; `state` null when the panel says something
 * unknown. null when the answer has no list of subsystems: a panel has at
 * least one, and an empty read must not erase what is known.
 */
export function parseSubSystems(json) {
  if (!Array.isArray(json?.SubSysList) || json.SubSysList.length === 0) return null;
  const list = json.SubSysList;
  const subsystems = [];
  for (const entry of list) {
    const sub = entry?.SubSys;
    const id = int(sub?.id);
    if (id === null || sub.enabled === false) continue;
    subsystems.push({
      id,
      name: str(sub.name),
      state: PANEL_ARMING[sub.arming] ?? null,
      raw: typeof sub.arming === 'string' ? sub.arming.slice(0, 30) : null,
      alarm: sub.alarm === true,
    });
  }
  return subsystems.sort((a, b) => a.id - b.id);
}

/** The zones, by id; null when the answer is not a list of zones (none: `{}` or []). */
export function parseZones(json) {
  if (!json || typeof json !== 'object') return null;
  if (json.ZoneList !== undefined && !Array.isArray(json.ZoneList)) return null;
  const list = json.ZoneList ?? [];
  const zones = [];
  for (const entry of list) {
    const zone = entry?.Zone;
    const id = int(zone?.id);
    if (id === null || zone.status === 'notRelated') continue;
    const detectorType = str(zone.detectorType);
    const status = str(zone.status);
    zones.push({
      id,
      name: str(zone.name),
      subsystem: int(zone.subSystemNo),
      detectorType,
      kind: zoneKind(detectorType),
      model: str(zone.model),
      wireless: zone.zoneAttrib === 'wireless',
      status,
      reachable: status === null ? null : !UNREACHABLE.has(status),
      triggered: status === 'trigger',
      open: bool(zone.magnetOpenStatus),
      alarm: bool(zone.alarm),
      tamper: bool(zone.tamperEvident),
      bypassed: bool(zone.bypassed),
      charge: str(zone.charge),
      chargeValue: int(zone.chargeValue),
      signal: int(zone.signal),
      temperature: num(zone.temperature),
      humidity: num(zone.humidity),
    });
  }
  return zones.sort((a, b) => a.id - b.id);
}

/** Is this zone detecting (door open, motion, smoke…)? null when unknown. */
export function zoneDetecting(zone) {
  if (zone.kind === ZONE_KINDS.OPENING && zone.open !== null) return zone.open;
  if (zone.status === null) return null;
  return zone.triggered;
}

/** Is the battery of a zone low? null for a zone without battery report. */
export function batteryLow(zone) {
  if (zone.charge === null) return null;
  return zone.charge !== 'normal';
}

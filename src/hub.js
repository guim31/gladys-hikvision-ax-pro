// -----------------------------------------------------------------------------
// The hub: one Hikvision AX PRO panel, read on the local network by the
// container's own timer (every 10, 30 or 60 seconds, 30 by default as Home
// Assistant): the state of its areas (subsystems) and of its zones, two
// requests per read; its identity (deviceInfo) at the start and on a scan.
// The panel pushes nothing the integration could use (Home Assistant came to
// the same conclusion): an alarm or an arming is seen at the next read.
//
//   - States go through publishChangedStates (only the changes, plus a
//     heartbeat every 6 hours: the front shows "no recent value" past 48
//     hours), and only for the devices the user added. The panel is read even
//     before: the widget and the scene triggers use it.
//   - Scene triggers: `alarm_triggered` when an area goes into alarm,
//     `alarm_mode_changed` when it settles in another mode. Nothing fires on
//     the first read (a restart is not an event).
//   - A refused user or password stops the reads until the configuration
//     changes (or a scan, or "Test the connection"): every refused login
//     counts towards the lock of the user by the panel.
//   - Commands (widget, scene action): arm away or stay, disarm, as far as
//     "Arming from Gladys" allows; never from a device feature.
//
// Logs: info keeps the lifecycle (connected, panel lost and back, alarms,
// mode changes, user commands); a problem that repeats is logged once, and
// once when it clears; the rest goes to debug (LOG_LEVEL=debug). Never the
// password, the session cookie, nor the Digest answer.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { accessOf, missingSettings } from './config.js';
import {
  AREA_KEYS,
  areaIds,
  areaName,
  areaValues,
  buildAreaDevice,
  buildZoneDevice,
  zoneIds,
  zoneName,
  zoneShape,
  zoneValues,
} from './devices.js';
import { ALL_SUBSYSTEMS, AxProClient, ERROR_KINDS } from './axpro/client.js';
import {
  SETTLED_STATES,
  batteryLow,
  parseDeviceInfo,
  parseSubSystems,
  parseZones,
  zoneDetecting,
} from './axpro/model.js';
import { CONNECTION_TEXT, MESSAGES, STATE_NAMES, connectedReport, pick } from './texts.js';

const logger = createLogger({ name: 'axpro-hub' });

export const WIDGET_KEY = 'alarm';

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  ALARM: 'alarm_triggered',
  MODE: 'alarm_mode_changed',
});

export const HUB_TIMINGS = {
  heartbeatMs: 6 * 60 * 60_000,
  // Tests only: a period shorter than the configuration allows.
  periodMs: null,
};

export class UserError extends Error {
  /** @param {object} text a multi-language message, shown to the user in red */
  constructor(text) {
    super(text.en);
    // The SDK sends `message` back to Gladys, which shows the user's language.
    this.message = text;
    this.text = text;
  }
}

/** The user-facing text of a failure of the panel. */
export function failureText(err) {
  if (err instanceof UserError) return err.text;
  switch (err?.kind) {
    case ERROR_KINDS.AUTH:
      return CONNECTION_TEXT.authRefused;
    case ERROR_KINDS.LOCKED:
      return CONNECTION_TEXT.locked;
    case ERROR_KINDS.LOGIN_FAILED:
      return CONNECTION_TEXT.loginFailed;
    case ERROR_KINDS.NETWORK:
      return CONNECTION_TEXT.unreachable;
    case ERROR_KINDS.PROTOCOL:
      return CONNECTION_TEXT.protocol;
    case ERROR_KINDS.REFUSED:
      return err.sub === 'lowPrivilege' ? MESSAGES.lowPrivilege : MESSAGES.refused;
    default:
      return MESSAGES.failed;
  }
}

const asState = (externalId, value) =>
  value !== null && typeof value === 'object'
    ? { device_feature_external_id: externalId, text: value.text }
    : { device_feature_external_id: externalId, state: value };

const clip = (text, max = 200) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export class AxProHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {Function} [options.request] HTTP seam (src/axpro/http.js)
   * @param {boolean} [options.timers] the periodic read (off in most tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, request, timers = true, timings, now }) {
    this.gladys = gladys;
    this.request = request;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.config = null;
    this.client = null;
    this.panel = null;
    this.areas = new Map();
    this.zones = new Map();
    this.zoneShapes = new Map();
    this.online = false;
    this.discovered = false;
    this.refused = null;
    this.lastReadAt = null;
    this.lastError = null;
    this.reading = null;
    this.timer = null;
    this.stopped = false;
    this.connection = null;
    this.structure = null;
    /** Problems already logged, by key: their repeats go to debug. */
    this.warned = new Set();
  }

  get language() {
    return this.config?.language ?? 'fr';
  }

  // --- Logs --------------------------------------------------------------------

  /** Log a problem once (`level` warn or info), its repeats at debug. */
  problem(key, message, level = 'warn') {
    if (this.warned.has(key)) {
      logger.debug(message);
      return;
    }
    this.warned.add(key);
    logger[level](message);
  }

  /** The problem `key` is gone: say so once, the next occurrence logs again. */
  resolved(key, message) {
    if (this.warned.delete(key) && message) logger.info(message);
  }

  // --- Lifecycle ---------------------------------------------------------------

  async start(config) {
    this.config = config;
    this.client = this.createClient();
    this.schedule();
    if (!this.client) {
      logger.info('Panel not configured yet');
      await this.publishConnection();
      return;
    }
    await this.discover();
  }

  createClient() {
    if (missingSettings(this.config).length > 0) return null;
    return new AxProClient({
      host: this.config.host,
      username: this.config.username,
      password: this.config.password,
      auth: this.config.auth,
      request: this.request,
      now: this.now,
    });
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    const changed = accessOf(config) !== accessOf(this.config ?? {});
    this.config = config;
    this.gladys.forgetPublishedStates?.();
    this.connection = null;
    this.structure = null;
    if (changed) {
      await this.restart();
      return;
    }
    if (this.discovered) {
      await this.publishDevices();
      await this.publishAllStates();
    }
    await this.publishConnection();
  }

  /** New address or credentials: a new client, everything read again. */
  async restart() {
    const previous = this.client;
    // Everything of the old settings goes at once, before any await: a timer
    // read must never mix the new client with the old panel.
    this.client = this.createClient();
    this.refused = null;
    this.lastError = null;
    this.warned.clear();
    this.discovered = false;
    this.online = false;
    this.panel = null;
    this.areas = new Map();
    this.zones = new Map();
    this.zoneShapes = new Map();
    // A read of the previous client is dropped when it ends (readPanel);
    // wait for it, then close its session without waiting for the old panel.
    await this.reading?.catch(() => {});
    previous?.logout().catch(() => {});
    this.schedule();
    if (!this.client) {
      await this.publishConnection();
      return;
    }
    await this.discover();
  }

  async reconfigure(config) {
    const previous = this.config;
    if (accessOf(config) !== accessOf(previous ?? {})) {
      this.config = config;
      logger.info('Panel settings changed in the configuration');
      await this.restart();
      this.nudgeWidget();
      return;
    }
    this.config = config;
    if (previous?.refreshMs !== config.refreshMs) this.schedule();
    if (previous?.language !== config.language && this.discovered) {
      // Names of new devices; Gladys keeps those of the devices already added.
      this.structure = null;
      await this.publishDevices();
    }
    this.nudgeWidget();
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = null;
    await this.reading?.catch(() => {});
    await this.client?.logout();
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.timersEnabled || this.stopped) return;
    this.timer = setTimeout(
      async () => {
        this.timer = null;
        try {
          await this.refresh();
        } catch (err) {
          logger.debug(`Read failed: ${err.message}`);
        } finally {
          this.schedule();
        }
      },
      this.timings.periodMs ?? this.config?.refreshMs ?? 30_000,
    );
    this.timer.unref?.();
  }

  // --- Reading the panel -------------------------------------------------------

  canRead() {
    return Boolean(this.client) && !this.refused && !this.stopped;
  }

  /** Everything, identity included: the start, a scan, new settings. */
  async discover() {
    if (!this.canRead()) {
      await this.publishConnection();
      return false;
    }
    const ok = await this.read({ full: true });
    if (ok) {
      this.discovered = true;
      await this.publishDevices();
      await this.publishAllStates();
    }
    await this.publishConnection();
    this.nudgeWidget();
    return ok;
  }

  /**
   * The periodic read. `fresh`: a read started now, not one in progress
   * (after a command, whose effect an earlier read cannot show).
   */
  async refresh({ fresh = false } = {}) {
    if (!this.canRead()) return false;
    if (!this.discovered) return this.discover();
    const before = this.widgetSignature();
    const ok = await this.read({ full: false, fresh });
    if (ok) {
      await this.publishDevicesIfChanged();
      await this.publishAllStates();
    }
    if (this.widgetSignature() !== before) this.nudgeWidget();
    await this.publishConnection();
    return ok;
  }

  /** onPoll (a Gladys that polls anyway): a read if the timer has not done one recently. */
  async poll() {
    const period = this.config?.refreshMs ?? 30_000;
    if (this.lastReadAt === null || this.now() - this.lastReadAt >= period * 0.5) {
      return this.refresh();
    }
    await this.publishAllStates();
    return true;
  }

  /**
   * One read at a time: a periodic read joins the one in progress, a full or
   * fresh one waits for it and starts its own.
   */
  async read(options) {
    while (this.reading) {
      if (!options.full && !options.fresh) return this.reading;
      await this.reading.catch(() => {});
    }
    this.reading = this.readPanel(options).finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  async readPanel({ full }) {
    const started = this.now();
    const client = this.client;
    // Settings changed during the read: its results belong to the old ones.
    const outdated = () => client !== this.client || this.stopped;
    const malformed = (what) => {
      const err = new Error(`unexpected ${what} answer`);
      err.kind = ERROR_KINDS.PROTOCOL;
      return err;
    };
    try {
      if (full || !this.panel) {
        const panel = parseDeviceInfo(await client.deviceInfo());
        if (outdated()) return false;
        if (!panel) {
          const err = new Error('deviceInfo without a serial number');
          err.kind = ERROR_KINDS.PROTOCOL;
          throw err;
        }
        if (this.panel && this.panel.serial !== panel.serial) {
          // Another panel at this address: its areas and zones are others.
          logger.info('Another panel answers at this address');
          this.areas = new Map();
          this.zones = new Map();
          this.zoneShapes = new Map();
        }
        this.panel = panel;
      }
      const areas = parseSubSystems(await client.subSystems());
      if (!areas) throw malformed('subsystems');
      const zones = parseZones(await client.zones());
      if (!zones) throw malformed('zones');
      if (outdated()) return false;
      this.lastReadAt = started;
      this.readSucceeded();
      this.applyZones(zones);
      await this.applyAreas(areas);
      return true;
    } catch (err) {
      if (outdated()) return false;
      await this.readFailed(err);
      return false;
    }
  }

  readSucceeded() {
    this.lastError = null;
    if (!this.online) {
      this.online = true;
      if (this.warned.has('panel')) {
        this.resolved('panel', 'The panel answers again');
      } else {
        logger.info(`Connected to the panel (${this.panel?.model ?? 'AX PRO'})`);
      }
    }
  }

  async readFailed(err) {
    this.lastError = err;
    switch (err?.kind) {
      case ERROR_KINDS.AUTH:
        // Trying again with the same settings would lock the user.
        this.refused = err.kind;
        logger.warn(
          'The panel refused the user or the password: reads stopped until the configuration changes',
        );
        break;
      case ERROR_KINDS.LOGIN_FAILED:
        // The login was sent and may have counted as a failure.
        this.refused = err.kind;
        logger.warn(
          `The panel did not accept the login (${err.message}): reads stopped until the configuration changes`,
        );
        break;
      case ERROR_KINDS.LOCKED:
        this.refused = err.kind;
        logger.warn(
          `The panel locked the user after failed logins${
            err.unlockSeconds ? ` (unlock in ${Math.ceil(err.unlockSeconds / 60)} min)` : ''
          }: reads stopped until the configuration changes`,
        );
        break;
      default:
        this.problem('panel', `The panel cannot be read (${err?.message ?? err})`);
    }
    if (this.online) {
      this.online = false;
      await this.sendStates(this.areaStates([AREA_KEYS.PANEL_ONLINE]));
      this.nudgeWidget();
    }
  }

  applyZones(zones) {
    const next = new Map();
    for (const zone of zones) {
      next.set(zone.id, zone);
      const shape = this.zoneShapes.get(zone.id) ?? new Set();
      for (const key of zoneShape(zone)) shape.add(key);
      this.zoneShapes.set(zone.id, shape);
    }
    this.zones = next;
  }

  /**
   * New states of the areas: alarms and mode changes fire the scene triggers.
   * An alarm already in progress at the first read fires too (the container
   * may restart during an intrusion); a mode does not (a restart is not a
   * change). A mode change compares settled modes: an exit delay cancelled
   * (disarmed → exit delay → disarmed) is no change.
   */
  async applyAreas(areas) {
    const next = new Map();
    for (const area of areas) {
      const previous = this.areas.get(area.id);
      if (area.state === null) {
        this.problem(
          `state:${area.raw}`,
          `Unknown arming state "${area.raw}" of area ${area.id}: kept the last one`,
          'info',
        );
        area.state = previous?.state ?? null;
      }
      area.settled = SETTLED_STATES.includes(area.state) ? area.state : (previous?.settled ?? null);
      next.set(area.id, area);
      if (area.alarm && !previous?.alarm) await this.alarmed(area);
      if (!area.alarm && previous?.alarm) logger.info(`Alarm over in area ${area.id}`);
      if (previous?.settled && area.settled !== previous.settled) {
        logger.info(`Area ${area.id} ${area.settled}`);
        await this.fire(TRIGGERS.MODE, {
          area: this.areaExternalId(area.id),
          mode: area.settled,
          name: this.areaLabel(area),
        });
      }
    }
    this.areas = next;
  }

  async alarmed(area) {
    const zones = [...this.zones.values()].filter(
      (zone) => zone.alarm && (zone.subsystem === null || zone.subsystem === area.id),
    );
    logger.info(`ALARM in area ${area.id} (${zones.length} zone(s) in alarm)`);
    await this.fire(TRIGGERS.ALARM, {
      area: this.areaExternalId(area.id),
      name: this.areaLabel(area),
      zones: clip(zones.map((zone) => this.zoneLabel(zone)).join(', ')) || null,
    });
  }

  // --- Devices -----------------------------------------------------------------

  areaExternalId(id) {
    return areaIds(this.gladys, this.panel.serial, id).device;
  }

  /** The name given in Gladys to a device, if the user added it. */
  gladysName(externalId) {
    return (this.gladys.devices ?? []).find((device) => device.external_id === externalId)?.name;
  }

  areaLabel(area, language = this.language) {
    return this.gladysName(this.areaExternalId(area.id)) ?? areaName(area, language);
  }

  zoneLabel(zone, language = this.language) {
    const id = zoneIds(this.gladys, this.panel.serial, zone.id).device;
    return this.gladysName(id) ?? zoneName(zone, language);
  }

  buildDevices() {
    if (!this.discovered || !this.panel) return [];
    return [
      ...[...this.areas.values()].map((area) =>
        buildAreaDevice(this.gladys, this.panel, area, this.language),
      ),
      ...[...this.zones.values()].map((zone) =>
        buildZoneDevice(this.gladys, this.panel, zone, this.language, this.zoneShapes.get(zone.id)),
      ),
    ];
  }

  async publishDevices() {
    const devices = this.buildDevices();
    if (devices.length === 0) return;
    this.structure = JSON.stringify(devices);
    try {
      await this.gladys.publishDiscoveredDevices(devices);
    } catch (err) {
      this.structure = null;
      this.problem('devices', `Devices not published: ${err.message}`);
    }
  }

  async publishDevicesIfChanged() {
    if (JSON.stringify(this.buildDevices()) !== this.structure) await this.publishDevices();
  }

  async rediscover() {
    if (!this.client) {
      await this.publishConnection();
      return;
    }
    // A scan is the user asking: a refused user is tried again, once.
    this.refused = null;
    await this.discover();
  }

  async onDeviceCreated() {
    // The SDK forgot what it had published for this device: send it all now.
    await this.publishAllStates();
    this.nudgeWidget();
  }

  // --- States ------------------------------------------------------------------

  createdIds() {
    return new Set((this.gladys.devices ?? []).map((device) => device.external_id));
  }

  /** The states of the added areas (`keys`: some features only). */
  areaStates(keys = null) {
    if (!this.panel) return [];
    const created = this.createdIds();
    const states = [];
    for (const area of this.areas.values()) {
      const ids = areaIds(this.gladys, this.panel.serial, area.id);
      if (!created.has(ids.device)) continue;
      for (const [key, value] of Object.entries(areaValues(area, this.online))) {
        if (!keys || keys.includes(key)) states.push(asState(ids.feature(key), value));
      }
    }
    return states;
  }

  zoneStates() {
    if (!this.panel || !this.online) return [];
    const created = this.createdIds();
    const states = [];
    for (const zone of this.zones.values()) {
      const ids = zoneIds(this.gladys, this.panel.serial, zone.id);
      if (!created.has(ids.device)) continue;
      for (const [key, value] of Object.entries(zoneValues(zone))) {
        states.push(asState(ids.feature(key), value));
      }
    }
    return states;
  }

  async publishAllStates() {
    await this.sendStates([...this.areaStates(), ...this.zoneStates()]);
  }

  async sendStates(states) {
    if (states.length === 0) return;
    try {
      await this.gladys.publishChangedStates(states, { heartbeat: this.timings.heartbeatMs });
      this.resolved('states', 'States are accepted by Gladys again');
    } catch (err) {
      this.problem('states', `States not published: ${err.message}`);
    }
  }

  // --- Connection status -------------------------------------------------------

  connectionStatus() {
    if (!this.client) return { ok: false, text: CONNECTION_TEXT.notConfigured };
    if (this.refused) return { ok: false, text: failureText({ kind: this.refused }) };
    if (!this.online || !this.discovered) {
      const kind = this.lastError?.kind;
      return {
        ok: false,
        text:
          kind === ERROR_KINDS.PROTOCOL || kind === ERROR_KINDS.REFUSED
            ? CONNECTION_TEXT.protocol
            : CONNECTION_TEXT.unreachable,
      };
    }
    return { ok: true, text: null };
  }

  async publishConnection() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) return;
    try {
      if (status.ok) await this.gladys.setConnectionStatus(true);
      else await this.gladys.setConnectionStatus(false, status.text);
      this.connection = key;
    } catch (err) {
      logger.debug(`Connection status not sent: ${err.message}`);
    }
  }

  nudgeWidget() {
    try {
      this.gladys.requestWidgetRefresh?.(WIDGET_KEY);
    } catch {
      // dropped while disconnected
    }
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
    } catch (err) {
      this.problem(`trigger:${key}`, `Scene trigger ${key} not sent: ${err.message}`);
    }
  }

  // --- Commands ----------------------------------------------------------------

  /** The area a widget or a scene is about: null for all of them. */
  findArea(externalId) {
    if (!externalId) return null;
    for (const area of this.areas.values()) {
      if (this.areaExternalId(area.id) === externalId) return area;
    }
    throw new UserError(MESSAGES.unknownDevice);
  }

  /**
   * Arm or disarm one area (its Gladys external id) or all of them (null), as
   * far as the configuration allows.
   * @returns {Promise<{ state: string|null }>} the state read right after
   */
  async setMode(command, { area: externalId = null, origin }) {
    if (!this.client) throw new UserError(CONNECTION_TEXT.notConfigured);
    if (!this.config.canArm) throw new UserError(MESSAGES.controlOff);
    if (command === 'disarm' && !this.config.canDisarm) throw new UserError(MESSAGES.disarmOff);
    if (this.refused) throw new UserError(failureText({ kind: this.refused }));
    if (!this.discovered && !(await this.discover())) {
      throw new UserError(failureText(this.lastError));
    }
    const area = this.findArea(externalId);
    const id = area ? area.id : ALL_SUBSYSTEMS;
    try {
      if (command === 'disarm') await this.client.disarm(id);
      else await this.client.arm(id, command);
    } catch (err) {
      logger.warn(`Command ${command} refused by the panel (${err.message})`);
      if (
        err.kind === ERROR_KINDS.AUTH ||
        err.kind === ERROR_KINDS.LOCKED ||
        err.kind === ERROR_KINDS.LOGIN_FAILED
      ) {
        await this.readFailed(err);
        await this.publishConnection();
      }
      throw new UserError(failureText(err));
    }
    logger.info(
      `Command ${command} (${area ? `area ${area.id}` : 'all areas'}) sent from the ${origin}`,
    );
    await this.refresh({ fresh: true });
    this.nudgeWidget();
    const states = area
      ? [this.areas.get(area.id)?.state]
      : [...this.areas.values()].map((entry) => entry.state);
    const distinct = [...new Set(states.filter(Boolean))];
    return { state: distinct.length > 0 ? distinct.join(',') : null };
  }

  // --- Actions -----------------------------------------------------------------

  async testConnection() {
    if (!this.client) throw new UserError(CONNECTION_TEXT.notConfigured);
    // The user asks: a refused user is tried again, once.
    this.refused = null;
    const ok = await this.discover();
    if (!ok) throw new UserError(failureText(this.lastError));
    return connectedReport({
      model: this.panel?.model,
      subsystems: this.areas.size,
      zones: this.zones.size,
    });
  }

  // --- Widget ------------------------------------------------------------------

  /** A fingerprint of what the widget shows. */
  widgetSignature() {
    return JSON.stringify(this.view('en'));
  }

  /**
   * What the widget shows: one area (its Gladys external id) or all of them;
   * null when the panel was never read.
   */
  view(language = this.language, externalId = null) {
    if (!this.client || !this.panel || this.areas.size === 0) return null;
    const area = externalId ? this.findArea(externalId) : null;
    const areas = area ? [area] : [...this.areas.values()];
    const ids = new Set(areas.map((entry) => entry.id));
    const zones = [...this.zones.values()].filter(
      (zone) => area === null || zone.subsystem === null || ids.has(zone.subsystem),
    );
    const names = pick(STATE_NAMES, language);
    return {
      title: area ? this.areaLabel(area, language) : (this.panel.name ?? 'AX PRO'),
      areas: areas.map((entry) => ({
        id: entry.id,
        name: this.areaLabel(entry, language),
        state: entry.state,
        stateLabel: entry.state ? names[entry.state] : '?',
        alarm: entry.alarm,
      })),
      active: zones
        .filter((zone) => zone.reachable !== false && zoneDetecting(zone))
        .map((zone) => this.zoneLabel(zone, language)),
      lowBattery: zones.filter((zone) => batteryLow(zone)).length,
      tamper: zones.filter((zone) => zone.tamper).length,
      unreachable: zones.filter((zone) => zone.reachable === false).length,
      online: this.online,
      canArm: Boolean(this.config?.canArm),
      canDisarm: Boolean(this.config?.canDisarm),
    };
  }
}

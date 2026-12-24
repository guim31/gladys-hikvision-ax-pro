// -----------------------------------------------------------------------------
// The whole integration against the SDK's fake Gladys and the fake AX PRO:
// devices and states, scene triggers, commands and their limits, a refused
// user (the panel must not lock it), an unreachable panel, the container's
// own timer.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { TRIGGERS } from '../src/hub.js';
import { CONNECTION_TEXT, MESSAGES } from '../src/texts.js';
import {
  BASE_CONFIG,
  areaIds,
  createAll,
  createWorld,
  eventsOf,
  zoneIds,
} from './helpers/world.js';

const area = (w, id, key) => w.fake.lastState(areaIds(w.gladys, id).feature(key));
const zone = (w, id, key) => w.fake.lastState(zoneIds(w.gladys, id).feature(key));

test('one device per enabled area and per zone, with the features each zone reports', async (t) => {
  const w = await createWorld({ t });
  const devices = w.fake.discoveredDevices;
  assert.deepEqual(
    devices.map((device) => device.name),
    [
      'AX PRO House',
      'AX PRO Garage',
      'Front door',
      'Living room',
      'Workshop',
      'Kitchen smoke',
      'Bedroom window',
    ],
  );
  const keys = (index) => devices[index].features.map((f) => f.external_id.split(':').pop());
  assert.deepEqual(keys(0), ['state', 'alarm', 'panel_online']);
  assert.deepEqual(keys(2), [
    'opening',
    'alarm',
    'tamper',
    'battery',
    'battery_low',
    'signal',
    'temperature',
    'online',
  ]);
  // The wired PIR has no battery, no radio.
  assert.deepEqual(keys(4), ['motion', 'alarm', 'tamper', 'online']);
  assert.equal(devices[5].features[0].category, 'smoke-sensor');
  for (const device of devices) {
    assert.equal(device.should_poll, false);
    for (const feature of device.features) assert.equal(feature.read_only, true);
  }
  assert.deepEqual(w.fake.connectionStatus, { connected: true });
});

test('states are published once the devices are added, the opening sensor as Gladys wants it', async (t) => {
  const w = await createWorld({ t });
  assert.equal(w.fake.states.length, 0, 'nothing before the devices are added');
  await createAll(w);
  assert.equal(area(w, 1, 'state'), 'disarmed');
  assert.equal(area(w, 1, 'alarm'), 0);
  assert.equal(area(w, 1, 'panel_online'), 1);
  // Gladys: opening sensor 1 = closed, 0 = open.
  assert.equal(zone(w, 0, 'opening'), 1);
  w.panel.zone(0).magnetOpenStatus = true;
  await w.hub.refresh();
  assert.equal(zone(w, 0, 'opening'), 0);
  assert.equal(zone(w, 0, 'battery'), 100);
  assert.equal(zone(w, 0, 'signal'), 121);
  assert.equal(zone(w, 0, 'temperature'), 23);
  // The offline window: battery low, unreachable, and no opening value.
  assert.equal(zone(w, 4, 'battery_low'), 1);
  assert.equal(zone(w, 4, 'online'), 0);
  assert.equal(zone(w, 4, 'opening'), undefined);
  // Motion of the PIR.
  w.panel.zone(1).status = 'trigger';
  await w.hub.refresh();
  assert.equal(zone(w, 1, 'motion'), 1);
});

test('only the changes are published', async (t) => {
  const w = await createWorld({ t });
  await createAll(w);
  const before = w.fake.states.length;
  await w.hub.refresh();
  await w.hub.refresh();
  assert.equal(w.fake.states.length, before);
  w.panel.zone(1).chargeValue = 80;
  await w.hub.refresh();
  assert.equal(w.fake.states.length, before + 1);
});

test('an alarm fires alarm_triggered with the zones in alarm, once', async (t) => {
  const w = await createWorld({ t });
  await createAll(w);
  w.panel.intrusion(0);
  await w.hub.refresh();
  const [event] = eventsOf(w, TRIGGERS.ALARM);
  assert.equal(event.data.area, areaIds(w.gladys, 1).device);
  assert.equal(event.data.zones, 'Front door');
  assert.equal(area(w, 1, 'alarm'), 1);
  assert.equal(zone(w, 0, 'alarm'), 1);
  await w.hub.refresh();
  assert.equal(eventsOf(w, TRIGGERS.ALARM).length, 1, 'once per alarm');
});

test('an alarm already in progress at the start fires (the container may restart during an intrusion), a mode does not', async (t) => {
  const w = await createWorld({ t, connect: false });
  w.panel.intrusion(0);
  w.panel.subsystem(2).arming = 'away';
  await w.gladys.connect();
  await w.app.ready;
  await w.hub.refresh();
  assert.equal(eventsOf(w, TRIGGERS.ALARM).length, 1);
  assert.equal(eventsOf(w, TRIGGERS.MODE).length, 0);
});

test('a mode change fires alarm_mode_changed, the exit delay does not', async (t) => {
  const w = await createWorld({ t });
  w.panel.subsystem(2).arming = 'arming';
  await w.hub.refresh();
  assert.equal(eventsOf(w, TRIGGERS.MODE).length, 0);
  // An exit delay cancelled is no change.
  w.panel.subsystem(2).arming = 'disarm';
  await w.hub.refresh();
  assert.equal(eventsOf(w, TRIGGERS.MODE).length, 0);
  w.panel.subsystem(2).arming = 'arming';
  await w.hub.refresh();
  w.panel.subsystem(2).arming = 'away';
  await w.hub.refresh();
  const events = eventsOf(w, TRIGGERS.MODE);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].data, {
    area: areaIds(w.gladys, 2).device,
    mode: 'away',
    name: 'Garage',
  });
});

test('the scene action arms an area, or all of them, and gives the mode read after', async (t) => {
  const w = await createWorld({ t });
  await createAll(w);
  const ack = await w.fake.sceneAction('set_alarm_mode', {
    mode: 'stay',
    area: areaIds(w.gladys, 2).device,
  });
  assert.equal(ack.success, true);
  assert.equal(ack.data.outputs.state, 'stay');
  assert.deepEqual(w.panel.commands, [{ what: 'arm', id: '2', ways: 'stay' }]);
  assert.equal(area(w, 2, 'state'), 'stay');
  assert.equal(eventsOf(w, TRIGGERS.MODE).length, 1);
  const all = await w.fake.sceneAction('set_alarm_mode', { mode: 'disarm' });
  assert.equal(all.success, true);
  assert.equal(w.panel.commands[1].id, '0xffffffff');
});

test('failures of the scene action are errors, in four languages', async (t) => {
  const w = await createWorld({ t, config: { alarm_control: 'arm' } });
  const disarm = await w.fake.sceneAction('set_alarm_mode', { mode: 'disarm' });
  assert.equal(disarm.success, false);
  assert.equal(disarm.error.fr, MESSAGES.disarmOff.fr);
  const unknown = await w.fake.sceneAction('set_alarm_mode', {
    mode: 'away',
    area: zoneIds(w.gladys, 0).device,
  });
  assert.equal(unknown.success, false);
  assert.equal(unknown.error.es, MESSAGES.unknownDevice.es);
  w.panel.zone(0).magnetOpenStatus = true;
  const refused = await w.fake.sceneAction('set_alarm_mode', { mode: 'away' });
  assert.equal(refused.success, false);
  assert.equal(refused.error.de, MESSAGES.refused.de);
  assert.equal(w.panel.commands.length, 0);

  const off = await createWorld({ t, config: { alarm_control: 'off' } });
  const ack = await off.fake.sceneAction('set_alarm_mode', { mode: 'away' });
  assert.equal(ack.success, false);
  assert.equal(ack.error.fr, MESSAGES.controlOff.fr);
  assert.equal(off.panel.commands.length, 0);
});

test('nothing can be set like a switch', async (t) => {
  const w = await createWorld({ t });
  await createAll(w);
  const [device] = w.fake.discoveredDevices;
  const ack = await w.fake.setValue(device, device.features[0], 'away');
  assert.equal(ack.success, false);
  assert.equal(w.panel.commands.length, 0);
});

test('a refused password stops the reads: the panel never locks the user', async (t) => {
  const w = await createWorld({ t, config: { password: 'wrong' }, panel: { lockAfter: 3 } });
  for (let i = 0; i < 10; i += 1) await w.hub.refresh();
  await w.fake.poll(w.fake.discoveredDevices[0] ?? { external_id: 'x', features: [] });
  assert.equal(w.panel.failedLogins, 1);
  assert.equal(w.panel.isLocked(), false);
  assert.deepEqual(w.fake.connectionStatus, {
    connected: false,
    message: CONNECTION_TEXT.authRefused,
  });
  // The right password in the configuration: read again at once.
  await w.fake.configUpdated({ ...w.fake.config, password: BASE_CONFIG.password });
  assert.deepEqual(w.fake.connectionStatus, { connected: true });
  assert.equal(w.fake.discoveredDevices.length, 7);
});

test('a locked user is told, and nothing is tried until the configuration changes', async (t) => {
  const w = await createWorld({ t, connect: false, panel: { lockAfter: 1 } });
  w.panel.lockedUntil = w.clock.now() + 600_000;
  await w.gladys.connect();
  await w.app.ready;
  for (let i = 0; i < 5; i += 1) await w.hub.refresh();
  assert.equal(w.panel.loginAttempts, 1);
  assert.deepEqual(w.fake.connectionStatus, { connected: false, message: CONNECTION_TEXT.locked });
  const test = await w.fake.action('test_connection', {});
  assert.equal(test.success, false);
  assert.equal(test.error.fr, CONNECTION_TEXT.locked.fr);
});

test('an unreachable panel: panel_online 0, a status, then back', async (t) => {
  const w = await createWorld({ t });
  await createAll(w);
  w.panel.down = true;
  await w.hub.refresh();
  assert.equal(area(w, 1, 'panel_online'), 0);
  assert.deepEqual(w.fake.connectionStatus, {
    connected: false,
    message: CONNECTION_TEXT.unreachable,
  });
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.equal(ack.error.fr, CONNECTION_TEXT.unreachable.fr);
  w.panel.down = false;
  await w.hub.refresh();
  assert.equal(area(w, 1, 'panel_online'), 1);
  assert.deepEqual(w.fake.connectionStatus, { connected: true });
  const ok = await w.fake.action('test_connection', {});
  assert.equal(ok.success, true);
  assert.match(ok.data.message.fr, /DS-PWA96-M-WE : 2 partition\(s\), 5 zone\(s\)/);
});

test('without settings, the integration says what is missing and reads nothing', async (t) => {
  const w = await createWorld({ t, config: { host: '', password: '' } });
  assert.equal(w.panel.requests.length, 0);
  assert.deepEqual(w.fake.connectionStatus, {
    connected: false,
    message: CONNECTION_TEXT.notConfigured,
  });
  const ack = await w.fake.sceneAction('set_alarm_mode', { mode: 'away' });
  assert.equal(ack.success, false);
});

test('the container reads the panel on its own timer, without any poll from Gladys', async (t) => {
  const w = await createWorld({ t, timers: true, timings: { periodMs: 30 } });
  await createAll(w);
  w.panel.subsystem(1).arming = 'away';
  await sleep(200);
  assert.equal(area(w, 1, 'state'), 'away');
  assert.ok(
    w.panel.requests.filter((r) => r.path.endsWith('/subSystems')).length >= 3,
    'several reads',
  );
});

test('a reconnection of Gladys publishes everything again', async (t) => {
  const w = await createWorld({ t });
  await createAll(w);
  const before = w.fake.states.length;
  await w.gladys.disconnect();
  await w.gladys.connect();
  assert.ok(w.fake.states.length > before);
});

test('a stop closes the session on the panel', async (t) => {
  const w = await createWorld({ t });
  assert.equal(w.panel.sessions.size, 1);
  await w.app.stop();
  assert.equal(w.panel.sessions.size, 0);
});

test('a login refused with HTTP 200 stops the reads at once', async (t) => {
  const w = await createWorld({
    t,
    config: { password: 'wrong' },
    panel: { lockAfter: 3 },
    connect: false,
  });
  w.panel.quirks.loginRefusedWith200 = true;
  await w.gladys.connect();
  await w.app.ready;
  for (let i = 0; i < 10; i += 1) await w.hub.refresh();
  assert.equal(w.panel.loginAttempts, 1);
  assert.deepEqual(w.fake.connectionStatus, {
    connected: false,
    message: CONNECTION_TEXT.authRefused,
  });
});

test('a login answered without a session is not sent again', async (t) => {
  const w = await createWorld({ t, connect: false });
  w.panel.quirks.loginNoSession = true;
  await w.gladys.connect();
  await w.app.ready;
  for (let i = 0; i < 10; i += 1) await w.hub.refresh();
  assert.equal(w.panel.loginAttempts, 1);
  assert.deepEqual(w.fake.connectionStatus, {
    connected: false,
    message: CONNECTION_TEXT.loginFailed,
  });
});

test('Digest: a refused password stops the reads too', async (t) => {
  const w = await createWorld({ t, config: { auth_method: 'digest', password: 'wrong' } });
  for (let i = 0; i < 10; i += 1) await w.hub.refresh();
  assert.equal(w.panel.failedLogins, 1);
  assert.deepEqual(w.fake.connectionStatus, {
    connected: false,
    message: CONNECTION_TEXT.authRefused,
  });
});

test('a command is a success only on a clear success answer', async (t) => {
  const w = await createWorld({ t });
  w.panel.quirks.controlRedirect = true;
  const redirect = await w.fake.sceneAction('set_alarm_mode', { mode: 'away' });
  assert.equal(redirect.success, false);
  w.panel.quirks = { controlNoStatus: true };
  const empty = await w.fake.sceneAction('set_alarm_mode', { mode: 'away' });
  assert.equal(empty.success, false);
  assert.equal(empty.error.fr, CONNECTION_TEXT.protocol.fr);
});

test('the mode after a command is read after it, not from a read in progress', async (t) => {
  const w = await createWorld({ t });
  w.panel.statusDelayMs = 50;
  const reading = w.hub.refresh();
  await new Promise((resolve) => setTimeout(resolve, 10));
  const ack = await w.fake.sceneAction('set_alarm_mode', {
    mode: 'away',
    area: areaIds(w.gladys, 1).device,
  });
  await reading;
  assert.equal(ack.data.outputs.state, 'away');
});

test('an answer without subsystems keeps what is known', async (t) => {
  const w = await createWorld({ t });
  w.panel.quirks.noSubsystemList = true;
  await w.hub.refresh();
  assert.equal(w.hub.areas.size, 2);
  w.panel.quirks = {};
  w.panel.intrusion(0);
  await w.hub.refresh();
  assert.equal(eventsOf(w, TRIGGERS.ALARM).length, 1);
});

test('a read started before a change of settings is dropped', async (t) => {
  const w = await createWorld({ t });
  w.panel.statusDelayMs = 50;
  const reading = w.hub.refresh();
  await new Promise((resolve) => setTimeout(resolve, 10));
  w.panel.statusDelayMs = 0;
  await w.fake.configUpdated({ ...w.fake.config, password: 'wrong' });
  await reading;
  assert.equal(w.hub.refused, 'auth');
  assert.equal(w.panel.sessions.size, 0, 'the session of the old settings is closed');
});

test('the panel receives the user level of an administrator', async (t) => {
  const w = await createWorld({ t });
  assert.ok(w.panel.userLevels.length > 0);
  const loginPost = w.panel.requests.findIndex((r) => r.path === '/ISAPI/Security/sessionLogin');
  assert.ok(w.panel.userLevels.every((level, index) => index === loginPost || level === '1'));
});

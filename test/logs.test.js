// -----------------------------------------------------------------------------
// What the integration writes at the default level (info): the lifecycle
// only. A normal cycle — reads, polls, widget contents — writes nothing; a
// failure that repeats is logged once, and its end once. Never the password,
// the session cookie nor a Digest answer — at any level, debug included.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WIDGET_KEY } from '../src/hub.js';
import { FAKE_PASSWORD } from './helpers/fake-axpro.js';
import { createAll, createWorld } from './helpers/world.js';

/** Capture the lines of the SDK logger at a level. */
function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  const lines = [];
  const record =
    (stream) =>
    (...args) =>
      lines.push({
        stream,
        text: args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(' '),
      });
  t.mock.method(console, 'log', record('out'));
  t.mock.method(console, 'error', record('err'));
  t.mock.method(console, 'warn', record('err'));
  return {
    lines,
    clear: () => lines.splice(0),
    texts: () => lines.map((line) => line.text.replace(/^\[[^\]]+\] /, '')),
  };
}

test('the start writes its lifecycle at info', async (t) => {
  const logs = captureLogs(t);
  await createWorld({ t });
  assert.deepEqual(logs.texts(), ['[INFO] [axpro-hub] Connected to the panel (DS-PWA96-M-WE)']);
});

test('a normal cycle writes nothing at info', async (t) => {
  const logs = captureLogs(t);
  const w = await createWorld({ t });
  await createAll(w);
  logs.clear();
  const [device] = w.fake.discoveredDevices;
  for (let i = 0; i < 3; i += 1) {
    w.clock.advance(30_000);
    await w.hub.refresh();
    await w.fake.poll(device);
    await w.fake.widgetGet(WIDGET_KEY, { settings: {}, language: 'fr', units: 'metric' });
    w.panel.zone(1).status = i % 2 ? 'online' : 'trigger';
  }
  assert.deepEqual(logs.texts(), []);
});

test('a panel that stays down is logged once, and once when it is back', async (t) => {
  const logs = captureLogs(t);
  const w = await createWorld({ t });
  logs.clear();
  w.panel.down = true;
  for (let i = 0; i < 5; i += 1) await w.hub.refresh();
  w.panel.down = false;
  await w.hub.refresh();
  await w.hub.refresh();
  assert.deepEqual(logs.texts(), [
    '[WARN] [axpro-hub] The panel cannot be read (no answer (UND_ERR_SOCKET))',
    '[INFO] [axpro-hub] The panel answers again',
  ]);
});

test('alarms, mode changes and user commands are one line each', async (t) => {
  const logs = captureLogs(t);
  const w = await createWorld({ t });
  logs.clear();
  w.panel.subsystem(2).arming = 'stay';
  await w.hub.refresh();
  w.panel.intrusion(0);
  await w.hub.refresh();
  await w.fake.sceneAction('set_alarm_mode', { mode: 'disarm' });
  assert.deepEqual(logs.texts(), [
    '[INFO] [axpro-hub] Area 2 stay',
    '[INFO] [axpro-hub] ALARM in area 1 (1 zone(s) in alarm)',
    '[INFO] [axpro-hub] Command disarm (all areas) sent from the scene',
    '[INFO] [axpro-hub] Alarm over in area 1',
    '[INFO] [axpro-hub] Area 2 disarmed',
  ]);
});

test('no password, session nor Digest answer in the logs, even at debug', async (t) => {
  const logs = captureLogs(t, 'debug');
  const secrets = new Set([FAKE_PASSWORD, 'Wrong-Secret-42']);
  for (const auth of ['session', 'digest']) {
    const w = await createWorld({ t, config: { auth_method: auth } });
    await createAll(w);
    await w.fake.sceneAction('set_alarm_mode', { mode: 'away' });
    w.panel.zone(0).magnetOpenStatus = true;
    await w.fake.sceneAction('set_alarm_mode', { mode: 'away' });
    w.panel.expireSessions();
    await w.hub.refresh();
    await w.fake.configUpdated({ ...w.fake.config, password: 'Wrong-Secret-42' });
    await w.fake.action('test_connection', {});
    for (const token of w.panel.sessions) secrets.add(token);
  }
  const text = logs.texts().join('\n');
  assert.ok(text.length > 0);
  assert.doesNotMatch(text, /WebSession|Digest |response=/);
  for (const secret of secrets) assert.ok(!text.includes(secret), `the logs hold "${secret}"`);
});

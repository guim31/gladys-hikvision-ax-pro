// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, the fake AX PRO (a real HTTP
// server on 127.0.0.1), and the integration wired on top through
// registerHandlers. No periodic timer runs unless `timers: true`: the tests
// read the panel with `world.hub.refresh()`.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { FAKE_PASSWORD, FAKE_USER, FakeAxPro, SERIAL } from './fake-axpro.js';

// The integration logs its lifecycle; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

export const BASE_CONFIG = {
  host: '',
  username: FAKE_USER,
  password: FAKE_PASSWORD,
  auth_method: 'session',
  alarm_control: 'full',
  refresh_interval: '30',
  language: 'en',
};

/** A manual clock. */
export function createClock(start = Date.UTC(2026, 11, 24, 9, 30, 0)) {
  const clock = {
    time: start,
    now: () => clock.time,
    advance(ms) {
      clock.time += ms;
    },
  };
  return clock;
}

/**
 * @param {object} [options]
 * @param {object} [options.config] raw integration config (host filled in)
 * @param {object} [options.panel] FakeAxPro options
 * @param {Array} [options.devices] devices already created in Gladys
 * @param {boolean} [options.connect]
 */
export async function createWorld({
  clock = createClock(),
  config = {},
  panel = {},
  devices = [],
  connect = true,
  timers = false,
  timings,
  t,
} = {}) {
  const fake = new FakeAxPro({ now: clock.now, ...panel });
  const host = await fake.listen();
  const gladys = createFakeGladys({ config: { ...BASE_CONFIG, host, ...config }, devices });
  const app = registerHandlers(gladys, { timers, timings, now: clock.now });
  const world = { gladys, fake: gladys.fake, panel: fake, app, hub: app.hub, clock, host };
  world.close = async () => {
    await app.stop();
    await fake.close();
  };
  t?.after(() => world.close());
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return world;
}

export const areaIds = (gladys, id) => gladys.externalIds('area', `${SERIAL}-${id}`);
export const zoneIds = (gladys, id) => gladys.externalIds('zone', `${SERIAL}-${id}`);

/** Add every discovered device in Gladys, as the user would. */
export async function createAll(world) {
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(device);
  }
}

/** The scene events fired with a key. */
export const eventsOf = (world, key) => world.fake.sceneEvents.filter((event) => event.key === key);

export { SERIAL };

// -----------------------------------------------------------------------------
// The ISAPI client against the fake AX PRO (a real HTTP server on 127.0.0.1):
// both login methods, an expired session, a wrong password, the lock of the
// user, an unreachable panel, a refused command.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AxProClient, ERROR_KINDS, baseUrl } from '../src/axpro/client.js';
import { parseDeviceInfo, parseSubSystems, parseZones } from '../src/axpro/model.js';
import { FAKE_PASSWORD, FAKE_USER, FakeAxPro, SERIAL } from './helpers/fake-axpro.js';

async function panel(t, options) {
  const fake = new FakeAxPro(options);
  await fake.listen();
  t.after(() => fake.close());
  return fake;
}

const client = (fake, extra = {}) =>
  new AxProClient({ host: fake.host, username: FAKE_USER, password: FAKE_PASSWORD, ...extra });

test('the address of the panel is normalized, and nothing else is accepted', () => {
  assert.equal(baseUrl('192.0.2.10'), 'http://192.0.2.10');
  assert.equal(baseUrl(' http://192.0.2.10:8080/ '), 'http://192.0.2.10:8080');
  assert.equal(baseUrl('https://panel.example'), 'https://panel.example');
  assert.equal(baseUrl('http://user:pass@192.0.2.10'), null);
  assert.equal(baseUrl('192.0.2.10/ISAPI'), null);
  assert.equal(baseUrl(''), null);
});

for (const auth of ['session', 'digest']) {
  test(`${auth} login: identity, areas and zones are read`, async (t) => {
    const fake = await panel(t);
    const c = client(fake, { auth });
    assert.equal(parseDeviceInfo(await c.deviceInfo()).serial, SERIAL);
    assert.deepEqual(
      parseSubSystems(await c.subSystems()).map((area) => area.id),
      [1, 2],
    );
    assert.equal(parseZones(await c.zones()).length, 5);
    assert.equal(fake.loginAttempts, auth === 'session' ? 1 : 0);
    assert.equal(fake.failedLogins, 0);
  });

  test(`${auth} login: an expired session or nonce is renewed once`, async (t) => {
    const fake = await panel(t);
    const c = client(fake, { auth });
    await c.subSystems();
    fake.expireSessions();
    await c.zones();
    assert.equal(fake.failedLogins, 0);
    if (auth === 'session') assert.equal(fake.loginAttempts, 2);
  });

  test(`${auth} login: a wrong password is an AUTH error, tried once`, async (t) => {
    const fake = await panel(t);
    const c = client(fake, { auth, password: 'wrong' });
    await assert.rejects(c.subSystems(), (err) => {
      assert.equal(err.kind, ERROR_KINDS.AUTH);
      assert.ok(!err.message.includes('wrong'));
      return true;
    });
    assert.equal(fake.failedLogins, 1);
  });
}

test('the lock of the user is told, with its remaining time', async (t) => {
  const fake = await panel(t, { lockAfter: 2, unlockSeconds: 1800 });
  const wrong = client(fake, { password: 'wrong' });
  await assert.rejects(wrong.subSystems(), { kind: ERROR_KINDS.AUTH, retriesLeft: 1 });
  await assert.rejects(wrong.subSystems(), { kind: ERROR_KINDS.LOCKED });
  // Locked: even the right password is refused.
  await assert.rejects(client(fake).subSystems(), (err) => {
    assert.equal(err.kind, ERROR_KINDS.LOCKED);
    assert.ok(err.unlockSeconds > 1700 && err.unlockSeconds <= 1800);
    return true;
  });
});

test('an unreachable panel is a NETWORK error', async (t) => {
  const fake = await panel(t);
  fake.down = true;
  await assert.rejects(client(fake).subSystems(), { kind: ERROR_KINDS.NETWORK });
});

test('arming, disarming, and a command the panel refuses', async (t) => {
  const fake = await panel(t);
  const c = client(fake);
  assert.deepEqual(await c.arm(2, 'stay'), {
    statusCode: 1,
    statusString: 'OK',
    subStatusCode: 'ok',
  });
  assert.equal(fake.subsystem(2).arming, 'stay');
  await c.disarm('0xffffffff');
  assert.equal(fake.subsystem(2).arming, 'disarm');
  fake.zone(0).magnetOpenStatus = true;
  await assert.rejects(c.arm(1, 'away'), (err) => {
    assert.equal(err.kind, ERROR_KINDS.REFUSED);
    assert.equal(err.sub, 'zoneOpen');
    return true;
  });
  assert.equal(fake.subsystem(1).arming, 'disarm');
});

test('a logout closes the session on the panel', async (t) => {
  const fake = await panel(t);
  const c = client(fake);
  await c.subSystems();
  assert.equal(fake.sessions.size, 1);
  await c.logout();
  assert.equal(fake.sessions.size, 0);
});

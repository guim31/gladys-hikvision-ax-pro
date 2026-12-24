// -----------------------------------------------------------------------------
// A fake Hikvision AX PRO panel: a real HTTP server serving the ISAPI the
// integration uses, with the answers published by the Home Assistant
// integration (test/fixtures/axpro, anonymized). No panel was available:
// what the fake does is what the published answers and the HA code show.
//
//   - session login (capabilities, hashed password checked, WebSession
//     cookie) and HTTP Digest (MD5, qop auth), both on every route;
//   - a refused login answers 401 with the attempts left; after
//     `lockAfter` failures the user is locked for `unlockSeconds` (the
//     answer then says `lockStatus` lock), even with the right password;
//   - status of the subsystems and zones, arm away/stay and disarm (one
//     subsystem or 0xffffffff), refused while a zone of the subsystem is open
//     (the sub-status of that refusal is not published: made up here);
//   - `down`: every connection is cut (an unreachable panel).
//
// Also runs alone, for the container tests: scripts/fake-axpro.mjs.
// -----------------------------------------------------------------------------

import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { encodePassword, parseSessionCap, verifyDigest, xmlValue } from '../../src/axpro/auth.js';

const fixture = (name) =>
  readFileSync(new URL(`../fixtures/axpro/${name}`, import.meta.url), 'utf8');

export const FAKE_USER = 'admin';
export const FAKE_PASSWORD = 'Fake-Pass-123';
export const DEVICE_INFO = fixture('device-info.xml');
export const SERIAL = xmlValue(DEVICE_INFO, 'serialNumber');
const REALM = 'DS-PWA96-M-WE';
const NS = 'http://www.hikvision.com/ver20/XMLSchema';

const ok = () => ({ statusCode: 1, statusString: 'OK', subStatusCode: 'ok' });

export class FakeAxPro {
  constructor({
    username = FAKE_USER,
    password = FAKE_PASSWORD,
    lockAfter = 5,
    unlockSeconds = 1800,
    sessionVersion = '2.1',
    now = () => Date.now(),
  } = {}) {
    this.username = username;
    this.password = password;
    this.lockAfter = lockAfter;
    this.unlockSeconds = unlockSeconds;
    this.sessionVersion = sessionVersion;
    this.now = now;
    this.subsystems = JSON.parse(fixture('subsystems.json'));
    this.zones = JSON.parse(fixture('zones.json'));
    this.deviceInfo = DEVICE_INFO;
    this.sessions = new Set();
    this.pending = new Map();
    this.nonces = new Set();
    this.failures = 0;
    this.lockedUntil = 0;
    this.loginAttempts = 0;
    this.failedLogins = 0;
    this.requests = [];
    this.commands = [];
    this.down = false;
    // Answers seen on other firmwares, or broken ones: loginRefusedWith200,
    // loginNoSession, controlRedirect, controlNoStatus, noSubsystemList.
    this.quirks = {};
    // A pause (ms) before the status answers, to overlap requests.
    this.statusDelayMs = 0;
    this.server = createServer((req, res) => this.handle(req, res));
  }

  async listen(port = 0, host = '127.0.0.1') {
    await new Promise((resolve) => this.server.listen(port, host, resolve));
    const address = this.server.address();
    this.host = `${address.address}:${address.port}`;
    return this.host;
  }

  async close() {
    this.server.closeAllConnections?.();
    await new Promise((resolve) => this.server.close(resolve));
  }

  // --- Test controls -----------------------------------------------------------

  subsystem(id) {
    return this.subsystems.SubSysList.map((entry) => entry.SubSys).find((sub) => sub.id === id);
  }

  zone(id) {
    return this.zones.ZoneList.map((entry) => entry.Zone).find((zone) => zone.id === id);
  }

  /** The panel forgets every session (reboot, timeout). */
  expireSessions() {
    this.sessions.clear();
    this.nonces.clear();
  }

  /** An intrusion: the zone and its subsystem in alarm. */
  intrusion(zoneId) {
    const zone = this.zone(zoneId);
    zone.alarm = true;
    zone.status = 'trigger';
    if (zone.magnetOpenStatus !== undefined) zone.magnetOpenStatus = true;
    this.subsystem(zone.subSystemNo).alarm = true;
  }

  // --- HTTP --------------------------------------------------------------------

  async handle(req, res) {
    this.userLevels = [...(this.userLevels ?? []), req.headers['x-userlevel'] ?? null];
    if (this.down) {
      req.socket.destroy();
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://panel');
    this.requests.push({ method: req.method, path: url.pathname, query: url.search });
    try {
      this.route(req, res, url, body);
    } catch (err) {
      this.send(
        res,
        500,
        `<ResponseStatus><statusString>${err.message}</statusString></ResponseStatus>`,
      );
    }
  }

  send(res, status, text, headers = {}) {
    const json = typeof text !== 'string';
    res.writeHead(status, {
      'Content-Type': json ? 'application/json' : 'application/xml',
      ...headers,
    });
    res.end(json ? JSON.stringify(text) : text);
  }

  route(req, res, url, body) {
    const path = url.pathname;
    if (path === '/ISAPI/Security/sessionLogin/capabilities' && req.method === 'GET') {
      return this.capabilities(res, url.searchParams.get('username'));
    }
    if (path === '/ISAPI/Security/sessionLogin' && req.method === 'POST') {
      return this.login(res, body);
    }
    if (!this.authorized(req)) {
      return this.send(res, 401, this.refusalXml(), {
        'WWW-Authenticate': this.digestChallenge(),
      });
    }
    if (path === '/ISAPI/Security/sessionLogout' && req.method === 'PUT') {
      this.sessions.delete(this.cookieOf(req));
      return this.send(res, 200, ok());
    }
    if (path === '/ISAPI/System/deviceInfo' && req.method === 'GET') {
      return this.send(res, 200, this.deviceInfo);
    }
    if (path === '/ISAPI/SecurityCP/status/subSystems' && req.method === 'GET') {
      const snapshot = JSON.parse(JSON.stringify(this.subsystems));
      const answer = () => this.send(res, 200, this.quirks.noSubsystemList ? {} : snapshot);
      if (this.statusDelayMs) return void setTimeout(answer, this.statusDelayMs);
      return answer();
    }
    if (path === '/ISAPI/SecurityCP/status/zones' && req.method === 'GET') {
      return this.send(res, 200, this.zones);
    }
    const control = path.match(/^\/ISAPI\/SecurityCP\/control\/(arm|disarm)\/(0xffffffff|\d+)$/);
    if (control && req.method === 'PUT') {
      return this.control(res, control[1], control[2], url.searchParams.get('ways'));
    }
    return this.send(res, 404, {
      statusCode: 4,
      statusString: 'Invalid Operation',
      subStatusCode: 'notSupport',
    });
  }

  // --- Login -------------------------------------------------------------------

  isLocked() {
    return this.now() < this.lockedUntil;
  }

  refusalXml() {
    const locked = this.isLocked();
    const left = Math.max(0, this.lockAfter - this.failures);
    return (
      `<?xml version="1.0" encoding="UTF-8"?><userCheck version="2.0" xmlns="${NS}">` +
      '<statusValue>401</statusValue><statusString>Unauthorized</statusString>' +
      `<isDefaultPassword>false</isDefaultPassword><isRiskPassword>false</isRiskPassword>` +
      `<isActivated>true</isActivated><lockStatus>${locked ? 'lock' : 'unlock'}</lockStatus>` +
      `<unlockTime>${locked ? Math.ceil((this.lockedUntil - this.now()) / 1000) : 0}</unlockTime>` +
      `<retryLoginTime>${locked ? 0 : left}</retryLoginTime></userCheck>`
    );
  }

  failure() {
    this.failedLogins += 1;
    if (this.isLocked()) return;
    this.failures += 1;
    if (this.failures >= this.lockAfter) {
      this.lockedUntil = this.now() + this.unlockSeconds * 1000;
      this.failures = 0;
    }
  }

  capabilities(res, username) {
    const cap = fixture('session-cap.xml')
      .replace(/<sessionID>[^<]*</, `<sessionID>${randomBytes(32).toString('hex')}<`)
      .replace(/<challenge>[^<]*</, `<challenge>${randomBytes(16).toString('hex')}<`)
      .replace(/<sessionIDVersion>[^<]*</, `<sessionIDVersion>${this.sessionVersion}<`);
    const parsed = parseSessionCap(cap);
    this.pending.set(parsed.sessionId, { cap: parsed, username });
    return this.send(res, 200, cap);
  }

  login(res, body) {
    this.loginAttempts += 1;
    const sessionId = xmlValue(body, 'sessionID');
    const pending = this.pending.get(sessionId);
    this.pending.delete(sessionId);
    const username = xmlValue(body, 'userName');
    const expected =
      pending && username === this.username && pending.username === this.username
        ? encodePassword(this.username, this.password, pending.cap)
        : null;
    if (this.isLocked() || !expected || xmlValue(body, 'password') !== expected) {
      this.failure();
      return this.send(res, this.quirks.loginRefusedWith200 ? 200 : 401, this.refusalXml());
    }
    this.failures = 0;
    if (this.quirks.loginNoSession) {
      return this.send(res, 200, `<SessionLogin version="2.0" xmlns="${NS}"></SessionLogin>`);
    }
    const token = randomBytes(24).toString('hex');
    this.sessions.add(token);
    return this.send(
      res,
      200,
      `<SessionLogin version="2.0" xmlns="${NS}"><statusValue>200</statusValue><statusString>OK</statusString></SessionLogin>`,
      { 'Set-Cookie': `WebSession_0A1B2C3D4E=${token}; path=/; HttpOnly` },
    );
  }

  cookieOf(req) {
    const match = String(req.headers.cookie ?? '').match(/WebSession[\w-]*=([0-9a-f]+)/);
    return match ? match[1] : null;
  }

  digestChallenge() {
    const nonce = randomBytes(16).toString('hex');
    this.nonces.add(nonce);
    return `Digest qop="auth", realm="${REALM}", nonce="${nonce}", stale="FALSE", opaque=""`;
  }

  authorized(req) {
    if (this.sessions.has(this.cookieOf(req))) return true;
    const header = req.headers.authorization;
    if (!header) return false;
    const nonce = String(header).match(/nonce="([^"]+)"/)?.[1];
    const valid =
      !this.isLocked() &&
      this.nonces.has(nonce) &&
      verifyDigest(header, {
        username: this.username,
        password: this.password,
        method: req.method,
        realm: REALM,
      });
    if (!valid && this.nonces.has(nonce)) this.failure();
    return valid;
  }

  // --- Control -----------------------------------------------------------------

  control(res, what, id, ways) {
    if (this.quirks.controlRedirect) {
      return this.send(res, 302, '', { Location: '/doc/page/login.asp' });
    }
    const all = id === '0xffffffff';
    const targets = this.subsystems.SubSysList.map((entry) => entry.SubSys).filter(
      (sub) => sub.enabled !== false && (all || sub.id === Number(id)),
    );
    if (targets.length === 0) {
      return this.send(res, 400, {
        statusCode: 4,
        statusString: 'Invalid Operation',
        subStatusCode: 'invalidID',
      });
    }
    if (what === 'arm') {
      if (ways !== 'away' && ways !== 'stay') {
        return this.send(res, 400, {
          statusCode: 6,
          statusString: 'Invalid Content',
          subStatusCode: 'badParameters',
        });
      }
      const ids = new Set(targets.map((sub) => sub.id));
      const open = this.zones.ZoneList.map((entry) => entry.Zone).some(
        (zone) => ids.has(zone.subSystemNo) && zone.magnetOpenStatus === true && !zone.bypassed,
      );
      if (open) {
        return this.send(res, 400, {
          statusCode: 4,
          statusString: 'Invalid Operation',
          subStatusCode: 'zoneOpen',
        });
      }
      for (const sub of targets) sub.arming = ways;
    } else {
      for (const sub of targets) {
        sub.arming = 'disarm';
        sub.alarm = false;
      }
      for (const zone of this.zones.ZoneList.map((entry) => entry.Zone)) {
        if (targets.some((sub) => sub.id === zone.subSystemNo)) zone.alarm = false;
      }
    }
    this.commands.push({ what, id, ways });
    return this.send(res, 200, this.quirks.controlNoStatus ? {} : ok());
  }
}

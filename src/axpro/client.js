// -----------------------------------------------------------------------------
// ISAPI client of a Hikvision AX PRO panel, on the local network.
//
//   - session login (default) or HTTP Digest (src/axpro/auth.js);
//   - JSON answers (`?format=json`) for the SecurityCP API, XML for
//     /ISAPI/System/deviceInfo;
//   - a request refused with 401 logs in again once (the session expired):
//     refused again, it is an AUTH error and the hub stops asking (each
//     refused login counts towards the lock of the user by the panel);
//   - every failure carries a `kind` (ERROR_KINDS) the hub turns into a
//     message, and never the password nor the session in its text.
//
// The HTTP seam is `request(url, init)` → `{ status, headers, text }`
// (src/axpro/http.js in production), so the tests can drive it.
// -----------------------------------------------------------------------------

import {
  digestAuthorization,
  encodePassword,
  digestSupported,
  parseDigestChallenge,
  parseLoginRefusal,
  parseSessionCap,
  sessionCookie,
  sessionLoginBody,
  xmlValue,
} from './auth.js';
import { httpRequest } from './http.js';

export const ERROR_KINDS = Object.freeze({
  // The user name or the password is refused.
  AUTH: 'auth',
  // The panel locked the user after failed attempts.
  LOCKED: 'locked',
  // The login was sent but its answer is neither a session nor a clear
  // refusal: it may have counted as a failure, so it is not tried again.
  LOGIN_FAILED: 'login_failed',
  // The panel refused an operation (rights, open zone, fault…).
  REFUSED: 'refused',
  // No answer: wrong address, panel off, network.
  NETWORK: 'network',
  // An answer the client does not understand.
  PROTOCOL: 'protocol',
});

export const ALL_SUBSYSTEMS = '0xffffffff';

// The user type hikaxpro sends (1: administrator or operator, not installer),
// against the installer-account conflict (hikaxpro 2.3.0, hacs #108, #132).
const USER_LEVEL = { 'X-Userlevel': '1' };

export class AxProError extends Error {
  constructor(kind, message, extra = {}) {
    super(message);
    this.kind = kind;
    Object.assign(this, extra);
  }
}

/** "192.0.2.10", "192.0.2.10:8080/", "http://panel.lan" → "http://192.0.2.10". */
export function baseUrl(host) {
  const value = String(host ?? '')
    .trim()
    .replace(/\/+$/, '');
  if (!value) return null;
  const withScheme = /^https?:\/\//i.test(value) ? value : `http://${value}`;
  try {
    const url = new URL(withScheme);
    if (url.username || url.password || (url.pathname && url.pathname !== '/')) return null;
    return `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
}

/** The ResponseStatus of an ISAPI JSON answer, if any. */
function responseStatus(json) {
  const status = json?.ResponseStatus ?? json;
  if (!status || typeof status !== 'object' || status.statusCode === undefined) return null;
  return {
    code: Number(status.statusCode),
    sub: typeof status.subStatusCode === 'string' ? status.subStatusCode : null,
  };
}

/** The JSON of an answer, null when there is none or it is not JSON. */
function parseJson(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

// A sub-status echoed in a message or a log: a short identifier, nothing else.
const safeSub = (sub) => (sub && /^[\w.-]{1,40}$/.test(sub) ? sub : null);

export class AxProClient {
  /**
   * @param {object} options
   * @param {string} options.host address of the panel (see baseUrl)
   * @param {string} options.username
   * @param {string} options.password
   * @param {'session'|'digest'} [options.auth]
   * @param {Function} [options.request] the HTTP seam
   * @param {() => number} [options.now]
   */
  constructor({ host, username, password, auth = 'session', request, now }) {
    this.base = baseUrl(host);
    this.username = username;
    this.password = password;
    this.auth = auth;
    this.request = request ?? httpRequest;
    this.now = now ?? (() => Date.now());
    this.cookie = null;
    this.digest = null;
    this.nc = 0;
    this.loggingIn = null;
  }

  // --- Transport ---------------------------------------------------------------

  async authHeaders(path, method) {
    if (this.auth === 'digest') {
      if (!this.digest) return { ...USER_LEVEL };
      this.nc += 1;
      return {
        ...USER_LEVEL,
        Authorization: digestAuthorization({
          challenge: this.digest,
          username: this.username,
          password: this.password,
          method,
          uri: path,
          nc: this.nc,
        }),
      };
    }
    if (!this.cookie) await this.login();
    return { ...USER_LEVEL, Cookie: this.cookie };
  }

  refusal(text) {
    const refusal = parseLoginRefusal(text);
    if (refusal.locked) {
      return new AxProError(ERROR_KINDS.LOCKED, 'user locked by the panel', {
        unlockSeconds: refusal.unlockSeconds,
      });
    }
    return new AxProError(ERROR_KINDS.AUTH, 'user name or password refused', {
      retriesLeft: refusal.retriesLeft,
    });
  }

  /** One HTTP exchange; a transport failure is a NETWORK error. */
  async send(path, { method = 'GET', body, json = false, headers = {} }) {
    const all = { ...headers };
    if (body !== undefined) all['Content-Type'] = json ? 'application/json' : 'application/xml';
    const payload = body === undefined ? undefined : json ? JSON.stringify(body) : body;
    try {
      return await this.request(`${this.base}${path}`, { method, headers: all, body: payload });
    } catch (err) {
      throw new AxProError(
        ERROR_KINDS.NETWORK,
        `no answer (${err.cause?.code ?? err.code ?? err.name ?? 'error'})`,
      );
    }
  }

  /** Session login: one at a time, shared by the requests waiting for it. */
  async login() {
    if (!this.loggingIn) {
      this.loggingIn = this.doLogin().finally(() => {
        this.loggingIn = null;
      });
    }
    return this.loggingIn;
  }

  async doLogin() {
    this.cookie = null;
    const user = encodeURIComponent(this.username);
    const capAnswer = await this.send(
      `/ISAPI/Security/sessionLogin/capabilities?username=${user}`,
      { headers: USER_LEVEL },
    );
    if (capAnswer.status === 401) throw this.refusal(capAnswer.text);
    if (capAnswer.status !== 200) {
      throw new AxProError(
        ERROR_KINDS.PROTOCOL,
        `session login not offered (HTTP ${capAnswer.status})`,
      );
    }
    const cap = parseSessionCap(capAnswer.text);
    if (!cap) throw new AxProError(ERROR_KINDS.PROTOCOL, 'unexpected session capabilities');
    const encoded = encodePassword(this.username, this.password, cap);
    const answer = await this.send(`/ISAPI/Security/sessionLogin?timeStamp=${this.now()}`, {
      method: 'POST',
      body: sessionLoginBody(this.username, encoded, cap),
    });
    if (answer.status === 401 || answer.status === 403) throw this.refusal(answer.text);
    // Some firmwares answer a refusal with HTTP 200 and a userCheck body.
    const statusValue = xmlValue(answer.text, 'statusValue');
    const refused =
      (statusValue !== null && statusValue !== '200') ||
      xmlValue(answer.text, 'lockStatus') === 'lock';
    if (answer.status === 200 && refused) throw this.refusal(answer.text);
    const cookie =
      answer.status === 200 ? sessionCookie(answer.headers['set-cookie'], answer.text) : null;
    if (!cookie) {
      // Sent, but neither a session nor a clear refusal: never sent again
      // until the settings change, it may have counted as a failure.
      throw new AxProError(
        ERROR_KINDS.LOGIN_FAILED,
        `session login not accepted (HTTP ${answer.status}${answer.status === 200 ? ', no session' : ''})`,
      );
    }
    this.cookie = cookie;
  }

  /** Close the session (shutdown): best effort. */
  async logout() {
    if (this.auth !== 'session' || !this.cookie) return;
    const cookie = this.cookie;
    this.cookie = null;
    await this.send('/ISAPI/Security/sessionLogout', {
      method: 'PUT',
      headers: { Cookie: cookie },
    }).catch(() => {});
  }

  /** One authenticated request: a 401 renews the session (or the nonce), once. */
  async call(path, options = {}) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const headers = await this.authHeaders(path, options.method ?? 'GET');
      const answer = await this.send(path, { ...options, headers });
      if (answer.status !== 401) return answer;
      if (this.auth === 'digest') {
        const challenge = parseDigestChallenge(answer.headers['www-authenticate']);
        const hadNonce = Boolean(this.digest) && attempt > 0;
        const stale = /^true$/i.test(challenge?.stale ?? '');
        if (challenge && !digestSupported(challenge)) {
          // Answering it would be a refused login: nothing is sent.
          throw new AxProError(ERROR_KINDS.PROTOCOL, 'Digest challenge not supported (MD5 only)');
        }
        if (challenge && (!hadNonce || stale) && attempt < 2) {
          // No nonce yet, or an expired one: answer the new challenge.
          this.digest = challenge;
          this.nc = 0;
          continue;
        }
        // Refused: the next try starts without a nonce (one counted failure).
        this.digest = null;
        throw this.refusal(answer.text);
      }
      if (attempt === 0) {
        // The session expired: log in again, once.
        this.cookie = null;
        continue;
      }
      throw this.refusal(answer.text);
    }
    throw new AxProError(ERROR_KINDS.AUTH, 'user name or password refused');
  }

  /**
   * A JSON request. `control`: a command, which succeeds only on a 2xx
   * answer carrying `statusCode` 1 (anything else must not tell the user
   * that the alarm was armed).
   */
  async json(path, { control = false, ...options } = {}) {
    const sep = path.includes('?') ? '&' : '?';
    const answer = await this.call(`${path}${sep}format=json`, { ...options, json: true });
    const body = parseJson(answer.text);
    const status = responseStatus(body);
    const sub = safeSub(status?.sub);
    if (answer.status >= 400 || (status && status.code !== 1)) {
      throw new AxProError(
        answer.status >= 500 ? ERROR_KINDS.PROTOCOL : ERROR_KINDS.REFUSED,
        `refused by the panel (HTTP ${answer.status}${sub ? `, ${sub}` : ''})`,
        { sub, httpStatus: answer.status },
      );
    }
    if (answer.status < 200 || answer.status >= 300) {
      throw new AxProError(ERROR_KINDS.PROTOCOL, `unexpected answer (HTTP ${answer.status})`);
    }
    if (body === null || typeof body !== 'object') {
      throw new AxProError(ERROR_KINDS.PROTOCOL, 'answer is not JSON');
    }
    if (control && status?.code !== 1) {
      throw new AxProError(ERROR_KINDS.PROTOCOL, 'command answer without a success status');
    }
    return body;
  }

  // --- API ---------------------------------------------------------------------

  /** Model, serial and firmware of the panel (XML). */
  async deviceInfo() {
    const answer = await this.call('/ISAPI/System/deviceInfo');
    if (answer.status !== 200) {
      throw new AxProError(ERROR_KINDS.PROTOCOL, `deviceInfo answered HTTP ${answer.status}`);
    }
    return answer.text;
  }

  subSystems() {
    return this.json('/ISAPI/SecurityCP/status/subSystems');
  }

  zones() {
    return this.json('/ISAPI/SecurityCP/status/zones');
  }

  /** Arm away or stay; `id` a subsystem number, or ALL_SUBSYSTEMS. */
  arm(id, way) {
    return this.json(`/ISAPI/SecurityCP/control/arm/${id}?ways=${way}`, {
      method: 'PUT',
      control: true,
    });
  }

  disarm(id) {
    return this.json(`/ISAPI/SecurityCP/control/disarm/${id}`, { method: 'PUT', control: true });
  }
}

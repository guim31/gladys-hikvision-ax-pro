// -----------------------------------------------------------------------------
// The two ways a Hikvision panel accepts a user, pure functions (no network):
//
//   - session login, as the panel's web page and Home Assistant
//     (petrleocompel/hikaxpro, MIT): GET sessionLogin/capabilities gives a
//     challenge, a salt and a number of iterations; the password is hashed
//     with them (SHA-256, hex) and POSTed to sessionLogin, which answers a
//     WebSession cookie;
//   - HTTP Digest (RFC 7616, MD5, qop "auth"), the standard ISAPI access.
//
// The panel answers a refused login with an XML body that tells the
// attempts left (`retryLoginTime`) and, once they are spent, that the user is
// locked (`lockStatus` lock, `unlockTime` in seconds).
// -----------------------------------------------------------------------------

import { createHash, randomBytes } from 'node:crypto';

const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const md5 = (text) => createHash('md5').update(text, 'utf8').digest('hex');

/** The text of the first `<tag>` of an XML answer (namespaces ignored), or null. */
export function xmlValue(xml, tag) {
  const match = String(xml ?? '').match(
    new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([^<]*)</(?:[\\w-]+:)?${tag}>`),
  );
  return match ? decodeXml(match[1].trim()) : null;
}

const decodeXml = (text) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

export const escapeXml = (text) =>
  String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/** SessionLoginCap (XML) → the parameters of the hash. */
export function parseSessionCap(xml) {
  const sessionId = xmlValue(xml, 'sessionID');
  const challenge = xmlValue(xml, 'challenge');
  const iterations = Number(xmlValue(xml, 'iterations'));
  if (!sessionId || !challenge || !Number.isInteger(iterations) || iterations < 1) return null;
  return {
    sessionId,
    challenge,
    iterations,
    salt: xmlValue(xml, 'salt'),
    salt2: xmlValue(xml, 'salt2'),
    irreversible: xmlValue(xml, 'isIrreversible') === 'true',
    version: xmlValue(xml, 'sessionIDVersion'),
  };
}

/**
 * The password as the panel expects it in sessionLogin, the algorithm of its
 * web page (ported by petrleocompel/hikaxpro, whose test vectors
 * test/auth.test.js reuses).
 */
export function encodePassword(username, password, cap) {
  let result;
  if (cap.version === '2' && cap.irreversible) {
    result = sha256(`${username}${cap.salt}${password}`);
    result = sha256(`${result}${cap.challenge}`);
    for (let i = 2; i < cap.iterations; i += 1) result = sha256(result);
  } else if (cap.irreversible) {
    result = sha256(`${username}${cap.salt}${password}`);
    result = sha256(`${username}${cap.salt2}${result}`);
    result = sha256(`${result}${cap.challenge}`);
    for (let i = 2; i < cap.iterations; i += 1) result = sha256(result);
  } else {
    result = `${sha256(password)}${cap.challenge}`;
    for (let i = 1; i < cap.iterations; i += 1) result = sha256(result);
  }
  return result;
}

/** The body of POST sessionLogin. */
export function sessionLoginBody(username, encoded, cap) {
  return (
    '<SessionLogin>' +
    `<userName>${escapeXml(username)}</userName>` +
    `<password>${encoded}</password>` +
    `<sessionID>${escapeXml(cap.sessionId)}</sessionID>` +
    (cap.version ? `<sessionIDVersion>${escapeXml(cap.version)}</sessionIDVersion>` : '') +
    '</SessionLogin>'
  );
}

/** "WebSession_ab12=…; path=/; HttpOnly" (one or several cookies) → "WebSession_ab12=…". */
export function sessionCookie(setCookie, bodyXml) {
  const headers = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const header of headers) {
    for (const part of header.split(/,(?=\s*[\w-]+=)/)) {
      const pair = part.split(';')[0].trim();
      if (/^WebSession[\w-]*=/.test(pair)) return pair;
    }
  }
  // Some firmwares give the session in the body only.
  const id = xmlValue(bodyXml, 'sessionID');
  return id ? `WebSession=${id}` : null;
}

/** What a refused login says: attempts left, lock and its remaining seconds. */
export function parseLoginRefusal(text) {
  const retry = Number(xmlValue(text, 'retryLoginTime'));
  const unlock = Number(xmlValue(text, 'unlockTime'));
  const lockStatus = xmlValue(text, 'lockStatus');
  const sub = xmlValue(text, 'subStatusCode');
  return {
    locked: lockStatus === 'lock' || /locked/i.test(sub ?? ''),
    retriesLeft: Number.isFinite(retry) && xmlValue(text, 'retryLoginTime') !== null ? retry : null,
    unlockSeconds: Number.isFinite(unlock) && unlock > 0 ? unlock : null,
  };
}

/** `WWW-Authenticate: Digest realm="…", nonce="…", qop="auth"` → its fields, or null. */
export function parseDigestChallenge(header) {
  // Several challenges may come joined ("Basic realm=…, Digest realm=…").
  const joined = Array.isArray(header) ? header.join(', ') : String(header ?? '');
  const start = joined.search(/(?:^|[\s,])digest\s/i);
  if (start < 0) return null;
  const value = joined.slice(start).replace(/^[\s,]*digest\s/i, '');
  const fields = {};
  // key=value pairs, until the next scheme ("…, Basic realm=…") or the end.
  const re = /\s*,?\s*(\w+)=(?:"([^"]*)"|([^\s,]*))/y;
  let match;
  while ((match = re.exec(value)) !== null) {
    fields[match[1].toLowerCase()] = match[2] ?? match[3];
  }
  if (!fields.realm || !fields.nonce) return null;
  return fields;
}

/**
 * Can this client answer the challenge? MD5 (or no algorithm) and qop "auth"
 * (or none) only: answering anything else would be a refused login, which the
 * panel counts towards locking the user.
 */
export function digestSupported(challenge) {
  const algorithm = (challenge.algorithm ?? 'MD5').toUpperCase();
  const qops = challenge.qop?.split(',').map((item) => item.trim().toLowerCase());
  return algorithm === 'MD5' && (!qops || qops.includes('auth'));
}

/**
 * The Authorization header answering a Digest challenge (MD5, qop "auth" when
 * offered). `nc` is the number of requests made with this nonce.
 */
export function digestAuthorization({
  challenge,
  username,
  password,
  method,
  uri,
  nc,
  cnonce = randomBytes(8).toString('hex'),
}) {
  const ha1 = md5(`${username}:${challenge.realm}:${password}`);
  const ha2 = md5(`${method}:${uri}`);
  const qop = challenge.qop
    ?.split(',')
    .map((item) => item.trim())
    .includes('auth')
    ? 'auth'
    : null;
  const count = nc.toString(16).padStart(8, '0');
  const response = qop
    ? md5(`${ha1}:${challenge.nonce}:${count}:${cnonce}:${qop}:${ha2}`)
    : md5(`${ha1}:${challenge.nonce}:${ha2}`);
  const parts = [
    `username="${username.replace(/(["\\])/g, '\\$1')}"`,
    `realm="${challenge.realm}"`,
    `nonce="${challenge.nonce}"`,
    `uri="${uri}"`,
    'algorithm=MD5',
    `response="${response}"`,
  ];
  if (challenge.opaque) parts.push(`opaque="${challenge.opaque}"`);
  if (qop) parts.push(`qop=${qop}`, `nc=${count}`, `cnonce="${cnonce}"`);
  return `Digest ${parts.join(', ')}`;
}

/** Check a Digest Authorization header (used by the fake panel of the tests). */
export function verifyDigest(header, { username, password, method, realm }) {
  const fields = parseDigestChallenge(header);
  if (!fields || fields.username !== username || fields.realm !== realm) return false;
  const ha1 = md5(`${username}:${realm}:${password}`);
  const ha2 = md5(`${method}:${fields.uri}`);
  const expected = fields.qop
    ? md5(`${ha1}:${fields.nonce}:${fields.nc}:${fields.cnonce}:${fields.qop}:${ha2}`)
    : md5(`${ha1}:${fields.nonce}:${ha2}`);
  return expected === fields.response;
}

// -----------------------------------------------------------------------------
// The login algorithms, without network: the session hash of the panel's web
// page, the parsing of its answers, and HTTP Digest (checked on the example
// of RFC 2617, an independent vector).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  digestAuthorization,
  digestSupported,
  encodePassword,
  parseDigestChallenge,
  parseLoginRefusal,
  parseSessionCap,
  sessionCookie,
  sessionLoginBody,
  verifyDigest,
  xmlValue,
} from '../src/axpro/auth.js';

const sha = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const capXml = await readFile(new URL('./fixtures/axpro/session-cap.xml', import.meta.url), 'utf8');

test('the session capabilities of the panel are read', () => {
  const cap = parseSessionCap(capXml);
  assert.equal(cap.sessionId, '116c191b1981ca41fd110a4140e63c522c0d168a460fed22bc0b4ca84e18fe0e');
  assert.equal(cap.challenge, 'f0a902b12718652487db2b0cd9e83c4a');
  assert.equal(cap.iterations, 100);
  assert.equal(cap.irreversible, true);
  assert.equal(cap.version, '2.1');
  assert.equal(cap.salt.length, 64);
  assert.equal(cap.salt2.length, 64);
  assert.equal(parseSessionCap('<html>login</html>'), null);
});

test('the password is hashed as the web page of the panel does, in its three variants', () => {
  const cap = { ...parseSessionCap(capXml), iterations: 4 };
  const user = 'admin';
  const pass = 'Pässwörd 1';
  // Irreversible with salt2 (sessionIDVersion 2.1, the AX PRO).
  let expected = sha(`${user}${cap.salt}${pass}`);
  expected = sha(`${user}${cap.salt2}${expected}`);
  expected = sha(sha(sha(`${expected}${cap.challenge}`)));
  assert.equal(encodePassword(user, pass, cap), expected);
  // sessionIDVersion 2: no salt2.
  let v2 = sha(`${user}${cap.salt}${pass}`);
  v2 = sha(sha(sha(`${v2}${cap.challenge}`)));
  assert.equal(encodePassword(user, pass, { ...cap, version: '2' }), v2);
  // Not irreversible: the password hash and the challenge, hashed again.
  const plain = sha(sha(sha(`${sha(pass)}${cap.challenge}`)));
  assert.equal(encodePassword(user, pass, { ...cap, irreversible: false }), plain);
});

test('the login body escapes the user name', () => {
  const cap = parseSessionCap(capXml);
  const body = sessionLoginBody('a<b>&"c', 'ff00', cap);
  assert.match(body, /<userName>a&lt;b&gt;&amp;&quot;c<\/userName>/);
  assert.equal(xmlValue(body, 'userName'), 'a<b>&"c');
  assert.match(body, /<sessionIDVersion>2\.1<\/sessionIDVersion>/);
});

test('the session cookie is taken from Set-Cookie, or from the body', () => {
  assert.equal(
    sessionCookie(['other=1; path=/', 'WebSession_0A1B=abc123; path=/; HttpOnly']),
    'WebSession_0A1B=abc123',
  );
  assert.equal(sessionCookie('WebSession=xyz; path=/'), 'WebSession=xyz');
  assert.equal(
    sessionCookie(undefined, '<SessionLogin><sessionID>s1</sessionID></SessionLogin>'),
    'WebSession=s1',
  );
  assert.equal(sessionCookie(undefined, '<SessionLogin/>'), null);
});

test('a refused login tells the attempts left, a locked one its remaining time', () => {
  const refused =
    '<userCheck><statusValue>401</statusValue><lockStatus>unlock</lockStatus><unlockTime>0</unlockTime><retryLoginTime>3</retryLoginTime></userCheck>';
  assert.deepEqual(parseLoginRefusal(refused), {
    locked: false,
    retriesLeft: 3,
    unlockSeconds: null,
  });
  const locked =
    '<userCheck><lockStatus>lock</lockStatus><unlockTime>1784</unlockTime><retryLoginTime>0</retryLoginTime></userCheck>';
  assert.deepEqual(parseLoginRefusal(locked), {
    locked: true,
    retriesLeft: 0,
    unlockSeconds: 1784,
  });
  assert.deepEqual(parseLoginRefusal(''), {
    locked: false,
    retriesLeft: null,
    unlockSeconds: null,
  });
});

test('HTTP Digest gives the response of the RFC 2617 example', () => {
  const challenge = parseDigestChallenge(
    'Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"',
  );
  const header = digestAuthorization({
    challenge,
    username: 'Mufasa',
    password: 'Circle Of Life',
    method: 'GET',
    uri: '/dir/index.html',
    nc: 1,
    cnonce: '0a4f113b',
  });
  assert.match(header, /response="6629fae49393a05397450978507c4ef1"/);
  assert.match(header, /nc=00000001/);
  assert.match(header, /qop=auth,/);
  assert.equal(
    verifyDigest(header, {
      username: 'Mufasa',
      password: 'Circle Of Life',
      method: 'GET',
      realm: 'testrealm@host.com',
    }),
    true,
  );
  assert.equal(
    verifyDigest(header, {
      username: 'Mufasa',
      password: 'wrong',
      method: 'GET',
      realm: 'testrealm@host.com',
    }),
    false,
  );
});

test('a Digest challenge is found among others, and nothing else is taken for one', () => {
  assert.equal(
    parseDigestChallenge(['Basic realm="x"', 'Digest realm="r", nonce="n", qop="auth"']).nonce,
    'n',
  );
  assert.equal(parseDigestChallenge('Basic realm="x"'), null);
  assert.equal(parseDigestChallenge(undefined), null);
});

test('a Digest challenge stops at the next scheme, and only MD5 with qop auth is answered', () => {
  const both = parseDigestChallenge('Digest realm="A", nonce="n", qop="auth", Basic realm="B"');
  assert.equal(both.realm, 'A');
  assert.equal(digestSupported(both), true);
  assert.equal(digestSupported(parseDigestChallenge('Digest realm="A", nonce="n"')), true);
  assert.equal(
    digestSupported(parseDigestChallenge('Digest realm="A", nonce="n", algorithm=SHA-256')),
    false,
  );
  assert.equal(
    digestSupported(parseDigestChallenge('Digest realm="A", nonce="n", qop="auth-int"')),
    false,
  );
});

// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// Nothing is stored in /data: the address, the user and the password live in
// the Gladys configuration only.
// -----------------------------------------------------------------------------

import { baseUrl } from './axpro/client.js';

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Seconds between two reads of the panel (two requests each). Home Assistant
// reads every 30 seconds by default; faster loads small panels (its FAQ).
export const REFRESH_INTERVALS = ['10', '30', '60'];

// How the integration logs in: the session of the web page (as Home
// Assistant) or HTTP Digest. Values stored in the configuration: permanent.
export const AUTH_METHODS = ['session', 'digest'];

// What Gladys may do with the alarm: nothing (it shows the states), arm it,
// or arm and disarm it. Values stored in the configuration: permanent.
export const ALARM_CONTROLS = ['off', 'arm', 'full'];

export const DEFAULT_CONFIG = {
  auth_method: 'session',
  alarm_control: 'arm',
  refresh_interval: '30',
  language: 'fr',
};

const pickOption = (value, options, fallback) =>
  options.includes(String(value ?? '')) ? String(value) : fallback;

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const control = pickOption(source.alarm_control, ALARM_CONTROLS, DEFAULT_CONFIG.alarm_control);
  return {
    host: text(source.host),
    username: text(source.username),
    // A password may begin or end with a space: kept as typed.
    password: typeof source.password === 'string' ? source.password : '',
    auth: pickOption(source.auth_method, AUTH_METHODS, DEFAULT_CONFIG.auth_method),
    alarmControl: control,
    canArm: control !== 'off',
    canDisarm: control === 'full',
    refreshMs:
      Number(
        pickOption(source.refresh_interval, REFRESH_INTERVALS, DEFAULT_CONFIG.refresh_interval),
      ) * 1000,
    language: pickOption(source.language, LANGUAGES, DEFAULT_CONFIG.language),
  };
}

/** What is missing before the panel can be read: a list of config keys. */
export function missingSettings(config) {
  const missing = [];
  if (!baseUrl(config.host)) missing.push('host');
  if (!config.username) missing.push('username');
  if (!config.password) missing.push('password');
  return missing;
}

/** The settings a new login depends on. */
export const accessOf = (config) =>
  JSON.stringify([config.host, config.username, config.password, config.auth]);

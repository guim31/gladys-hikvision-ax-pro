// -----------------------------------------------------------------------------
// Conformity with the Gladys core, on the devices discovered from the
// fixtures (test/fixtures/axpro): areas and zones of every kind, in every
// feature-name language, and zones without names.
//
// The table (test/fixtures/gladys-feature-table.json) is extracted from the
// core code: a category/type couple missing there shows as "undefined" or
// without icon in Gladys, a poll frequency outside its list is a 400 on
// discovery, a feature without min/max is a 422 on "Add to Gladys".
// Do not loosen this test to make it pass: fix the integration.
// (Adapted from guim31/gladys-wled.)
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createWorld } from './helpers/world.js';

const table = JSON.parse(
  await readFile(new URL('./fixtures/gladys-feature-table.json', import.meta.url), 'utf8'),
);

// Every detector kind the integration maps, on top of the fixtures.
function everyKind(panel) {
  const base = panel.zone(1);
  const kinds = ['waterLeakDetector', 'wirelessCODetector', 'glassBreakDetector', 'pircam'];
  kinds.forEach((detectorType, index) => {
    panel.zones.ZoneList.push({
      Zone: { ...base, id: 10 + index, name: undefined, detectorType, humidity: 40 },
    });
  });
  for (const entry of panel.subsystems.SubSysList) delete entry.SubSys.name;
}

const scenarios = [
  { label: 'English names', config: { language: 'en' } },
  { label: 'French names', config: { language: 'fr' } },
  { label: 'German names', config: { language: 'de' } },
  { label: 'Spanish names', config: { language: 'es' } },
  { label: 'every detector kind, unnamed', config: { language: 'fr' }, setup: everyKind },
];

for (const scenario of scenarios) {
  test(`every discovered device follows the Gladys rules (${scenario.label})`, async (t) => {
    const w = await createWorld({ t, config: scenario.config, connect: false });
    scenario.setup?.(w.panel);
    await w.gladys.connect();
    await w.app.ready;
    const devices = w.fake.discoveredDevices;
    assert.ok(devices.length >= 7, 'areas and zones');

    const allExternalIds = new Set();
    for (const device of devices) {
      const where = device.name;
      assert.ok(device.name.length > 0 && device.name.length <= 80, `${where}: name`);
      assert.ok(!allExternalIds.has(device.external_id), `${where}: duplicate device id`);
      allExternalIds.add(device.external_id);

      // should_poll: true if and only if poll_frequency is provided, in ms.
      if (device.poll_frequency === undefined) {
        assert.notEqual(device.should_poll, true, `${where}: should_poll without poll_frequency`);
      } else {
        assert.equal(device.should_poll, true, `${where}: poll_frequency without should_poll`);
        assert.ok(
          table.poll_frequencies_ms.includes(device.poll_frequency),
          `${where}: poll_frequency ${device.poll_frequency} is not one of ${table.poll_frequencies_ms}`,
        );
      }

      assert.ok(device.features.length > 0, `${where}: no feature`);
      const names = new Set();
      for (const feature of device.features) {
        const at = `${where} / ${feature.name}`;
        const pair = table.pairs[`${feature.category}/${feature.type}`];
        assert.ok(pair, `${at}: ${feature.category}/${feature.type} is not a couple Gladys knows`);
        assert.ok(
          pair.label_en && pair.label_fr && pair.icon,
          `${at}: couple without label or icon`,
        );

        assert.equal(typeof feature.min, 'number', `${at}: min must be a number`);
        assert.equal(typeof feature.max, 'number', `${at}: max must be a number`);
        assert.ok(
          Number.isFinite(feature.min) && Number.isFinite(feature.max),
          `${at}: finite min/max`,
        );
        assert.ok(feature.min <= feature.max, `${at}: min > max`);
        assert.equal(typeof feature.read_only, 'boolean', `${at}: read_only must be a boolean`);
        assert.equal(
          typeof feature.has_feedback,
          'boolean',
          `${at}: has_feedback must be a boolean`,
        );
        if (feature.unit !== undefined) {
          assert.ok(table.units.includes(feature.unit), `${at}: unknown unit ${feature.unit}`);
        }

        assert.ok(!allExternalIds.has(feature.external_id), `${at}: duplicate external_id`);
        allExternalIds.add(feature.external_id);
        assert.ok(!names.has(feature.name), `${at}: duplicate feature name on the device`);
        names.add(feature.name);
      }
    }
  });
}

test('nothing of the alarm can be driven like a switch or by voice', async (t) => {
  const w = await createWorld({ t });
  for (const device of w.fake.discoveredDevices) {
    for (const feature of device.features) assert.equal(feature.read_only, true, feature.name);
  }
});

test('the opening sensor follows OPENING_SENSOR_STATE: 0 open, 1 closed', async (t) => {
  const w = await createWorld({ t });
  for (const device of w.fake.discoveredDevices) await w.fake.deviceCreated(device);
  const id = w.fake.discoveredDevices[2].features[0].external_id;
  assert.equal(w.fake.discoveredDevices[2].features[0].category, 'opening-sensor');
  assert.equal(w.fake.lastState(id), 1, 'closed');
  w.panel.zone(0).magnetOpenStatus = true;
  await w.hub.refresh();
  assert.equal(w.fake.lastState(id), 0, 'open');
});

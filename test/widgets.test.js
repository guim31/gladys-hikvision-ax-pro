// -----------------------------------------------------------------------------
// The `alarm` widget: content valid for the core (budget, lengths), the
// buttons the configuration allows, the settings that hide each block, the
// actions and their failures (red in Gladys: an error, never a success).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { CONNECTION_TEXT, MESSAGES, commandDone } from '../src/texts.js';
import { areaIds, createAll, createWorld } from './helpers/world.js';

const get = async (w, settings = {}, language = 'fr') => {
  const ack = await w.fake.widgetGet('alarm', { settings, language, units: 'metric' });
  assert.equal(ack.success, true);
  const { content } = ack.data;
  assert.deepEqual(validateWidgetContent(content), [], 'rendered exactly as sent');
  return content;
};

const buttons = (content) => content.components.filter((c) => c.type === 'button');
const rows = (content) => content.components.find((c) => c.type === 'status')?.items ?? [];

test('all areas, the detecting zones and the faults, with the three buttons', async (t) => {
  const w = await createWorld({ t });
  w.panel.subsystem(1).arming = 'away';
  w.panel.subsystem(2).arming = 'away';
  w.panel.zone(1).status = 'trigger';
  await w.hub.refresh();
  const content = await get(w);
  assert.equal(content.components[0].text, 'AX PRO');
  assert.deepEqual(
    rows(content).map((row) => [row.label, row.value]),
    [
      ['House', 'Armé total'],
      ['Garage', 'Armé total'],
      ['Zones en détection', '(1) Living room'],
      ['Défauts', '1 pile faible, 1 injoignable'],
    ],
  );
  const list = buttons(content);
  assert.deepEqual(
    list.map((b) => b.action.key),
    ['away', 'stay', 'disarm'],
  );
  // The current mode is marked by the icon, disarming asks first.
  assert.equal(list[0].icon, 'check-circle');
  assert.equal(list[2].action.confirm, true);
  assert.equal(list[2].style, 'danger');
});

test('one area, with the name given in Gladys, and an alarm in red', async (t) => {
  const w = await createWorld({ t });
  await createAll(w);
  const id = areaIds(w.gladys, 1).device;
  await w.fake.deviceUpdated({
    ...w.fake.devices.find((d) => d.external_id === id),
    name: 'Maison',
  });
  w.panel.intrusion(0);
  await w.hub.refresh();
  const content = await get(w, { area: id }, 'en');
  assert.equal(content.components[0].text, 'Maison');
  assert.deepEqual(rows(content)[0], {
    label: 'Maison',
    value: 'ALARM IN PROGRESS',
    color: 'danger',
    icon: 'bell',
  });
  assert.equal(rows(content).length, 3, 'the Garage area is not shown');
});

test('each block can be hidden', async (t) => {
  const w = await createWorld({ t });
  const content = await get(w, { show_zones: false, show_faults: 'false', show_buttons: false });
  assert.equal(rows(content).length, 2);
  assert.equal(buttons(content).length, 0);
  assert.equal(content.components.length, 2);
});

test('the buttons follow “Arming from Gladys”', async (t) => {
  const arm = await createWorld({ t, config: { alarm_control: 'arm' } });
  assert.deepEqual(
    buttons(await get(arm)).map((b) => b.action.key),
    ['away', 'stay'],
  );
  const off = await createWorld({ t, config: { alarm_control: 'off' } });
  const content = await get(off);
  assert.equal(buttons(content).length, 0);
  assert.equal(content.components.at(-1).variant, 'caption');
});

test('an unreachable panel shows in the widget', async (t) => {
  const w = await createWorld({ t });
  w.panel.down = true;
  await w.hub.refresh();
  const list = rows(await get(w, {}, 'de'));
  assert.equal(list.at(-1).value, 'Nicht erreichbar');
  // The last modes read, greyed.
  assert.equal(list[0].color, 'neutral');
});

test('an alarm stays red when the panel stops answering', async (t) => {
  const w = await createWorld({ t });
  w.panel.intrusion(0);
  await w.hub.refresh();
  w.panel.down = true;
  await w.hub.refresh();
  const list = rows(await get(w, {}, 'fr'));
  assert.equal(list[0].value, 'ALARME EN COURS');
  assert.equal(list[0].color, 'danger');
  assert.equal(list[1].color, 'neutral');
});

test('a panel never read tells why', async (t) => {
  const w = await createWorld({ t, config: { password: 'wrong' } });
  const content = await get(w, {}, 'es');
  assert.equal(content.components[0].text, CONNECTION_TEXT.authRefused.es);
});

test('without a panel, or with an area of no panel, a short text', async (t) => {
  const none = await createWorld({ t, config: { host: '' } });
  assert.equal((await get(none)).components[0].variant, 'body');
  const w = await createWorld({ t });
  const content = await get(w, { area: 'ext:test-integration:area:other-1' });
  assert.equal(content.components.length, 1);
  assert.match(content.components[0].text, /partition/);
});

test('a button arms, and answers the success; a refusal is an error', async (t) => {
  const w = await createWorld({ t });
  const id = areaIds(w.gladys, 2).device;
  const ok = await w.fake.widgetAction(
    'alarm',
    'stay',
    { command: 'stay' },
    { settings: { area: id } },
  );
  assert.equal(ok.success, true);
  assert.deepEqual(ok.data.message ?? ok.data, commandDone('stay'));
  assert.equal(w.panel.subsystem(2).arming, 'stay');
  w.panel.zone(2).magnetOpenStatus = true;
  w.panel.zone(2).subSystemNo = 2;
  const refused = await w.fake.widgetAction(
    'alarm',
    'away',
    { command: 'away' },
    { settings: { area: id } },
  );
  assert.equal(refused.success, false);
  assert.equal(refused.error.fr, MESSAGES.refused.fr);
  const bad = await w.fake.widgetAction('alarm', 'x', { command: 'open' }, { settings: {} });
  assert.equal(bad.success, false);
  assert.equal(bad.error.fr, MESSAGES.failed.fr);
});

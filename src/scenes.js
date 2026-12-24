// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`), registered per key by src/app.js.
// Scene triggers need no handler: the hub fires them (src/hub.js TRIGGERS).
//
//   set_alarm_mode — arm away, arm stay or disarm one area of the panel, or
//   all of them, as far as "Arming from Gladys" allows. Output: the mode read
//   right after (an exit delay, most of the time, right after an arming).
// -----------------------------------------------------------------------------

import { COMMANDS } from './axpro/model.js';
import { UserError } from './hub.js';
import { MESSAGES } from './texts.js';

export const SCENE_ACTIONS = {
  async set_alarm_mode(hub, { fields = {} }) {
    const command = String(fields.mode ?? '');
    if (!COMMANDS.includes(command)) throw new UserError(MESSAGES.failed);
    const { state } = await hub.setMode(command, { area: fields.area || null, origin: 'scene' });
    return { state };
  },
};

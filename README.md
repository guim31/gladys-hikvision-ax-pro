# Hikvision AX PRO for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) integration for the **Hikvision AX PRO** wireless
alarm panel (and the AX Hub), **on the local network** through the ISAPI interface of the panel: the
mode of each area, alarms, the zones and their detectors, and arming from Gladys when you allow it.
No cloud, no Hik-Connect account.

> **Developed without the hardware: feedback welcome.** This integration was written from the code
> and the published answers of the Home Assistant integration `hikaxpro_hacs`, and tested against a
> fake panel serving those answers, without a real AX PRO. Please report what works and what does not
> in the [issues](https://github.com/guim31/gladys-hikvision-ax-pro/issues).
>
> Not affiliated with Hikvision. Hikvision and AX PRO are trademarks of their owners.

The store integration [`prohand/gladys-hikvision`](https://github.com/prohand/gladys-hikvision)
covers Hikvision **cameras and recorders**, not the AX PRO alarm: both can be installed side by side.

## Features

- **One device per area** (subsystem): mode (disarmed, armed away, armed stay, armed vacation, exit
  delay), alarm in progress, panel reachable.
- **One device per zone**: what the detector sees (opening, motion, smoke, water leak, carbon
  monoxide, or "triggered" for the others), alarm in progress, tamper, battery level and low battery,
  radio signal, temperature and humidity when the detector reports them, detector reachable.
- **Scenes**: triggers "AX PRO alarm triggered" (with the zones in alarm) and "AX PRO armed or
  disarmed"; action "Arm or disarm the AX PRO" (away, stay, disarm; one area or all).
- **Dashboard widget**: mode of the areas, detecting zones, faults, and the arming buttons the
  configuration allows (disarm with confirmation).
- **Safe by default**: every feature is read-only (never a switch, never a voice command); arming from
  Gladys can be turned off, disarming is off unless you choose "Arm and disarm". A refused password
  stops the reads at once, so the panel does not lock the user.

## Requirements

- Gladys Assistant 5.1.0 or later.
- An AX PRO panel or AX Hub reachable from Gladys on the local network (a fixed address is best).
- A user of the panel with the **Administrator** role (the Installer role prevents arming).

## Installation

In Gladys, **Integrations → Install from GitHub**, then the address of this repository:
`https://github.com/guim31/gladys-hikvision-ax-pro`. Fill in the address of the panel, the user and the
password, then add the areas and zones from the Discovery tab.

The full documentation is in [docs/en.md](docs/en.md) ([français](docs/fr.md),
[Deutsch](docs/de.md), [español](docs/es.md)).

## Limits

- The panel pushes nothing the integration can use: it is read every 10, 30 (default) or 60 seconds,
  so an alarm shows at the next read.
- No zone bypass, siren, relay, keypad or repeater yet.
- The session login is the one of `hikaxpro`, never tried here on a real panel: if it fails, choose
  the "HTTP Digest" login method.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
node scripts/fake-axpro.mjs 8080   # a fake panel, user admin, password Fake-Pass-123
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

Project rules and the pitfalls of Gladys are in [CLAUDE.md](CLAUDE.md).

## Credits

- [petrleocompel/hikaxpro_hacs](https://github.com/petrleocompel/hikaxpro_hacs) (MIT, gunkutzeybek
  and petrleocompel): the Home Assistant integration, whose model and test payloads give the shapes
  of the panel's answers (anonymized fixtures in `test/fixtures/axpro`).
- [petrleocompel/hikaxpro](https://github.com/petrleocompel/hikaxpro) (MIT): the session login of
  the panel.
- Cover: the Hikvision logo from Wikimedia Commons,
  [File:Hikvision logo.svg](https://commons.wikimedia.org/wiki/File:Hikvision_logo.svg) (public
  domain); Hikvision is a trademark of its owner.
- Built from the official
  [Gladys integration template](https://github.com/GladysAssistant/integration-template-js).

## License

[Apache-2.0](LICENSE).

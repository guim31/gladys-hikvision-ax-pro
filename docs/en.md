# Hikvision AX PRO

## Overview

This integration connects Gladys to a **Hikvision AX PRO** wireless alarm panel (and the AX Hub) **on
your local network**, through the ISAPI interface of the panel, the one its web page uses. No cloud,
no Hik-Connect account: Gladys talks to the panel directly.

You get:

- one device per **area** of the panel (its mode, the alarm in progress);
- one device per **zone** (what its detector sees, its battery, its radio signal, its tamper
  protection…);
- scene triggers when an area goes into alarm or changes mode, a scene action to arm or disarm, and a
  dashboard widget.

> **Developed without the hardware: feedback welcome.** It was written from the code and the published
> answers of the Home Assistant integration `hikaxpro_hacs`, and tested against a fake panel. Please
> report what works and what does not in the
> [issues](https://github.com/guim31/gladys-hikvision-ax-pro/issues). This integration is not
> affiliated with Hikvision.

The integration `prohand/gladys-hikvision` of the store covers Hikvision cameras and recorders, not the
AX PRO alarm: both can be installed side by side.

## Prerequisites

- A Hikvision AX PRO panel (DS-PWA32, DS-PWA64, DS-PWA96…) or an AX Hub, reachable from Gladys on the
  local network. Give it a fixed address in your router.
- A **user of the panel with the Administrator role**. The Installer role, or an installer account
  with the same e-mail address, prevents arming (known in Home Assistant). Often the user is `admin`,
  or the e-mail address of the Hik-Connect account that set up the panel.
- Firmware: Home Assistant users report the 1.2.9 firmware as the most stable.

## Configuration

### Address of the panel

The IP address (or the name) of the panel, for example `192.168.1.50`. A port can follow
(`192.168.1.50:8080`). HTTP by default; write `https://…` if your panel has a valid certificate.

### User of the panel and Password

The user and the password Gladys logs in with. **After a few refused logins, the panel locks the
user** (often for 30 minutes): at the first refusal the integration stops reading the panel until the
configuration changes, a scan is run, or you press “Test the connection”.

### Login method

- **Session (web page)**: the login of the web page of the panel, the one Home Assistant uses. Default.
- **HTTP Digest**: the standard ISAPI login. Try it if the session login fails with your firmware.

### Arming from Gladys

- **Off (states only)**: Gladys shows the alarm, never changes it.
- **Arm only** (default): the widget and the scene action can arm.
- **Arm and disarm**: they can also disarm. Anyone using your dashboards and scenes can then disarm
  your alarm.

The alarm is never driven like a switch, nor by a voice assistant: every feature is read-only.

### Reading of the panel

Every 10 seconds, **every 30 seconds** (default, as Home Assistant) or every minute. Each read is two
requests to the panel. The panel pushes nothing: an alarm or a change of mode is seen at the next
read. Reading very often can make small panels unstable.

### Language of the names and texts

The language of the names of the features, and of the areas and zones that have no name on the panel
(French by default). Gladys keeps the names chosen when a device is added.

### Actions

**Test the connection** logs in to the panel and reads its areas and zones. Nothing is armed or
disarmed. A refused or locked user is tried once more.

## The devices

In **Integrations → Hikvision AX PRO → Discover**, add the devices you want.

**An area** (subsystem of the panel, “AX PRO House”):

| Feature           | Values                                                                           |
| ----------------- | -------------------------------------------------------------------------------- |
| Mode              | Disarmed, Armed away, Armed stay, Armed vacation, Exit delay                     |
| Alarm in progress | 1 while the area is in alarm, until it is disarmed                               |
| Panel reachable   | 0 while the panel does not answer (the other values are then the last ones read) |

**A zone** (a detector), depending on its type and on what it reports:

| Feature                                                        | Values                                                       |
| -------------------------------------------------------------- | ------------------------------------------------------------ |
| Opening, Motion, Smoke, Water leak, Carbon monoxide, Triggered | What the detector sees (an opening sensor: 0 open, 1 closed) |
| Alarm in progress                                              | 1 while the zone is in alarm                                 |
| Tamper                                                         | 1 when the tamper protection is open                         |
| Battery, Low battery                                           | Level in % and low battery (wireless detectors)              |
| Signal                                                         | Radio signal as the panel gives it (wireless detectors)      |
| Temperature, Humidity                                          | When the detector measures them                              |
| Detector reachable                                             | 0 when the panel lost the detector                           |

## The widget

Add the **AX PRO alarm** widget to a dashboard. It shows the mode of the areas (or of the area chosen
in **Area (empty: all)**), the zones detecting right now, the faults of the zones (low battery,
tamper, unreachable), and the buttons **Arm away**, **Arm stay** and **Disarm** that “Arming from
Gladys” allows. Disarming asks for a confirmation. The current mode is marked by a check.

Settings: **Show the detecting zones**, **Show the faults**, **Show the buttons**.

## Scene triggers

- **AX PRO alarm triggered**: an area went into alarm. Filter: the area. Variables: the area, the zones
  in alarm.
- **AX PRO armed or disarmed**: an area settled in another mode (Disarmed, Armed away, Armed stay,
  Armed vacation), from a keypad, a key fob, Hik-Connect or Gladys. Filters: the area, the new mode.
  Variables: the new mode, the area.

At the start of the integration, an alarm already in progress fires “AX PRO alarm triggered” once (the container may restart during an intrusion); the current mode fires nothing. An exit delay that is cancelled is no change of mode.

## Scene action

**Arm or disarm the AX PRO**: arm away, arm stay or disarm one area, or all of them when no area is
chosen. The output gives the mode read right after the command (often the exit delay). If the panel
refuses (open zone, fault, rights of the user), the scene shows the error.

## Scene examples

- When **AX PRO alarm triggered**: send a message with the zones in alarm, turn on the lights.
- When everyone has left home: **Arm or disarm the AX PRO**, Arm away.
- When **AX PRO armed or disarmed** with the mode Disarmed: turn off the alarm lights.

## Troubleshooting

- **“The panel refused the user or the password”**: check them in the configuration. Gladys stops
  at the first refusal so the panel does not lock the user.
- **“The panel locked the user”**: wait for the unlock (often 30 minutes), check the password, then
  save the configuration.
- **“The panel does not answer”**: check the address, and that Gladys reaches the network of the panel.
- **“The panel answers, but not as an AX PRO”**: check the address, or choose the other login method.
- **The panel refuses to arm**: close the open zones, check the batteries, and use a user with the
  Administrator role. Hik-Connect's diagnosis tells why the panel does not arm.

To see what the integration does, set the log level `LOG_LEVEL=debug`.

## Limits

- Polling only: an alarm shows in Gladys at the next read (30 seconds by default).
- No zone bypass, no siren nor relay control, no keypad or repeater devices yet.
- The vacation mode is shown, but not offered as a command.
- The radio signal is the number the panel gives, without unit.

## Data and security

The address, the user and the password stay in the configuration of Gladys. The integration stores
nothing in `/data`, talks only to the panel, on the local network, and never writes the password nor
the session in its logs. On shutdown it closes its session on the panel.

Credits: the protocol and the published answers come from
[petrleocompel/hikaxpro_hacs](https://github.com/petrleocompel/hikaxpro_hacs) and
[petrleocompel/hikaxpro](https://github.com/petrleocompel/hikaxpro) (MIT).

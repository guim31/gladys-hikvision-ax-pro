# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

### Added

- Hikvision AX PRO alarm panel (and AX Hub) on the local network, through
  ISAPI: session login (as the web page) or HTTP Digest.
- One device per area: mode (disarmed, armed away, armed stay, armed
  vacation, exit delay), alarm in progress, panel reachable.
- One device per zone: opening, motion, smoke, water leak, carbon monoxide or
  triggered, depending on the detector; alarm in progress, tamper, battery
  level, low battery, radio signal, temperature, humidity, detector reachable,
  as far as the zone reports them.
- Scene triggers "AX PRO alarm triggered" and "AX PRO armed or disarmed",
  scene action "Arm or disarm the AX PRO" (one area or all of them).
- Dashboard widget "AX PRO alarm": mode of the areas, detecting zones, faults,
  arming buttons (disarm with confirmation), each block can be hidden.
- Arming from Gladys: off, arm only (default) or arm and disarm.
- A refused user or password stops the reads at once, so the panel does not
  lock the user; a locked user is told.

[Unreleased]: https://github.com/guim31/gladys-hikvision-ax-pro/commits/main

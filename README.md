# Grit Chat

A consumer chat app that runs on [Hop](https://github.com/hopmesh/hop). Its real purpose is to be a
field test of the transport, so the numbers it collects matter more than the number of installs.

The app is Grit Chat. "BurnChat" was the internal codename and is retired: the repository, the
Xcode target and the React Native module are all `GritChat` or `grit-chat` now. It survives only in
historical records, where rewriting it would falsify what actually happened.

## What the app is

React Native on iOS and Android. The seam rule from the old Swift app carries over exactly: every
Hop touchpoint lives in `src/hop/` (the seam), screens and stores never import the SDK, and the seam
is the only file that changes when the SDK surface moves.

| Path | What it is |
|---|---|
| `src/` | The app: screens, stores, seam, design system, unit-tested pure logic. |
| `ios/` | The React Native Xcode project. |
| `Sources/GritRelayNode/` | The proof harness. Not a product feature: it is the second, independent Hop node for the proof ladder in `PATH.md`. |
| `e2e/` | The Detox suite: 19 scenarios, 116 steps, every scenario class sabotage-proven. |

## Status, honestly

On 27 December 2026 two physical devices on the published 0.0.7 package exchanged messages in both
directions through the relay, over Bluetooth and over the local network (row A7 of the ladder in
[`PATH.md`](PATH.md)):

- A physical iPad (A16), device fingerprint `1a1c80e24b9c`, and a physical Pixel 7, device
  fingerprint `99fee17211cb`.
- Through the hosted relay: a direct message each way (`delivered=true`, `forwardHops=2`), and a
  channel with typed envelopes hosted by each device in turn.
- Over Bluetooth with the relay not dialed: a message each way, one hop.
- Over the local network with the relay not dialed: a message each way, one hop.
- A message sent to an app that was closed arrived when the app was opened, and the sender was
  told.
- With another app in front on the iPad, Grit still received a message over Bluetooth from the
  Pixel (row A8). The build before commit `6e02b79` did not.

The first handset exchange, from before any package was published, is still on record: a physical
iPhone XR, device fingerprint `47677f5c8bf3`, sent `GCPHYS-BEB09E02-2FF3-4032-BD3C-6C5B69457DE6`
through a relay and the Pixel rendered that exact nonce as received. For that exchange the raw
command, device identifiers, sender trace, receiver hierarchy, and reviewed physical receipt
screenshot live in the private operator evidence record.

## Limits

Every radio result is one hop between two devices, from one run of each leg. It is not mesh
delivery, and it says nothing about range or about a crowd of phones. The 0.0.7 package ships the
Bluetooth and local network bearers (`setBearerEnabled`), and the app keeps both off until a person
switches one on from the identity screen. During the radio legs a third Hop node was in Bluetooth
range, Hop's demo app on another phone, and it linked to the Pixel. The traces report one hop.

The iOS device was an iPad. On 0.0.7 a physical iPhone has sent one message to the Pixel through
the relay, and nothing else has run on one.

On iOS the app declares the Bluetooth background modes, so Bluetooth stays up while another app is
in front. That was checked on an unlocked iPad with an Android phone sending, 30 seconds and 3
minutes after the other app came to the front. A locked device, two iOS devices, the local network
link behind another app, and what it costs the battery are not measured.

Two defects in the app showed up on the Pixel. On Android 17 the app does not ask for the local
network permission, so that link stays down unless the permission was granted some other way; the
local network legs ran after it was granted from the command line (#23). And a long chat does not
always open at its newest message (#24).

The hosted relay is one relay, and a fleet of relays remains unproven.

On 0.0.6 the same phone to phone legs mostly failed (row A5). That is how two defects in Hop's core
were found (hopmesh/hop#528 and hopmesh/hop#529), and 0.0.7 carries the changes for both.

The app now builds on 0.1.0. Every device result above was measured on 0.0.7 or earlier: no phone
or tablet has run 0.1.0. On 0.1.0 the simulator suite has run, and two command line nodes have
exchanged messages through a relay built from the 0.1.0 tag.

On the 0.1.0 packages 17 of the simulator suite's 18 scenarios passed; the suite ran without its
voice note scenario. The one that failed is the refused location prompt, and it passed when run by
itself afterwards. It does not use the packages: it passes only when the test answers the system
prompt within the app's ten second limit (#18). It failed the same way on 0.0.5, and all 18 passed
on 0.0.6. The suite has not been run on 0.0.7. `PATH.md` has the measurements.

## Working path

`PATH.md` is the single ladder: rungs 0 through 3, the exact commands, and the real traces. The
Detox suite is the regression net for what the rungs prove.

```
npm ci
npx tsc --noEmit && npx jest
npx detox test --configuration ios.sim.debug -- --profile full
```

CI builds the harness and both release apps, typechecks, and runs the unit suite. The Detox suite
needs a simulator and a live relay and runs locally, per `PATH.md`.

## The dependency seam, and how it is meant to change

The seam uses `@hop-mesh/react-native` 0.1.0 installed from the
[hopmesh/hop GitHub release](https://github.com/hopmesh/hop/releases/tag/v0.1.0). The Swift
harness uses `hop-sdk-apple` 0.1.0.

Since 0.1.0 the app's relay link is a private one. The app signs in to the relay with a throwaway
identity, so the relay does not learn the phone's permanent address. On 0.0.7 the package could
only make an identified link, which showed the relay that address.

## Licence

Grit Chat's own code is licensed under the **Apache License, Version 2.0**. The full text is in
[`LICENSE`](LICENSE), and `Copyright 2026 Grit Chat LLC`.

Hop dependencies are Hop Mesh, LLC's work rather than Grit Chat LLC's and are licensed separately.
[`NOTICE`](NOTICE) records their attribution.

Apache-2.0 section 6 grants no trademark rights, and nothing here grants any right to the Grit Chat
name or marks.

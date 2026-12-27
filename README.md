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

Two physical handsets exchanged a fresh direct message through the RelayBearer:

- Physical iPhone XR, device fingerprint `47677f5c8bf3`, sent
  `GCPHYS-BEB09E02-2FF3-4032-BD3C-6C5B69457DE6`.
- Physical Pixel 7, device fingerprint `99fee17211cb`, rendered that exact nonce as received.
- The sender trace returned `delivered=true`, `relayed=1`, and `forwardHops=2`.

[`PATH.md`](PATH.md) records the anonymous public proof. The raw command, device identifiers,
sender trace, receiver hierarchy, and reviewed physical receipt screenshot live in the private
operator evidence record.

## Limits

This result was carried over a relay. The 0.0.7 package ships Bluetooth and local network bearers
(`setBearerEnabled`) and starts them on its own wherever the host already allows it. The app keeps
both off until a person switches one on from the identity screen. Neither has carried a message
between two handsets yet, so radio discovery and direct local transport remain unproven. The
hosted relay carried the three legs of row A4 below; it is one relay, and a fleet of relays remains
unproven. The Pixel receipt screen was read from physical hardware;
no physical iPhone screenshot was captured.

One handset result is on a published package: on 0.0.6 a physical Pixel 7 sent a message that was
confirmed, received one, and hosted a channel, all through the hosted relay with a command line
node on a Mac at the other end (row A4 of the Android ladder). That is one phone, not phone to
phone. The handset exchange above and the other recorded handset results predate the published
packages, and no published package has run on a physical iPhone.

On the 0.0.6 packages all 18 scenarios of the simulator suite passed; the suite ran without its
voice note scenario. One of the 18, the refused location prompt, failed on 0.0.5. It does not use
the packages: it passes only when the test answers the system prompt within the app's ten second
limit. `PATH.md` has the measurements.

The app now builds on the 0.0.7 packages. Every result named in this file was measured on 0.0.6 or
earlier, and none has been repeated on 0.0.7.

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

The seam uses `@hop-mesh/react-native` 0.0.7 installed from the
[hopmesh/hop GitHub release](https://github.com/hopmesh/hop/releases/tag/v0.0.7). The Swift
harness uses `hop-sdk-apple` 0.0.7.

## Licence

Grit Chat's own code is licensed under the **Apache License, Version 2.0**. The full text is in
[`LICENSE`](LICENSE), and `Copyright 2026 Grit Chat LLC`.

Hop dependencies are Hop Mesh, LLC's work rather than Grit Chat LLC's and are licensed separately.
[`NOTICE`](NOTICE) records their attribution.

Apache-2.0 section 6 grants no trademark rights, and nothing here grants any right to the Grit Chat
name or marks.

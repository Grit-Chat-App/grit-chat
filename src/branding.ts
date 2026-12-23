// The single home of every user-visible product string for the React Native app, mirroring the Swift
// app's AppBranding.swift. The old "BurnChat" codename is retired everywhere, including the target,
// module, package and repository names. User-visible strings never carried it and still do not. If the pending trademark opinion on "Grit Chat" comes back
// badly, this module is the seam that makes a second rename cheap.
//
// The naming position (from AppBranding.swift, still current): a live Class 38 mark exists (Grit Media
// LLC, reg 4792116, television broadcasting) in a crowded field that also includes Garmin and Team
// Grit. The services look unrelated, but no trademark opinion has been obtained.

export const Branding = {
  /** The product name. iOS Info.plist CFBundleDisplayName and Android app_name stay in sync by hand. */
  displayName: 'Grit Chat',

  /** What the app does, stated as a fact and nothing more. */
  tagline: 'Messages carried device to device',

  /** The approved endorsement shape. Hop is the network this app runs on, not part of its name. */
  runsOn: 'Runs on Hop',

  /** First screen, no contacts. The product is a messenger: emptiness is "nobody has you yet". */
  emptyHeadline: 'Nobody here yet',
  emptyLead:
    'You have an address. Nobody else has it until you show it to them, or they show you theirs.',

  /**
   * Honest transport summary. Every clause here is a fact about this build, not a roadmap: a relay
   * carries messages, and so do Bluetooth and the local network once a person switches them on. A
   * radio links to whichever phone is there and says nothing about whose it is.
   */
  transportReality:
    'No phone number, no account, no server that can read your messages. Messages leave this device ' +
    'through a relay, and over Bluetooth or the local network when you switch them on. A radio ' +
    'links to whichever phone it finds, so you still reach a person by knowing their address.',

  /**
   * What each radio is for. "For" and never "reaches": switching a radio on only starts it, and a
   * linked phone is the first sign that it works.
   */
  radioBluetooth: 'For phones close by. No network needed.',
  radioLocalNetwork: 'For phones on the same Wi-Fi. No internet needed.',

  /**
   * Said under a radio that is on with nobody linked. iOS shows its own request the first time a
   * radio starts and never tells the app what was answered, so a refusal there looks exactly like a
   * radio with nobody around.
   */
  radioIosHint: 'If you told iOS no, allow it for Grit Chat in Settings.',

  /** Shown when no relay endpoint is configured. There is deliberately no default to fall back to. */
  relayUnconfigured:
    'No relay configured, so messages leave this device only through a phone linked over Bluetooth ' +
    'or the local network. Set a relay endpoint below, or build with GRIT_RELAY_URL set.',

  /**
   * What relay "carrying" does and does not mean. The bearer moves opaque bytes and cannot read the
   * protocol, so an open socket is not proof the relay accepted anything. A message arriving is.
   */
  relayMeaning:
    'Carrying means the socket is open and the core is driving the link. It does not prove the relay ' +
    'accepted anything: the bearer moves sealed bytes and cannot read the protocol. A delivered ' +
    'message is the only proof of that.',
} as const;

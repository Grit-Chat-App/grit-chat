// The proof run: one real message from THIS app's node to a second, independent Hop node, with the
// delivery status the protocol reports. It goes through a running relay unless the launch picked one
// radio (--grit-transport ble or lan), in which case the relay is not dialed at all.
//
// WHY THIS REPLACED A LOOPBACK CHECK. An in-process loopback pair proves the bridge and the core on
// one device, and nothing whatsoever about two devices: both ends share a process, so the bytes never
// touch a network. The bar for this app is a message that leaves the device, crosses a relay, and
// comes back confirmed. So the proof run sends through the configured relay to an address given at
// launch, and reports what the core says happened.
//
// It deliberately uses the ORDINARY product path: seam.send plus the conversation store, so the
// message appears in the conversation with its hop trace exactly as a human's message would. The only
// thing the proof adds is that it is triggered by a launch argument and writes its trace to a file, so
// a run can be driven and read from a command line without tapping the screen.

import RNFS from 'react-native-fs';

import {AppConfig, ProofTransport} from '../config';
import {ConversationStore, shortAddress} from '../store/conversations';
import {BearerStates, GritSeam} from './seam';

export interface ProofTrace {
  ok: boolean;
  /** The path --grit-transport picked, or null when the flag was absent and the run is judged as a relay run. */
  transport: ProofTransport | null;
  /** Each path's state when the trace was written: disabled, enabled, or active. */
  bearers: BearerStates;
  selfAddress: string;
  peerAddress: string;
  nonce: string;
  body: string;
  bundleId: string;
  relayUrl: string | null;
  relayState: string;
  relayDetail?: string;
  /** Every delivery snapshot the core reported, in order. */
  statusHistory: {relayed: number; delivered: boolean; forwardHops: number; forwardMs: number}[];
  delivered: boolean;
  relayed: number;
  forwardHops: number;
  forwardMs: number;
  timedOut: boolean;
  isPersistent: boolean;
  prekeyPublished: boolean;
  elapsedMs: number;
  error?: string;
  proves: string;
  doesNotProve: string;
}

/** Where the trace lands so a host can read it without the screen. */
export const PROOF_TRACE_FILENAME = 'grit-proof.json';

const PATHS = ['ble', 'lan', 'relay', 'lora'] as const;

export function proofPassed(
  transport: ProofTransport,
  delivered: boolean,
  hops: number,
  bearers: BearerStates,
): boolean {
  if (!delivered) return false;
  const others = PATHS.filter((path) => path !== transport);
  if (transport === 'relay') {
    // Two hops is this device to the relay to the peer. With a radio link live the same count
    // could be a radio path, so a relay verdict needs every radio without a link.
    return hops === 2 && others.every((path) => bearers[path] !== 'active');
  }
  // One hop is a direct link, and it can only be the chosen radio when every other path is off.
  return hops === 1 && bearers[transport] === 'active' && others.every((path) => bearers[path] === 'disabled');
}

const RADIO_NAME = {ble: 'Bluetooth', lan: 'local network'} as const;

/** What a passing trace establishes for the path it was judged on, and what it leaves open. */
function claims(transport: ProofTransport): {proves: string; doesNotProve: string} {
  if (transport === 'relay') {
    return {
      proves:
        'A real message left this device, crossed a running hop-relayd as sealed bytes the relay ' +
        'cannot read, reached a second independent Hop node, and the destination confirmed ' +
        'delivery back to this sender with a forward hop count from the protocol.',
      doesNotProve:
        'Radio discovery or direct delivery: the peer was reached by knowing its address, and no ' +
        'radio link was live. Nor what the other node runs on: nothing in this trace identifies ' +
        'its hardware.',
    };
  }
  return {
    proves:
      `A real message left this device over a direct ${RADIO_NAME[transport]} link, with the relay ` +
      'not dialed and every other path disabled, reached a second Hop node one hop away, and the ' +
      'destination confirmed delivery back to this sender.',
    doesNotProve:
      'Delivery through the relay. Nor what the other node runs on: nothing in this trace ' +
      'identifies its hardware.',
  };
}

export async function runProof(
  seam: GritSeam,
  store: ConversationStore,
  config: AppConfig,
): Promise<ProofTrace | null> {
  const peer = config.proofPeer ?? (config.transportError == null ? null : '');
  if (peer == null) {
    return null;
  }
  const nonce = config.proofNonce ?? `no-nonce-${Date.now()}`;
  const startedAt = Date.now();
  const relay = seam.relayState();
  const body = `grit proof ${nonce}`;
  // A launch without --grit-transport is the ordinary app, and its run is judged as a relay run.
  const judgedAs = config.transport ?? 'relay';

  const base = {
    selfAddress: seam.address,
    peerAddress: peer,
    nonce,
    body,
    relayUrl: seam.relayUrl(),
    relayState: relay.state,
    relayDetail: relay.detail,
    isPersistent: seam.isPersistent,
    prekeyPublished: seam.prekeyPublished,
    transport: config.transport,
    ...claims(judgedAs),
  };

  try {
    if (config.transportError != null) throw new Error(config.transportError);
    // The peer becomes a real contact, so the message lands in a real conversation rather than in a
    // side channel that only the proof can see.
    await store.addContact(peer, shortAddress(peer));

    const outcome = await seam.send(peer, body, {
      onAccepted: (id) => store.appendOutbound(peer, body, id),
      onUpdate: (id, status) => store.applyDelivery(id, status),
    });
    await store.applyDelivery(outcome.id, outcome.final);

    const after = seam.relayState();
    const trace: ProofTrace = {
      ...base,
      relayState: after.state,
      relayDetail: after.detail,
      bearers: seam.bearerStates(),
      ok: proofPassed(judgedAs, outcome.delivered, outcome.final.forwardHops, seam.bearerStates()),
      bundleId: outcome.id,
      statusHistory: outcome.history,
      delivered: outcome.delivered,
      relayed: outcome.final.relayed,
      forwardHops: outcome.final.forwardHops,
      forwardMs: outcome.final.forwardMs,
      timedOut: outcome.timedOut,
      elapsedMs: Date.now() - startedAt,
    };
    await writeTrace(trace);
    return trace;
  } catch (e) {
    const trace: ProofTrace = {
      ...base,
      ok: false,
      bearers: seam.bearerStates(),
      bundleId: '',
      statusHistory: [],
      delivered: false,
      relayed: 0,
      forwardHops: 0,
      forwardMs: 0,
      timedOut: false,
      elapsedMs: Date.now() - startedAt,
      error: String(e),
    };
    await writeTrace(trace);
    return trace;
  }
}

async function writeTrace(trace: ProofTrace): Promise<void> {
  try {
    await RNFS.writeFile(
      `${RNFS.DocumentDirectoryPath}/${PROOF_TRACE_FILENAME}`,
      JSON.stringify(trace, null, 2),
      'utf8',
    );
  } catch {
    // A trace that cannot be written must not fail the run: the on-screen panel still shows it, and
    // the file is a convenience for a command line, not the result itself.
  }
}

/** One line summarising a trace, for the on-screen panel and for a host reading the file. */
export function proofSummary(t: ProofTrace): string {
  if (t.error != null) {
    return `FAIL: ${t.error}`;
  }
  const verdict = t.ok ? 'PASS' : 'FAIL';
  return (
    `${verdict}: delivered=${t.delivered} relayed=${t.relayed} forwardHops=${t.forwardHops} ` +
    `via ${t.relayUrl ?? 'no relay'} in ${t.elapsedMs} ms`
  );
}

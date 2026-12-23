// The status vocabulary is the app's honesty surface: it decides whether a message reads as
// "confirmed" or "carried by two peers, not confirmed". These tests pin the distinctions that must
// never collapse into one another, because collapsing them is exactly how a messenger starts lying.

import {
  compactInboundDeliveryText,
  compactOutboundDeliveryText,
  inboundTrace,
  outboundTrace,
  radioRefusal,
  radioState,
  RadioStateName,
  radioView,
  relayPlain,
  relayView,
  reachView,
} from '../src/design/status';
import {androidRadioPermissions} from '../src/hop/seam';

describe('outbound trace states stay distinguishable', () => {
  it('separates accepted-but-uncarried from carried-but-unconfirmed', () => {
    const uncarried = outboundTrace({sendState: 'sent', relayed: 0});
    const carried = outboundTrace({sendState: 'sent', relayed: 2});

    expect(uncarried.kind).toBe('ring');
    expect(uncarried.label).toContain('nobody carrying');
    expect(carried.kind).toBe('run');
    expect(carried.nodes).toBe(2);
    expect(carried.label).toContain('carried by 2 peers');
    // The two must differ in shape, not only in wording or colour.
    expect(carried.kind).not.toBe(uncarried.kind);
  });

  it('marks delivery with a terminal cap and reports the hop count', () => {
    const view = outboundTrace({
      sendState: 'delivered',
      relayed: 1,
      forwardHops: 2,
    });
    expect(view.cap).toBe('confirmed');
    expect(view.nodes).toBe(2);
    expect(view.label).toBe('delivered via 2 hops');
    expect(view.tone).toBe('confirmed');
  });

  it('does not put a forward duration on the delivered label', () => {
    const view = outboundTrace({
      sendState: 'delivered',
      forwardHops: 2,
    });
    expect(view.label).toBe('delivered via 2 hops');
    expect(view.label).not.toMatch(/\d+\s*(ms|s)\b/);
  });



  it('never claims delivery for a message still travelling', () => {
    const travelling = outboundTrace({sendState: 'sent', relayed: 3});
    expect(travelling.cap).toBe('travelling');
    expect(travelling.label).toContain('not confirmed');
    expect(travelling.tone).not.toBe('confirmed');
  });

  it('shows a broken run for a failed send', () => {
    const failed = outboundTrace({sendState: 'failed'});
    expect(failed.cap).toBe('broken');
    expect(failed.label).toBe('not sent');
  });

  it('shows sending as a hollow ring with no cap', () => {
    const sending = outboundTrace({sendState: 'sending'});
    expect(sending.kind).toBe('ring');
    expect(sending.cap).toBe('none');
  });

  it('says one hop in the singular', () => {
    expect(outboundTrace({sendState: 'delivered', forwardHops: 1}).label).toBe('delivered via 1 hop');
  });
});

describe('compact primary delivery wording', () => {
  it('states sending, unconfirmed, delivered, and failed without the old trace diagram', () => {
    expect(compactOutboundDeliveryText({sendState: 'sending'})).toBe('Sending');
    expect(compactOutboundDeliveryText({sendState: 'sent', relayed: 2})).toBe('Waiting for delivery');
    expect(compactOutboundDeliveryText({sendState: 'delivered', forwardHops: 2})).toBe('Delivered · 2 hops');
    expect(compactOutboundDeliveryText({sendState: 'failed'})).toBe('Not delivered');
  });

  it('does not call an unconfirmed handoff a retry when no resend happened', () => {
    expect(compactOutboundDeliveryText({sendState: 'sent', relayed: 1})).not.toMatch(/retry/i);
  });

  it('keeps received hop text compact without claiming a named route', () => {
    expect(compactInboundDeliveryText(2)).toBe('Received · 2 hops');
    expect(compactInboundDeliveryText(2)).not.toMatch(/via|route/i);
  });
});

describe('inbound trace', () => {
  it('reports the physical route that reached this device', () => {
    expect(inboundTrace(3).label).toBe('3 hops to reach you');
    expect(inboundTrace(1).label).toBe('1 hop to reach you');
  });

  // DELIBERATE CHANGE. This asserted `inboundTrace(0).nodes === 1`, titled "draws at least one node
  // even for a zero hop count", which was correct for a drawing that put one dot per peer and needed
  // something to draw. The trace now prints this number in a circle, so a floor of 1 would make the
  // numeral read 1 while the caption beside it reads "0 hops to reach you". The graphic and the words
  // have to agree, so the floor is gone and zero renders as the hollow ring.
  it('does not invent a hop that the protocol did not report', () => {
    expect(inboundTrace(0).nodes).toBe(0);
    expect(inboundTrace(0).label).toBe('0 hops to reach you');
  });
});

describe('relay states', () => {
  it('gives all four states different glyphs', () => {
    const glyphs = (['unconfigured', 'connecting', 'up', 'down'] as const).map(
      (s) => relayView(s).glyph,
    );
    expect(new Set(glyphs).size).toBe(4);
  });

  it('distinguishes an unset relay from an offline endpoint', () => {
    const unset = relayView('unconfigured');
    expect(unset.label).toBe('relay not configured');
    expect(unset.tone).not.toBe('failed');
    expect(relayView('down').label).toBe('relay offline');
    expect(relayView('down').tone).toBe('failed');
  });

  it('only draws the underline cue when the link is carrying', () => {
    expect(relayView('up').underline).toBe(true);
    expect(relayView('connecting').underline).toBe(false);
    expect(relayView('down').underline).toBe(false);
    expect(relayView('unconfigured').underline).toBe(false);
  });
});

describe('radio states', () => {
  it('says neither on nor off before the node has reported', () => {
    // A radio the person left on comes back on at launch, so "off" here would be a guess.
    const view = radioView(radioState(undefined, undefined, false));
    expect(view.label).not.toMatch(/\b(on|off)\b/);
    expect(view.locked).toBe(true);
  });

  it('holds the switch where the person put it until the answer comes back', () => {
    // The node still reports the old state for as long as Android's permission request is up.
    expect(radioView(radioState('disabled', true, false))).toMatchObject({on: true, locked: true});
    expect(radioView(radioState('active', false, false))).toMatchObject({on: false, locked: true});
  });

  it('puts a refused radio back to off, open to another try', () => {
    const refused = radioView(radioState('disabled', undefined, true));
    expect(refused).toMatchObject({on: false, locked: false, tone: 'failed'});
    expect(refused.label).not.toBe(radioView('off').label);
  });

  it('does not call a radio off because switching it off failed', () => {
    expect(radioState('enabled', undefined, true)).toBe('on');
    expect(radioState('active', undefined, true)).toBe('linked');
  });

  it('never presents on as working', () => {
    // iOS does not tell the app whether it let the radio run, so on is a setting and not a result.
    const on = radioView('on');
    expect(on.label).toMatch(/no phone linked/);
    expect(on.label).not.toMatch(/work|reach|connect|ready|active|carry/i);
    expect(on.tone).not.toBe('confirmed');
    expect(on.glyph).not.toBe(radioView('linked').glyph);
  });

  it('tells every state apart in words', () => {
    const states: RadioStateName[] = [
      'starting', 'off', 'refused', 'turningOn', 'turningOff', 'on', 'linked',
    ];
    expect(new Set(states.map((s) => radioView(s).label)).size).toBe(states.length);
  });
});

describe('why a radio did not switch', () => {
  it('names each Android permission the way Android settings lists it', () => {
    const shown = (permissions: string[]) =>
      permissions.map((permission) => radioRefusal(true, {message: `not granted: ${permission}`, permission}));

    // Taken from what the seam really asks for, so a permission added there cannot reach a person raw.
    const nearby = [
      ...androidRadioPermissions('ble', 'android', 31),
      ...androidRadioPermissions('lan', 'android', 37, 37),
    ];
    expect(nearby).toHaveLength(4);
    for (const text of shown(nearby)) {
      expect(text).toMatch(/^Nearby devices permission is off\./);
      expect(text).not.toContain('android.permission');
    }

    const older = androidRadioPermissions('ble', 'android', 30);
    expect(older).toHaveLength(1);
    expect(shown(older)[0]).toMatch(/^Location permission is off\./);
  });

  it('passes any other reason on, with the direction that failed', () => {
    expect(radioRefusal(true, {message: 'node closed'})).toBe('Did not switch on: node closed');
    expect(radioRefusal(false, {message: 'node closed'})).toBe('Did not switch off: node closed');
  });
});

describe('peer reachability vocabulary', () => {
  it('offers no direct-radio state, because a radio link is never tied to a person', () => {
    // The node reports a link per radio, not per peer. If it ever names the linked peer, this test
    // should be updated deliberately rather than the UI quietly gaining a "nearby" claim it cannot
    // support.
    expect(reachView('relay').label).toBe('reachable through the relay');
    expect(reachView('norelay').label).toBe('no path right now');
  });
});

describe('the plain relay sentence a person reads', () => {
  const states = ['up', 'connecting', 'retrying', 'down', 'unconfigured'] as const;

  it('says something for every state', () => {
    for (const state of states) {
      expect(relayPlain(state).length).toBeGreaterThan(20);
    }
  });

  it('names a linked phone as the only other way out, and never claims delivery or a nearby person', () => {
    // Rewritten on purpose when the radio switches landed. While the relay cannot carry anything, the
    // sentence says what still can: a phone linked over a radio. It never says whose phone that is or
    // that anything arrived, because a link is reported per radio and proves nothing about delivery.
    for (const state of states) {
      const sentence = relayPlain(state);
      expect(sentence).not.toMatch(/mesh|device to device|nearby|peer to peer|offline delivery/i);
      if (state !== 'up') {
        expect(sentence).toContain(
          'messages leave this device only through a phone linked over Bluetooth or the local network',
        );
      }
    }
  });

  it('is a sentence, not the pool telemetry line', () => {
    // The pool line is machine-generated and belongs in the mono face under the sentence. If it ever
    // becomes the plain text, the home screen is back to reading as a protocol demo.
    for (const state of states) {
      expect(relayPlain(state)).not.toMatch(/endpoint\(s\)|dialable|next try in/);
    }
  });

  it('names the relay as the thing that carries, in every state that is not carrying', () => {
    for (const state of ['connecting', 'retrying', 'down', 'unconfigured'] as const) {
      expect(relayPlain(state)).toMatch(/relay/i);
      // Each non-carrying state has to say where messages actually are: on this device.
      expect(relayPlain(state)).toMatch(/this device/i);
    }
  });
});

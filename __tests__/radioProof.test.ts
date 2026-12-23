jest.mock('react-native-fs', () => ({DocumentDirectoryPath: '/tmp', writeFile: jest.fn()}));
import {decodeHpsEnvelopes, encodeHpsEnvelopes} from '@hop-mesh/react-native';
import {parseProofFlags} from '../src/config';
import {androidRadioPermissions, BearerStates, relayBearerState} from '../src/hop/seam';
import {proofPassed, runProof} from '../src/hop/proofRun';
import {runChannelJoin} from '../src/hop/channelProof';
import RNFS from 'react-native-fs';

const disabled: BearerStates = {ble: 'disabled', lan: 'disabled', relay: 'disabled', lora: 'disabled'};

describe('launch flags', () => {
  it.each(['relay', 'ble', 'lan'] as const)('selects %s', (transport) => {
    expect(parseProofFlags(['--grit-transport', transport]).transport).toBe(transport);
  });
  it('leaves the transport unset without the flag and rejects an unknown or missing value', () => {
    // No flag is the ordinary app, which is not the same thing as a relay-only proof launch.
    expect(parseProofFlags([])).toMatchObject({transport: null, transportError: null});
    expect(parseProofFlags(['--grit-transport', 'lora'])).toMatchObject({transport: null, transportError: expect.stringContaining('lora')});
    expect(parseProofFlags(['--grit-transport']).transportError).toContain('missing');
  });
  it('writes a failed trace for an unknown transport', async () => {
    const flags = parseProofFlags(['--grit-transport', 'lora']);
    const seam = {
      address: 'self', relayState: () => ({state: 'unconfigured'}), relayUrl: () => null,
      bearerStates: () => disabled, isPersistent: true, prekeyPublished: false,
    };
    const trace = await runProof(seam as never, {} as never, {...flags, proofPeer: null, proofNonce: null} as never);
    expect(trace).toMatchObject({ok: false, error: expect.stringContaining('lora')});
    expect(RNFS.writeFile).toHaveBeenCalled();
  });
  it('parses channel join and envelope flags', () => {
    expect(parseProofFlags(['--grit-channel-join', 'address/path', '--grit-channel-envelope'])).toMatchObject({channelJoin: 'address/path', channelEnvelope: true});
    expect(parseProofFlags([])).toMatchObject({channelJoin: null, channelEnvelope: false});
  });
});

describe('delivery verdict', () => {
  it('requires exactly two hops through the relay', () => {
    expect(proofPassed('relay', true, 2, disabled)).toBe(true);
    expect(proofPassed('relay', true, 1, disabled)).toBe(false);
    expect(proofPassed('relay', false, 2, disabled)).toBe(false);
    // With a radio link live, two hops no longer has to mean the relay.
    expect(proofPassed('relay', true, 2, {...disabled, lan: 'active'})).toBe(false);
    expect(proofPassed('relay', true, 2, {...disabled, relay: 'active', lan: 'enabled'})).toBe(true);
  });
  it.each(['ble', 'lan'] as const)('requires one hop and only %s active', (bearer) => {
    const states = {...disabled, [bearer]: 'active'} as BearerStates;
    expect(proofPassed(bearer, true, 1, states)).toBe(true);
    expect(proofPassed(bearer, true, 2, states)).toBe(false);
    expect(proofPassed(bearer, true, 1, disabled)).toBe(false);
    expect(proofPassed(bearer, true, 1, {...states, relay: 'enabled'})).toBe(false);
  });
  it('maps the app relay instead of the package relay', () => {
    expect(relayBearerState(null, 'up')).toBe('disabled');
    expect(relayBearerState('ws://relay', 'connecting')).toBe('enabled');
    expect(relayBearerState('ws://relay', 'up')).toBe('active');
  });
});

describe('permission decisions', () => {
  it('requests local network only when both Android versions are at least 37', () => {
    expect(androidRadioPermissions('lan', 'android', 37, 36)).toEqual([]);
    expect(androidRadioPermissions('lan', 'android', 37, 37)).toEqual(['android.permission.ACCESS_LOCAL_NETWORK']);
    expect(androidRadioPermissions('lan', 'android', 36, 37)).toEqual([]);
    expect(androidRadioPermissions('lan', 'ios', 37)).toEqual([]);
  });
  it('selects bluetooth permissions by API level', () => {
    expect(androidRadioPermissions('ble', 'android', 30, 36)).toEqual(['android.permission.ACCESS_FINE_LOCATION']);
    expect(androidRadioPermissions('ble', 'android', 31, 36)).toEqual(['android.permission.BLUETOOTH_SCAN', 'android.permission.BLUETOOTH_CONNECT', 'android.permission.BLUETOOTH_ADVERTISE']);
  });
});

describe('envelope echo', () => {
  it.each([false, true])('joins and echoes the host frame when requested: %s', async (withEnvelopes) => {
    const envelopes = [{type: 'grit.proof.note', value: {text: 'hello'}}, {type: 'grit.proof.stamp', value: {nonce: 'path'}}];
    let listener: ((message: {path: string; sender: string; body: string; bodyBytes: Uint8Array}) => Promise<boolean>) | undefined;
    const publishChannel = jest.fn().mockResolvedValue('published');
    const publishChannelEnvelopes = jest.fn().mockResolvedValue('frame');
    const seam = {
      address: 'joiner', relayUrl: () => null, relayState: () => ({state: 'unconfigured'}),
      bearerStates: () => disabled,
      onChannelMessage: (cb: typeof listener) => { listener = cb; return () => {}; },
      joinChannel: async () => {
        await listener!({path: 'path', sender: 'host', body: 'hello', bodyBytes: new Uint8Array([104, 105])});
        if (withEnvelopes) await listener!({path: 'path', sender: 'host', body: '', bodyBytes: encodeHpsEnvelopes(envelopes)});
      },
      publishChannel, publishChannelEnvelopes,
    };
    const trace = await runChannelJoin(seam as never, 'host/path', undefined, withEnvelopes);
    expect(trace.ok).toBe(true);
    expect(publishChannel).toHaveBeenCalledTimes(1);
    if (withEnvelopes) {
      expect(publishChannelEnvelopes).toHaveBeenCalledWith('path', envelopes);
      expect(trace.envelopes).toEqual({sent: envelopes.map((item) => item.type), echoed: envelopes.map((item) => item.type)});
    } else {
      expect(publishChannelEnvelopes).not.toHaveBeenCalled();
    }
  });
  // The proof tells a plain reply from an envelope frame by whether the package can decode it.
  it('decodes an envelope frame back to its values and a plain body to nothing', () => {
    const envelopes = [{type: 'grit.proof.note', value: {text: 'hello'}}, {type: 'grit.proof.stamp', value: {nonce: 'path'}}];
    expect(decodeHpsEnvelopes(encodeHpsEnvelopes(envelopes))).toEqual(envelopes);
    expect(decodeHpsEnvelopes(new Uint8Array([104, 105]))).toBeNull();
  });
});

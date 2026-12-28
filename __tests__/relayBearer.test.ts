// How the relay link is brought up, which nothing on a screen shows.
//
// Since Hop 0.1.0 a relay link can be private: the app signs in to the relay with a throwaway
// identity, so the relay never learns the phone's permanent address. The package makes the link
// private when linkUp is given the relay's own address, and makes an identified link when it is
// not. Both kinds carry messages, so a build that dropped the address would pass every delivery
// check and tell the relay who the phone is. This is the one place that can notice.

import type {HopNode} from '@hop-mesh/react-native';
import {connectRelay} from '../src/hop/relayBearer';

class FakeSocket {
  static opened: FakeSocket[] = [];
  binaryType = '';
  closed = false;
  onopen: (() => void) | null = null;
  onerror: ((event: {message?: string}) => void) | null = null;
  onclose: ((event: {code?: number; reason?: string}) => void) | null = null;
  onmessage: ((event: {data?: unknown}) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.opened.push(this);
  }
  send(): void {}
  close(): void {
    this.closed = true;
  }
}

class FakeNode {
  linkUps: unknown[][] = [];
  linkDowns: number[] = [];
  onOutgoing(): {remove(): void} {
    return {remove: () => {}};
  }
  async linkUp(...args: unknown[]): Promise<void> {
    this.linkUps.push(args);
  }
  async linkDown(link: number): Promise<void> {
    this.linkDowns.push(link);
  }
  async bytesReceived(): Promise<void> {}
}

const globals = globalThis as unknown as {WebSocket?: unknown};
let platformSocket: unknown;

beforeEach(() => {
  platformSocket = globals.WebSocket;
  globals.WebSocket = FakeSocket;
  FakeSocket.opened = [];
});

afterEach(() => {
  globals.WebSocket = platformSocket;
});

describe('the relay link', () => {
  it('comes up as a private link: linkUp is given the address that was dialed', async () => {
    const node = new FakeNode();
    const dialing = connectRelay(node as unknown as HopNode, 'wss://relay.example/');
    expect(FakeSocket.opened).toHaveLength(1);
    expect(FakeSocket.opened[0].url).toBe('wss://relay.example/');
    FakeSocket.opened[0].onopen?.();
    const relay = await dialing;

    expect(node.linkUps).toEqual([[relay.link, 'dialer', 'wss://relay.example/']]);
    expect(relay.state()).toBe('up');

    await relay.close();
    expect(node.linkDowns).toEqual([relay.link]);
    expect(FakeSocket.opened[0].closed).toBe(true);
  });

  it('gives each relay its own address, so two relays never share a throwaway identity', async () => {
    const node = new FakeNode();
    const first = connectRelay(node as unknown as HopNode, 'wss://one.example/');
    FakeSocket.opened[0].onopen?.();
    const second = connectRelay(node as unknown as HopNode, 'ws://127.0.0.1:18765/');
    FakeSocket.opened[1].onopen?.();
    const links = await Promise.all([first, second]);

    expect(node.linkUps.map((args) => args[2])).toEqual(['wss://one.example/', 'ws://127.0.0.1:18765/']);
    expect(links[0].link).not.toBe(links[1].link);

    await Promise.all(links.map((link) => link.close()));
  });
});

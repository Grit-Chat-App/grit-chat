#!/usr/bin/env python3
"""Drive the handset legs of PATH.md's Android ladder (rows A4 to A8) between two real devices.

Both devices carry the proof build (chat.grit.app.proof). The Android phone is driven with adb and
read off its screen. The iPhone or iPad is driven with devicectl and read from the trace file each
proof writes into the app's container. Some legs use the command line node (swift build -c release).

    GRIT_ANDROID_SERIAL   adb serial of the Android phone
    GRIT_IOS_DEVICE       devicectl identifier of the iPhone or iPad
    GRIT_RELAY_URL        the relay both proof builds dial (default wss://relay.hopme.sh/)
    GRIT_NODE             the command line node (default .build/release/grit-relay-node)
    GRIT_LEGS_DIR         logs, pulled traces and the two addresses (default: handset-legs under the temp dir)

usage: handset-legs.py relay                   a message each way through the relay. Run it first:
                                               it reads both addresses, which the other legs need
       handset-legs.py radio ble|lan           one radio with the relay not dialed, each way
       handset-legs.py channel                 a channel with typed envelopes, hosted by each device in turn
       handset-legs.py behind [seconds]        Android sends over Bluetooth while the iOS app is behind Settings
       handset-legs.py closed [seconds]        Android sends through the relay while the iOS app is closed
       handset-legs.py node android|ios        that device and the command line node, each way
       handset-legs.py node-channel            Android hosts a channel, the command line node joins and replies
       handset-legs.py node-closed android|ios [seconds]
                                               a first message from a new node identity to a closed app

Every result is one line starting PASS or FAIL, with the evidence it was read from. Addresses are
printed shortened. Nothing is written outside GRIT_LEGS_DIR and the two apps' own sandboxes. The iOS
device must be unlocked, and a person has to answer its Bluetooth and local network prompts once.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone

BUNDLE = "chat.grit.app.proof"
ACTIVITY = f"{BUNDLE}/chat.grit.app.MainActivity"
IOS_PROCESS = "GritChat.app/GritChat"
BASE58 = r"[1-9A-HJ-NP-Za-km-z]"
RELAY = os.environ.get("GRIT_RELAY_URL", "wss://relay.hopme.sh/")
NODE = os.environ.get("GRIT_NODE", ".build/release/grit-relay-node")
OUT = os.environ.get("GRIT_LEGS_DIR", os.path.join(tempfile.gettempdir(), "handset-legs"))
SERIAL = os.environ.get("GRIT_ANDROID_SERIAL", "")
DEVICE = os.environ.get("GRIT_IOS_DEVICE", "")

PROOF_KEYS = ("ok", "transport", "delivered", "relayed", "forwardHops", "timedOut", "elapsedMs", "bearers", "relayState", "error")
CHANNEL_KEYS = ("ok", "side", "path", "memberJoined", "listedAfterRegister", "reachAfter", "envelopes", "bearers", "relayState", "error")


def now():
    return datetime.now(timezone.utc).strftime("%H:%M:%SZ")


def stamp(prefix):
    return prefix + datetime.now(timezone.utc).strftime("%H%M%S")


def sh(argv, timeout=90):
    done = subprocess.run(argv, capture_output=True, text=True, timeout=timeout)
    return done.returncode, (done.stdout + done.stderr)


def short(text):
    """Addresses are identities. Print the first eight characters only."""
    return re.sub("(" + BASE58 + "{8})" + BASE58 + "{32,42}", r"\1..", str(text))


def result(ok, text):
    print(f"{'PASS' if ok else 'FAIL'}: {short(text)}")
    return bool(ok)


def need(*names):
    missing = [n for n in names if not os.environ.get(n)]
    if missing:
        raise SystemExit(f"set {', '.join(missing)} (see the top of this file)")


# ---------------------------------------------------------------- the Android phone

def adb(*args, timeout=90):
    return sh(["adb", "-s", SERIAL, *args], timeout=timeout)


def android_start(args):
    rc, out = adb("shell", f"am start -S -n {ACTIVITY} --es gritArgs '{args}'")
    if rc != 0 or "Error" in out:
        raise SystemExit(f"FAIL: the Android phone did not start the app: {out.strip()[:200]}")


def android_stop():
    adb("shell", "am", "force-stop", BUNDLE)
    time.sleep(5)
    return adb("shell", "pidof", BUNDLE)[1].strip()


def android_texts():
    adb("shell", "uiautomator", "dump", "/sdcard/grit-ui.xml")
    rc, xml = adb("shell", "cat", "/sdcard/grit-ui.xml")
    # uiautomator writes text='...' when the text itself holds a double quote (a channel verdict
    # does: reply="..."). Reading only text="..." returns nothing for that node.
    found = re.findall(r'''text=(?:"([^"]*)"|'([^']*)')''', xml)
    return [t for t in (a or b for a, b in found) if t.strip()]


def android_allow_prompts(seconds=12):
    """Tap Allow on Android's own permission dialogs for a few seconds after a launch."""
    tapped = []
    deadline = time.time() + seconds
    while time.time() < deadline:
        adb("shell", "uiautomator", "dump", "/sdcard/grit-ui.xml")
        rc, xml = adb("shell", "cat", "/sdcard/grit-ui.xml")
        if "permissioncontroller" not in xml:
            if tapped:
                break
            time.sleep(1)
            continue
        hit = None
        for node in re.finditer(r'<node [^>]*?text="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml):
            if node.group(1) in ("Allow", "While using the app"):
                hit = (node.group(1), (int(node.group(2)) + int(node.group(4))) // 2, (int(node.group(3)) + int(node.group(5))) // 2)
                break
        if hit is None:
            time.sleep(1)
            continue
        adb("shell", "input", "tap", str(hit[1]), str(hit[2]))
        tapped.append(hit[0])
        time.sleep(1)
    return tapped


def android_swipe_up(times=1):
    for _ in range(times):
        adb("shell", "input", "swipe", "540", "1900", "540", "500", "250")
        time.sleep(0.6)


def android_address(texts):
    """The identity screen prints the address as chunks just above "Copy address"."""
    if "Copy address" not in texts:
        return None
    chunks = []
    for t in reversed(texts[:texts.index("Copy address")]):
        if re.fullmatch(BASE58 + "{4,14}", t):
            chunks.append(t)
        elif chunks:
            break
    address = "".join(reversed(chunks))
    return address if 40 <= len(address) <= 50 else None


def android_identity():
    android_start("--grit-transport relay --grit-screen identity")
    texts = []
    for _ in range(15):
        time.sleep(1.5)
        texts = android_texts()
        address = android_address(texts)
        link = next((t for t in texts if "relay" in t.lower() and "link" in t.lower()), "")
        if address and "open" in link:
            return address, link
    raise SystemExit(f"FAIL: the Android identity screen never showed an address and an open relay link: {texts[:12]}")


def android_panel(wait_s=60):
    """Scroll the identity screen to its end and read the "Last proof run" panel."""
    deadline = time.time() + wait_s
    while time.time() < deadline:
        android_swipe_up(3)
        hits = [t for t in android_texts() if t.startswith(("PASS", "FAIL"))]
        if hits:
            return hits[-1]
        time.sleep(2)
    return None


def android_chat(peer, nonce, radio="relay", wait_s=60):
    """Restart the app on the chat with this peer and look for the nonce.

    Fifteen seconds after a restart is too early, and a long chat does not always open at its
    newest message (#24), so this polls for a minute and scrolls toward the end between reads.
    """
    android_start(f"--grit-transport {radio} --grit-screen chat --grit-chat-peer {peer}")
    deadline = time.time() + wait_s
    while time.time() < deadline:
        time.sleep(1.5)
        texts = android_texts()
        at = [i for i, t in enumerate(texts) if nonce in t]
        if at:
            return texts[at[-1]:at[-1] + 3]
        android_swipe_up(2)
    return None


# ---------------------------------------------------------------- the iPhone or iPad

def devicectl(*args, timeout=60):
    return sh(["xcrun", "devicectl", "device", *args], timeout=timeout)


def ios_launch(*args):
    rc, out = devicectl("process", "launch", "--device", DEVICE, "--terminate-existing", BUNDLE, *args)
    if "Locked" in out or "could not be, unlocked" in out:
        return "locked", out
    return ("ok" if rc == 0 else "error"), out


def ios_pid():
    rc, out = devicectl("info", "processes", "--device", DEVICE)
    for line in out.splitlines():
        if IOS_PROCESS in line:
            return line.split()[0]
    return None


def ios_close():
    """Terminate the app and return the pid running three seconds later, or None.

    Since the app declares the Bluetooth background modes, iOS starts it again by itself while a
    Hop phone nearby is advertising. A leg that needs the app closed stops the Android app first.
    """
    before = ios_pid()
    if before:
        devicectl("process", "terminate", "--device", DEVICE, "--pid", before, "--kill")
        time.sleep(3)
    after = ios_pid()
    if after and after != before:
        print(f"{now()} the iOS app came back by itself (pid {before}, then {after}): iOS restarts it for Bluetooth")
    return after


def ios_pull(name):
    dest = os.path.join(OUT, f"ios-{name}")
    if os.path.exists(dest):
        os.remove(dest)
    rc, out = devicectl("copy", "from", "--device", DEVICE, "--domain-type", "appDataContainer",
                        "--domain-identifier", BUNDLE, "--source", f"Documents/{name}", "--destination", dest)
    if rc != 0 or not os.path.exists(dest):
        return None
    try:
        return json.load(open(dest, encoding="utf-8"))
    except ValueError:
        return None


def ios_wait_trace(name, match, wait_s=75):
    """Poll the app's trace file until it carries this run's nonce or path."""
    deadline = time.time() + wait_s
    last = None
    while time.time() < deadline:
        trace = ios_pull(name)
        if trace is not None:
            last = trace
            if match(trace):
                return trace
        time.sleep(3)
    return last if last is not None and match(last) else None


def ios_ready():
    state, out = ios_launch("--grit-transport", "relay", "--grit-screen", "identity")
    if state == "locked":
        raise SystemExit("FAIL: the iOS device is locked: unlock it and set Auto-Lock to Never")
    if state != "ok":
        raise SystemExit(f"FAIL: the iOS device did not launch the app: {out.strip()[-300:]}")


def show_trace(trace, keys):
    return " ".join(f"{k}={json.dumps(trace.get(k))}" for k in keys)


# ---------------------------------------------------------------- the two addresses

def addresses():
    path = os.path.join(OUT, "addresses.json")
    return json.load(open(path)) if os.path.exists(path) else {}


def remember(**values):
    known = addresses()
    known.update({k: v for k, v in values.items() if v})
    json.dump(known, open(os.path.join(OUT, "addresses.json"), "w"))


def both_addresses():
    known = addresses()
    if not known.get("android") or not known.get("ios"):
        raise SystemExit("FAIL: run the relay legs first: both addresses come from them")
    return known


# ---------------------------------------------------------------- the command line node

def node_listen(log_path):
    """Start the node listening on the relay. Returns (process, its address)."""
    log = open(log_path, "w")
    listener = subprocess.Popen([NODE, "listen", RELAY], stdout=log, stderr=subprocess.STDOUT)
    for _ in range(30):
        time.sleep(0.5)
        text = open(log_path).read()
        found = re.search(r"listen address (" + BASE58 + "{40,50})", text)
        if found and "ws open" in text:
            return listener, found.group(1)
    listener.terminate()
    raise SystemExit("FAIL: the command line node did not open its relay link")


def node_lines(log_path, pattern=None):
    lines = [short(l) for l in open(log_path).read().splitlines() if l.strip()]
    return [l for l in lines if pattern is None or re.search(pattern, l)]


# ---------------------------------------------------------------- legs between the two devices

def leg_ios_sends(radio, android_addr):
    nonce = stamp("i2a")
    print(f"{now()} iOS sends to Android over {radio}, nonce {nonce}")
    state, out = ios_launch("--grit-transport", radio, "--grit-screen", "identity", "--grit-proof-peer", android_addr, "--grit-proof-nonce", nonce)
    if state != "ok":
        return result(False, f"iOS launch {state}: {out.strip()[-200:]}")
    trace = ios_wait_trace("grit-proof.json", lambda t: t.get("nonce") == nonce, wait_s=90)
    if trace is None:
        return result(False, "the iOS app wrote no trace for this nonce")
    remember(ios=trace.get("selfAddress"))
    seen = android_chat(trace.get("selfAddress"), nonce, radio)
    ok = result(trace.get("ok") and seen is not None, f"iOS trace {show_trace(trace, PROOF_KEYS)}")
    print(f"      Android chat near the nonce: {seen}")
    return ok


def leg_android_sends(radio, ios_addr):
    nonce = stamp("a2i")
    print(f"{now()} Android sends to iOS over {radio}, nonce {nonce}")
    state, out = ios_launch("--grit-transport", radio, "--grit-screen", "identity")
    if state != "ok":
        return result(False, f"iOS launch {state}: {out.strip()[-200:]}")
    time.sleep(8 if radio == "relay" else 15)
    android_start(f"--grit-transport {radio} --grit-screen identity --grit-proof-peer {ios_addr} --grit-proof-nonce {nonce}")
    line = android_panel(wait_s=90)
    seen = android_chat(ios_addr, nonce, radio)
    ok = result(line and line.startswith("PASS"), f"Android panel: {line}")
    print(f"      Android chat near the nonce: {seen}")
    return ok


def cmd_relay():
    ios_ready()
    android_addr, link = android_identity()
    remember(android=android_addr)
    print(f"{now()} Android: {link}")
    first = leg_ios_sends("relay", android_addr)
    ios_addr = addresses().get("ios")
    if not ios_addr:
        raise SystemExit("FAIL: no iOS address was read, so the second direction cannot run")
    second = leg_android_sends("relay", ios_addr)
    return first and second


def cmd_radio(radio):
    known = both_addresses()
    print(f"{now()} radio legs over {radio}: the relay is not dialed on either device")
    android_start(f"--grit-transport {radio} --grit-screen identity")
    tapped = android_allow_prompts(12)
    print(f"{now()} Android permission prompts answered: {tapped or 'none shown'}")
    time.sleep(6)
    first = leg_ios_sends(radio, known["android"])
    second = leg_android_sends(radio, known["ios"])
    return first and second


def cmd_channel():
    known = both_addresses()
    path = stamp("bara")
    print(f"{now()} channel {path}: Android hosts, iOS joins, with envelopes")
    android_start(f"--grit-transport relay --grit-screen identity --grit-channel-proof {path} --grit-channel-envelope")
    time.sleep(6)
    state, out = ios_launch("--grit-transport", "relay", "--grit-screen", "identity", "--grit-channel-join", f"{known['android']}/{path}", "--grit-channel-envelope")
    first = False
    if state != "ok":
        result(False, f"iOS launch {state}: {out.strip()[-200:]}")
    else:
        joined = ios_wait_trace("grit-channel-proof.json", lambda t: t.get("path") == path and t.get("side") == "join", wait_s=100)
        line = android_panel(wait_s=100)
        a = result(line and line.startswith("PASS"), f"Android (host) panel: {line}")
        b = result(joined and joined.get("ok"), f"iOS (join) trace: {show_trace(joined, CHANNEL_KEYS) if joined else None}")
        first = a and b
    path = stamp("bari")
    print(f"{now()} channel {path}: iOS hosts, Android joins, with envelopes")
    state, out = ios_launch("--grit-transport", "relay", "--grit-screen", "identity", "--grit-channel-proof", path, "--grit-channel-envelope")
    if state != "ok":
        return result(False, f"iOS launch {state}: {out.strip()[-200:]}")
    time.sleep(6)
    android_start(f"--grit-transport relay --grit-screen identity --grit-channel-join {known['ios']}/{path} --grit-channel-envelope")
    hosted = ios_wait_trace("grit-channel-proof.json", lambda t: t.get("path") == path and t.get("side") == "host", wait_s=110)
    line = android_panel(wait_s=30)
    a = result(hosted and hosted.get("ok"), f"iOS (host) trace: {show_trace(hosted, CHANNEL_KEYS) if hosted else None}")
    b = result(line and line.startswith("PASS"), f"Android (join) panel: {line}")
    return first and a and b


def cmd_behind(seconds):
    """Row A8: the iOS app is behind Settings when the Android phone's app starts and sends."""
    known = both_addresses()
    nonce = stamp("bgp")
    state, out = ios_launch("--grit-transport", "ble", "--grit-screen", "identity")
    if state != "ok":
        return result(False, f"iOS launch {state}: {out.strip()[-200:]}")
    print(f"{now()} iOS app started on Bluetooth only")
    time.sleep(12)
    rc, out = devicectl("process", "launch", "--device", DEVICE, "com.apple.Preferences")
    if rc != 0:
        return result(False, f"Settings did not come to the front: {out.strip()[-200:]}")
    print(f"{now()} Settings is in front; the app stays behind it for {seconds:.0f} s (pid {ios_pid()})")
    waited = time.time()
    while time.time() - waited < seconds:
        time.sleep(min(30, seconds - (time.time() - waited)))
        if not ios_pid():
            return result(False, "the iOS app is no longer running")
    android_start(f"--grit-transport ble --grit-screen identity --grit-proof-peer {known['ios']} --grit-proof-nonce {nonce}")
    print(f"{now()} Android started, sends {nonce} over Bluetooth")
    line = android_panel(wait_s=100)
    return result(line and line.startswith("PASS"), f"Android panel with the iOS app behind Settings for {seconds:.0f} s: {line}")


def cmd_closed(seconds):
    """The Android phone sends through the relay while the iOS app is closed; it opens afterwards."""
    known = both_addresses()
    android_stop()
    left = ios_close()
    print(f"{now()} Android app stopped, iOS app terminated; iOS pid now: {left or 'none'}")
    if left:
        raise SystemExit("FAIL: the iOS app is running, so this is not a message to a closed app")
    nonce = stamp("a2c")
    started = time.time()
    android_start(f"--grit-transport relay --grit-screen identity --grit-proof-peer {known['ios']} --grit-proof-nonce {nonce}")
    print(f"{now()} Android sends to the closed iOS app, nonce {nonce}")
    time.sleep(seconds)
    print(f"{now()} after {seconds:.0f} s: iOS pid {ios_pid() or 'none'}; Android panel so far: {android_panel(wait_s=1)}")
    state, out = ios_launch("--grit-transport", "relay", "--grit-screen", "identity")
    print(f"{now()} iOS app opened: {state}")
    line = android_panel(wait_s=75)
    print(f"{now()} Android panel after {round(time.time() - started)} s: {line}")
    print(f"      Android chat near the nonce: {android_chat(known['ios'], nonce, wait_s=30)}")
    return result(line and line.startswith("PASS"), f"a message to the closed iOS app, sender told: {bool(line and line.startswith('PASS'))}")


# ---------------------------------------------------------------- legs with the command line node

def cmd_node_android():
    log_path = os.path.join(OUT, "node-listen.log")
    listener, node_addr = node_listen(log_path)
    try:
        nonce = stamp("a2n")
        print(f"{now()} Android sends to the node, nonce {nonce}")
        android_start(f"--grit-transport relay --grit-screen identity --grit-proof-peer {node_addr} --grit-proof-nonce {nonce}")
        line = android_panel(wait_s=60)
        inbox = node_lines(log_path, re.escape(nonce))
        first = result(line and line.startswith("PASS") and inbox, f"Android panel: {line}")
        print(f"      node: {inbox}")
        print(f"      Android chat near the nonce: {android_chat(node_addr, nonce)}")
    finally:
        listener.terminate()
        listener.wait(timeout=10)
    android_addr, link = android_identity()
    remember(android=android_addr)
    nonce = stamp("n2a")
    print(f"{now()} the node sends to Android, nonce {nonce} ({link})")
    rc, out = sh([NODE, "send", RELAY, android_addr, nonce], timeout=90)
    sender = re.search(r"send address (" + BASE58 + "{40,50})", out)
    seen = android_chat(sender.group(1), nonce) if sender else None
    second = result(rc == 0 and seen, f"node: {[l for l in out.splitlines() if l.startswith(('PASS', 'FAIL'))]} exit {rc}")
    print(f"      Android chat near the nonce: {seen}")
    return first and second


def cmd_node_ios():
    log_path = os.path.join(OUT, "node-listen-ios.log")
    listener, node_addr = node_listen(log_path)
    try:
        nonce = stamp("i2n")
        print(f"{now()} iOS sends to the node, nonce {nonce}")
        state, out = ios_launch("--grit-transport", "relay", "--grit-screen", "identity", "--grit-proof-peer", node_addr, "--grit-proof-nonce", nonce)
        if state != "ok":
            raise SystemExit(f"FAIL: iOS launch {state}")
        trace = ios_wait_trace("grit-proof.json", lambda t: t.get("nonce") == nonce, wait_s=90)
        if trace:
            remember(ios=trace.get("selfAddress"))
        first = result(trace and trace.get("ok"), f"iOS trace {show_trace(trace, PROOF_KEYS + ('statusHistory',)) if trace else None}")
        print(f"      node: {node_lines(log_path, re.escape(nonce))}")
    finally:
        listener.terminate()
        listener.wait(timeout=10)
    ios_addr = addresses().get("ios")
    if not ios_addr:
        raise SystemExit("FAIL: no iOS address known")
    state, out = ios_launch("--grit-transport", "relay", "--grit-screen", "identity")
    if state != "ok":
        raise SystemExit(f"FAIL: iOS launch {state}")
    time.sleep(8)
    nonce = stamp("n2i")
    print(f"{now()} the node sends to iOS, nonce {nonce}")
    rc, out = sh([NODE, "send", RELAY, ios_addr, nonce], timeout=120)
    second = result(rc == 0, f"node exit {rc}: {[short(l) for l in out.splitlines() if l.strip()][-4:]}")
    return first and second


def cmd_node_channel():
    android_start("--grit-transport relay --grit-screen identity")
    time.sleep(6)
    android_addr, link = android_identity()
    remember(android=android_addr)
    path = stamp("bar")
    print(f"{now()} Android hosts channel {path}; the node joins and replies ({link})")
    android_start(f"--grit-transport relay --grit-screen identity --grit-channel-proof {path}")
    time.sleep(6)
    log_path = os.path.join(OUT, "node-channel-peer.log")
    log = open(log_path, "w")
    # channel-peer keeps running until it is stopped, so it runs beside the phone's proof.
    peer = subprocess.Popen([NODE, "channel-peer", RELAY, android_addr, path, f"reply-{path}"], stdout=log, stderr=subprocess.STDOUT)
    try:
        line = android_panel(wait_s=120)
    finally:
        time.sleep(2)
        peer.terminate()
        peer.wait(timeout=10)
    ok = result(line and line.startswith("PASS"), f"Android (host) panel: {line}")
    print(f"      node: {node_lines(log_path, 'HPSINBOX|reply|join|PASS|FAIL|error')[-6:]}")
    return ok


def cmd_node_closed(target, seconds):
    """A first message from a new node identity to an app that is closed; the app opens afterwards."""
    address = addresses().get(target)
    if not address:
        raise SystemExit(f"FAIL: no {target} address known: run the relay legs or a node leg first")
    if target == "ios" and SERIAL:
        android_stop()
    left = android_stop() if target == "android" else ios_close()
    print(f"{now()} {target} app closed; pid now: {left or 'none'}")
    if left:
        raise SystemExit(f"FAIL: the {target} app is still running")
    nonce = stamp("n2c")
    log_path = os.path.join(OUT, f"node-send-closed-{target}.log")
    log = open(log_path, "w")
    started = time.time()
    print(f"{now()} the node (new identity) sends to the closed {target} app, nonce {nonce}")
    sender = subprocess.Popen([NODE, "send", RELAY, address, nonce], stdout=log, stderr=subprocess.STDOUT)
    time.sleep(seconds)
    still = (adb("shell", "pidof", BUNDLE)[1].strip() if target == "android" else ios_pid())
    print(f"{now()} after {seconds:.0f} s: {target} pid {still or 'none'}; node so far: {node_lines(log_path)[-2:]}")
    seen = True
    if still:
        sender.terminate()
        raise SystemExit(f"FAIL: the {target} app was running while it should have been closed")
    if target == "android":
        found = re.search(r"send address (" + BASE58 + "{40,50})", open(log_path).read())
        if not found:
            sender.terminate()
            raise SystemExit("FAIL: the node printed no address")
        seen = android_chat(found.group(1), nonce, wait_s=90)
        print(f"{now()} Android app opened on the chat with the sender; near the nonce: {seen}")
    else:
        state, out = ios_launch("--grit-transport", "relay", "--grit-screen", "identity")
        print(f"{now()} iOS app opened: {state}")
    try:
        rc = sender.wait(timeout=240)
    except subprocess.TimeoutExpired:
        sender.terminate()
        rc = "still running after 240 s, stopped"
    lines = node_lines(log_path)
    print(f"{now()} node exit {rc} after {time.time() - started:.0f} s: {[l for l in lines if l.startswith(('PASS', 'FAIL'))] or lines[-3:]}")
    return result(rc == 0 and seen, f"a first message to the closed {target} app: arrived {bool(seen)}, sender told {rc == 0}")


def main():
    argv = sys.argv[1:]
    command = argv[0] if argv else ""
    arg = argv[1] if len(argv) > 1 else ""
    seconds = lambda default, at: float(argv[at]) if len(argv) > at else default  # noqa: E731
    if command in ("relay", "channel", "behind", "closed") or (command == "radio" and arg in ("ble", "lan")):
        need("GRIT_ANDROID_SERIAL", "GRIT_IOS_DEVICE")
    elif command in ("node", "node-closed") and arg in ("android", "ios"):
        need("GRIT_ANDROID_SERIAL" if arg == "android" else "GRIT_IOS_DEVICE")
    elif command == "node-channel":
        need("GRIT_ANDROID_SERIAL")
    else:
        raise SystemExit(__doc__)
    if command.startswith("node") and not os.path.exists(NODE):
        raise SystemExit(f"no command line node at {NODE}: run swift build -c release, or set GRIT_NODE")
    os.makedirs(OUT, exist_ok=True)
    if command == "relay":
        ok = cmd_relay()
    elif command == "radio":
        ok = cmd_radio(arg)
    elif command == "channel":
        ok = cmd_channel()
    elif command == "behind":
        ok = cmd_behind(seconds(30.0, 1))
    elif command == "closed":
        ok = cmd_closed(seconds(8.0, 1))
    elif command == "node":
        ok = cmd_node_android() if arg == "android" else cmd_node_ios()
    elif command == "node-channel":
        ok = cmd_node_channel()
    else:
        ok = cmd_node_closed(arg, seconds(8.0, 2))
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()

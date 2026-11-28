"""Pair this PC with PIP over Wi-Fi, without the USB cable (ADR-045).

PIP shows a 12-character code on its screen (Setup > Pair a PC; 60 bits). Over PIP's normal TCP port:

    PIP -> PC   AUTH_CHALLENGE  nonce_d0 (16) + MAC (6)              (every connection starts like this)
    PC  -> PIP  PAIR_REQUEST    pc_pub (32) + pc_nonce (16)          (X25519)
    PIP -> PC   PAIR_CHALLENGE  dev_pub (32) + dev_nonce (16) + HMAC(code_key, "PIP-PAIR-D" | t)
    PC  -> PIP  PAIR_CONFIRM    HMAC(code_key, "PIP-PAIR-P" | t)
    PIP -> PC   PAIR_RESULT     status (1) + AES-256-GCM(link token) under HMAC(ECDH, "PIP-PAIR-K" | t)

t = pc_pub | pc_nonce | dev_pub | dev_nonce | MAC. code_key = SHA-256("PIP-PAIR-C" | code). The token only travels
encrypted under the X25519 secret, so listening on the network gives nothing. Someone in the middle would need the
code: both tags bind the keys each side really saw, and 60 bits can't be guessed offline from a tag in useful time.
PIP accepts this only while its pairing screen is open, allows 3 wrong confirmations, then closes it."""
from __future__ import annotations

import hashlib
import hmac
import os
import re
import socket
import time
from dataclasses import dataclass

from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from ..protocol import FrameParser, FrameType, encode
from ..transport.wifi import PIP_TCP_PORT

ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no I/O/0/1: easy to read off PIP's screen
CODE_LEN = 12
STATUS = {0: "paired", 1: "PIP isn't showing a pairing code. On PIP: hold BOOT on the home screen, pick 'Pair a PC'.",
          2: "That code doesn't match the one on PIP's screen.", 3: "Too many wrong codes - start pairing on PIP again."}


class PairError(RuntimeError):
    pass


def normalize(code: str) -> str:
    c = re.sub(r"[^A-Za-z0-9]", "", code).upper()
    if len(c) != CODE_LEN or any(ch not in ALPHABET for ch in c):
        raise PairError(f"The code has {CODE_LEN} letters and digits, like ABCD-EFGH-JK23.")
    return c


def code_key(code: str) -> bytes:
    return hashlib.sha256(b"PIP-PAIR-C" + normalize(code).encode()).digest()


def tag(key: bytes, label: bytes, transcript: bytes) -> bytes:
    return hmac.new(key, label + transcript, hashlib.sha256).digest()


def session_key(shared: bytes, transcript: bytes) -> bytes:
    return tag(shared, b"PIP-PAIR-K", transcript)


@dataclass
class Paired:
    token: bytes
    mac: str


def _frames(sock: socket.socket, parser: FrameParser, want: set[int], timeout: float):  # type: ignore[no-untyped-def]
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        sock.settimeout(max(0.05, end - time.monotonic()))
        try:
            data = sock.recv(1024)
        except TimeoutError:
            break
        if not data:
            raise PairError("PIP closed the connection.")
        for f in parser.feed(data):
            if f.type in want:
                return f
    raise PairError("PIP didn't answer in time.")


def pair(host: str, code: str, port: int = PIP_TCP_PORT, timeout: float = 8.0) -> Paired:
    """Pair with the PIP at `host` (pip-xxxx.local or an IP). Returns the link token (store it in the keyring)."""
    ck = code_key(code)
    try:
        sock = socket.create_connection((host, port), timeout=timeout)
    except OSError as e:
        raise PairError(f"Couldn't reach PIP at {host}: {e.strerror or e}. Is it on the same Wi-Fi?") from e
    with sock:
        parser = FrameParser()
        hello = _frames(sock, parser, {FrameType.AUTH_CHALLENGE}, timeout)
        mac = hello.payload[16:22]
        priv = X25519PrivateKey.generate()
        pc_pub = priv.public_key().public_bytes_raw()
        pc_nonce = os.urandom(16)
        sock.sendall(encode(FrameType.PAIR_REQUEST, pc_pub + pc_nonce, 1, 0))
        f = _frames(sock, parser, {FrameType.PAIR_CHALLENGE, FrameType.PAIR_RESULT}, timeout)
        if f.type == FrameType.PAIR_RESULT:
            raise PairError(STATUS.get(f.payload[0] if f.payload else 1, "PIP refused to pair."))
        if len(f.payload) != 80:
            raise PairError("PIP sent a malformed pairing reply.")
        dev_pub, dev_nonce, dev_tag = f.payload[:32], f.payload[32:48], f.payload[48:80]
        t = pc_pub + pc_nonce + dev_pub + dev_nonce + mac
        if not hmac.compare_digest(dev_tag, tag(ck, b"PIP-PAIR-D", t)):
            raise PairError(STATUS[2])
        sock.sendall(encode(FrameType.PAIR_CONFIRM, tag(ck, b"PIP-PAIR-P", t), 2, 0))
        r = _frames(sock, parser, {FrameType.PAIR_RESULT}, timeout)
        if not r.payload or r.payload[0] != 0:
            raise PairError(STATUS.get(r.payload[0] if r.payload else 1, "PIP refused to pair."))
        if len(r.payload) != 1 + 12 + 32 + 16:
            raise PairError("PIP sent a malformed pairing result.")
        shared = priv.exchange(X25519PublicKey.from_public_bytes(dev_pub))
        try:
            token = AESGCM(session_key(shared, t)).decrypt(r.payload[1:13], r.payload[13:], t)
        except Exception as e:  # tampered on the way
            raise PairError("The pairing reply didn't check out - try again.") from e
        return Paired(token=token, mac=mac.hex(":"))

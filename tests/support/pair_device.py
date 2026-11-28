"""TEST DOUBLE ONLY: PIP's side of Wi-Fi pairing (ADR-045) in Python, over a real TCP socket, so the host's
device/pair.py is tested end to end. Mirrors firmware/main/net_link.c: AUTH_CHALLENGE on connect, pairing only
while `open`, 3 wrong confirmations close it."""
from __future__ import annotations

import os
import socket
import threading

from cryptography.hazmat.primitives.asymmetric.x25519 import (
    X25519PrivateKey,
    X25519PublicKey,
)
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from service.device.pair import code_key, session_key, tag
from service.protocol import FrameParser, FrameType, encode


class PairingPip:
    def __init__(self, code: str, token: bytes, open_: bool = True) -> None:
        self.code, self.token, self.open = code, token, open_
        self.mac = bytes.fromhex("a0b1c2d3e4f5")
        self.wrong = 0
        self.srv = socket.socket()
        self.srv.bind(("127.0.0.1", 0))
        self.srv.listen(2)
        self.port = self.srv.getsockname()[1]
        self.seen: list[int] = []
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self) -> None:
        while True:
            try:
                c, _ = self.srv.accept()
            except OSError:
                return
            with c:
                self._session(c)

    def _session(self, c: socket.socket) -> None:
        c.sendall(encode(FrameType.AUTH_CHALLENGE, os.urandom(16) + self.mac))
        parser = FrameParser()
        priv = X25519PrivateKey.generate()
        t = b""
        pc_pub = b""
        c.settimeout(5)
        while True:
            try:
                data = c.recv(1024)
            except OSError:
                return
            if not data:
                return
            for f in parser.feed(data):
                self.seen.append(f.type)
                if f.type == FrameType.PAIR_REQUEST and len(f.payload) == 48:
                    if not self.open:
                        c.sendall(encode(FrameType.PAIR_RESULT, b"\x01"))
                        return
                    pc_pub = f.payload[:32]
                    dev_pub = priv.public_key().public_bytes_raw()
                    dev_nonce = os.urandom(16)
                    t = f.payload + dev_pub + dev_nonce + self.mac
                    c.sendall(encode(FrameType.PAIR_CHALLENGE, dev_pub + dev_nonce + tag(code_key(self.code), b"PIP-PAIR-D", t)))
                elif f.type == FrameType.PAIR_CONFIRM and t:
                    if f.payload != tag(code_key(self.code), b"PIP-PAIR-P", t):
                        self.wrong += 1
                        if self.wrong >= 3:
                            self.open = False
                        c.sendall(encode(FrameType.PAIR_RESULT, b"\x03" if not self.open else b"\x02"))
                        return
                    shared = priv.exchange(X25519PublicKey.from_public_bytes(pc_pub))
                    iv = os.urandom(12)
                    c.sendall(encode(FrameType.PAIR_RESULT, b"\x00" + iv + AESGCM(session_key(shared, t)).encrypt(iv, self.token, t)))
                    self.open = False
                    return

    def close(self) -> None:
        self.srv.close()

"""Recordings streamed by a phone or a connected app over the `/ws/record` WebSocket (ADR-043, docs/API.md).

The app sends raw PCM16 (any rate, mono) or what its encoder makes (WebM/Opus from a browser's MediaRecorder,
Ogg, MP4/AAC from iOS); compressed audio is decoded in a thread by PyAV into the same 16 kHz mono the PIP board
sends, then goes through MeetingService like any recording. A dropped connection leaves the meeting open: the app
reconnects with `resume_meeting` and carries on (MeetingService closes a recording after 3 minutes without audio)."""
from __future__ import annotations

import logging
import queue
import threading
import time
from dataclasses import dataclass, field
from typing import Any

import numpy as np

log = logging.getLogger("pip.stream")
SR = 16000
STREAM_BASE = 2_000_000
FORMATS = {"pcm16": None, "webm": "webm", "ogg": "ogg", "mp4": "mp4", "aac": "aac", "wav": "wav"}


class _Pipe:
    """A blocking file for PyAV: read() waits for the next chunk; b"" after close()."""

    def __init__(self) -> None:
        self.q: queue.Queue[bytes] = queue.Queue()
        self.buf = b""
        self.closed = False

    def write(self, b: bytes) -> None:
        self.q.put(b)

    def close(self) -> None:
        self.q.put(b"")

    def read(self, n: int = -1) -> bytes:
        while not self.closed and (n < 0 or len(self.buf) < n):
            chunk = self.q.get()
            if not chunk:
                self.closed = True
                break
            self.buf += chunk
        if n < 0:
            out, self.buf = self.buf, b""
        else:
            out, self.buf = self.buf[:n], self.buf[n:]
        return out


class _Decoder:
    def __init__(self, fmt: str, sink: Any) -> None:
        self.fmt = fmt
        self.sink = sink
        self.pipe = _Pipe()
        self.error = ""
        self.thread = threading.Thread(target=self._run, name="pip-stream-decode", daemon=True)
        self.thread.start()

    def _run(self) -> None:
        import av

        try:
            with av.open(self.pipe, mode="r", format=self.fmt) as c:  # type: ignore[arg-type]
                stream = next(s for s in c.streams if s.type == "audio")
                rs = av.AudioResampler(format="s16", layout="mono", rate=SR)
                for frame in c.decode(stream):
                    for out in rs.resample(frame):
                        self.sink(bytes(out.planes[0])[: out.samples * 2])
                for out in rs.resample(None):
                    self.sink(bytes(out.planes[0])[: out.samples * 2])
        except Exception as e:
            self.error = str(e)[:200] or type(e).__name__
            log.warning("stream decode (%s) stopped: %s", self.fmt, self.error)

    def feed(self, b: bytes) -> None:
        self.pipe.write(b)

    def close(self) -> None:
        self.pipe.close()
        self.thread.join(timeout=10)


@dataclass
class Session:
    sid: int
    mid: str
    name: str
    fmt: str
    rate: int
    started: float = field(default_factory=time.monotonic)
    samples: int = 0
    paused: bool = False
    decoder: _Decoder | None = None
    connected: bool = True
    carry: bytes = b""  # an odd byte left over from the last PCM message


class StreamRecorder:
    def __init__(self, meetings: Any, notify: Any) -> None:
        self.meetings = meetings
        self.notify = notify
        self._lock = threading.Lock()
        self._sid = STREAM_BASE
        self.sessions: dict[int, Session] = {}

    def open(self, name: str, source: str, title: str = "", fmt: str = "pcm16", rate: int = SR) -> Session:
        if fmt not in FORMATS:
            raise ValueError(f"format must be one of {', '.join(FORMATS)}")
        if not 8000 <= rate <= 96000:
            raise ValueError("rate must be between 8000 and 96000")
        with self._lock:
            self._sid += 1
            sid = self._sid
        mid = self.meetings.start(sid, source=source, title=title)
        sess = Session(sid, mid, name, fmt, rate)
        if FORMATS[fmt]:
            sess.decoder = _Decoder(str(FORMATS[fmt]), lambda pcm, s=sess: self._write(s, pcm))
        self.sessions[sid] = sess
        log.info("meeting %s streamed by %s (%s)", mid, name, fmt)
        self.notify("recording_updated", {"stream": self.status(sess)})
        return sess

    def resume(self, mid: str) -> Session | None:
        """Carry on a meeting whose connection dropped (only while it is still recording)."""
        for s in self.sessions.values():
            if s.mid == mid and self.meetings.owns(s.sid):
                s.connected = True
                return s
        return None

    def data(self, sess: Session, b: bytes) -> None:
        if sess.paused or not b:
            return
        if sess.decoder is not None:
            sess.decoder.feed(b)
            return
        b = sess.carry + b
        sess.carry, b = (b[-1:], b[:-1]) if len(b) % 2 else (b"", b)
        if sess.rate != SR:
            x = np.frombuffer(b, dtype="<i2").astype(np.float32)
            n = int(round(len(x) * SR / sess.rate))
            x = np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x) if len(x) > 1 else x
            b = np.clip(x, -32768, 32767).astype("<i2").tobytes()
        self._write(sess, b)

    def _write(self, sess: Session, pcm: bytes) -> None:
        if sess.paused:
            return
        self.meetings.data(sess.sid, pcm)
        sess.samples += len(pcm) // 2

    def pause(self, sess: Session, paused: bool) -> None:
        sess.paused = paused
        self.notify("recording_updated", {"stream": self.status(sess)})

    def stop(self, sess: Session) -> str | None:
        if sess.decoder is not None:
            sess.decoder.close()
        self.sessions.pop(sess.sid, None)
        mid = self.meetings.end(sess.sid)
        self.notify("recording_updated", {"stream": {**self.status(sess), "active": False}})
        return mid

    def disconnected(self, sess: Session) -> None:
        sess.connected = False
        self.notify("recording_updated", {"stream": self.status(sess)})

    def status(self, sess: Session) -> dict[str, Any]:
        return {"active": True, "meeting_id": sess.mid, "name": sess.name, "seconds": round(sess.samples / SR, 1),
                "paused": sess.paused, "connected": sess.connected,
                "error": sess.decoder.error if sess.decoder else ""}

    def all(self) -> list[dict[str, Any]]:
        for sid in [s for s in self.sessions if not self.meetings.owns(s)]:  # closed by the silence timeout
            sess = self.sessions.pop(sid)
            if sess.decoder is not None:
                sess.decoder.close()
        return [self.status(s) for s in self.sessions.values()]

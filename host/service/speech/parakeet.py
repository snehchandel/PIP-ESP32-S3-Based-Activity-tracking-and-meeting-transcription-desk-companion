"""NVIDIA Parakeet-TDT-0.6B v3 for meeting transcripts (ADR-039/040): onnxruntime, GPU first, no torch.

Picked over Whisper large-v3-turbo and Qwen3-ASR-1.7B on far-field meeting audio (AMI single distant mic, ADR-038):
34.8 % WER vs 46.3 % (Whisper) and 37.2 % (Qwen3). The full-precision model is used - the int8 one is faster
(23x vs 15x real time on the CPU) but gave back most of the gain (39.5 %).

* Model files (2.5 GB, CC-BY-4.0) come from the ONNX export istupakov/parakeet-tdt-0.6b-v3-onnx at a pinned revision,
  each checked against its pinned size + SHA-256, into <data>/models/parakeet-tdt-0.6b-v3. A copy already in the
  Hugging Face cache is used instead of downloading it again.
* onnx-asr (MIT, numpy only) runs the encoder + TDT decoder and NeMo's mel front-end, on the NVIDIA GPU through
  onnxruntime-gpu's CUDA provider when the CUDA 12 DLLs load (149x real time on an RTX 3070 vs 15x on the CPU),
  else on the CPU; a GPU failure mid-meeting reloads the model on the CPU and carries on.
* The user's vocabulary steers recognition by phrase boosting (speech/boost.py).
* Long recordings are cut by the Silero VAD faster-whisper ships, at a lower threshold than its default so soft,
  distant speech is kept; speech pieces less than 2 s apart are joined into chunks of up to 20 s (pause included)
  and every chunk gets 0.25 s of audio either side. Parakeet needs that context: on a real far-field meeting the
  old 0.5-s-pause pieces (~3 s each) lost 15-30 % of the words and garbled many more. Every chunk is transcribed
  with token times and split into sentences, so a line roughly follows a turn - what the speaker detection and
  the transcript view expect (same (start, end, text) lines as Whisper).
* Same interface as speech.stt.SpeechToText for the meeting worker (transcribe_segments / unload / status /
  vocabulary). If the model cannot be fetched or loaded, the meeting is transcribed with Whisper instead.
"""
from __future__ import annotations

import gc
import hashlib
import logging
import re
import shutil
import threading
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx

from ..webclient import download_client
from . import boost

log = logging.getLogger("pip.parakeet")

NAME = "parakeet-tdt-0.6b-v3"
REPO = "istupakov/parakeet-tdt-0.6b-v3-onnx"
REVISION = "8f23f0c03c8761650bdb5b40aaf3e40d2c15f1ce"
SR = 16000
VAD_THRESHOLD = 0.35     # Silero's default 0.5 drops soft, distant speech
MAX_SPAN_S = 30.0        # the VAD cuts a speech piece at this length
JOIN_GAP_S = 2.0         # speech pieces closer than this are transcribed together...
MAX_CHUNK_S = 20.0       # ...up to this length (more context, still lines that follow turns)
PAD_S = 0.25             # audio added either side of a chunk (a word starting right at the edge)
PAUSE_S = 0.9            # a new line also starts where the next token begins this long after the last (a turn)
MIN_SENTENCE_S = 1.5     # a sentence shorter than this stays with the next one (voiceprints need some audio)
BATCH = 4                # VAD chunks per encoder run


@dataclass(frozen=True)
class ModelFile:
    name: str
    size: int
    sha256: str


FILES = (
    ModelFile("config.json", 97, "666903c76b9798caf2c210afd4f6cd60b08a8dbf9800ec8d7a3bc0d2148ac466"),
    ModelFile("vocab.txt", 93_939, "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d"),
    ModelFile("decoder_joint-model.onnx", 72_520_893,
              "e978ddf6688527182c10fde2eb4b83068421648985ef23f7a86be732be8706c1"),
    ModelFile("encoder-model.onnx", 41_770_866, "98a74b21b4cc0017c1e7030319a4a96f4a9506e50f0708f3a516d02a77c96bb1"),
    ModelFile("encoder-model.onnx.data", 2_435_420_160,
              "9a22d372c51455c34f13405da2520baefb7125bd16981397561423ed32d24f36"),
)
TOTAL_BYTES = sum(f.size for f in FILES)
# A fine-tuned Parakeet exported to ONNX the same way (pip_parakeet_dir) needs at least these files
CUSTOM_FILES = ("config.json", "vocab.txt", "encoder-model.onnx", "decoder_joint-model.onnx")
_SPACE = re.compile(r"\A\s|\s\B|(\s)\b")  # onnx-asr's token joining (vocab pieces carry their leading space)


def join_tokens(tokens: list[str]) -> str:
    return _SPACE.sub(lambda m: " " if m.group(1) else "", "".join(tokens)).strip()


def split_sentences(tokens: list[str], stamps: list[float], start_s: float, end_s: float) -> list[tuple[float, float, str]]:
    """Token pieces with start times (seconds into a chunk starting at start_s) -> sentence lines in meeting time.
    A line ends at a sentence end (once it is MIN_SENTENCE_S long) or at a pause of PAUSE_S between tokens, where
    speakers usually take turns - a chunk can hold several turns."""
    out: list[tuple[float, float, str]] = []
    cur: list[str] = []
    first = 0.0
    for i, (tok, t) in enumerate(zip(tokens, stamps, strict=True)):
        if not cur:
            first = t
        cur.append(tok)
        nxt = stamps[i + 1] if i + 1 < len(stamps) else None
        sentence = tok.rstrip().endswith((".", "?", "!")) and nxt is not None and nxt - first >= MIN_SENTENCE_S
        if nxt is not None and (sentence or nxt - t >= PAUSE_S):
            text = join_tokens(cur)
            if text:
                out.append((round(start_s + first, 2), round(start_s + min(nxt, t + 0.6), 2), text))
            cur = []
    if cur and (text := join_tokens(cur)):
        out.append((round(start_s + first, 2), round(end_s, 2), text))
    return out


def join_spans(spans: list[tuple[int, int]], total: int) -> list[tuple[int, int]]:
    """VAD speech pieces (sample ranges) -> the chunks Parakeet hears: pieces less than JOIN_GAP_S apart joined (the
    pause in between included) up to MAX_CHUNK_S, then PAD_S added either side, never past the audio or into the
    next chunk. A piece longer than MAX_CHUNK_S stays one chunk."""
    gap, most, pad = int(JOIN_GAP_S * SR), int(MAX_CHUNK_S * SR), int(PAD_S * SR)
    joined: list[list[int]] = []
    for a, b in spans:
        if joined and a - joined[-1][1] <= gap and b - joined[-1][0] <= most:
            joined[-1][1] = b
        else:
            joined.append([a, b])
    out: list[tuple[int, int]] = []
    for i, (a, b) in enumerate(joined):
        lo = max(0, a - pad, out[-1][1] if out else 0)
        hi = min(total, b + pad, joined[i + 1][0] if i + 1 < len(joined) else total)
        out.append((lo, hi))
    return out


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1 << 22), b""):
            h.update(block)
    return h.hexdigest()


def _hf_cache_copy(f: ModelFile) -> Path | None:
    """The file from a Hugging Face cache snapshot of the pinned revision, if this PC has one."""
    try:
        from huggingface_hub import constants
        p = Path(constants.HF_HUB_CACHE) / ("models--" + REPO.replace("/", "--")) / "snapshots" / REVISION / f.name
        return p if p.is_file() and p.stat().st_size == f.size else None
    except Exception:
        return None


class ParakeetSTT:
    """Meeting speech-to-text with Parakeet; `fallback()` gives the Whisper engine used when Parakeet can't run."""

    model_name = NAME

    def __init__(self, folder: Path, fallback: Callable[[], Any],
                 client: Callable[[], httpx.Client] | None = None, custom: bool = False) -> None:
        self.folder = folder
        self.custom = custom  # a fine-tuned export the user put there: used as it is, never downloaded or checked
        self.fallback = fallback
        self._client = client or download_client
        self._model: Any = None
        self._lock = threading.Lock()
        self.vocabulary: list[str] = []  # boosted while decoding (speech/boost.py); also re-cases names afterwards
        self._boost_key: tuple[str, ...] | None = None
        self.on_gpu = False
        self.allow_gpu = True
        self.cleanup = True
        self.error = ""
        self.loading = False
        self.done_bytes = 0
        self.downloading = False
        self.using_fallback = False

    # ---- files ----------------------------------------------------------------------------------------------
    def installed(self) -> bool:
        if self.custom:
            return all((self.folder / n).is_file() for n in CUSTOM_FILES)
        return all((self.folder / f.name).is_file() and (self.folder / f.name).stat().st_size == f.size for f in FILES)

    @property
    def label(self) -> str:
        """What made a transcript (stored with the meeting): the stock model, or the fine-tuned folder's name."""
        return f"{NAME}@{self.folder.name}" if self.custom else NAME

    def fetch(self) -> None:
        """Every model file in place and checked: copied from the Hugging Face cache or downloaded. Raises on a
        failed download or a checksum mismatch (the bad file is removed)."""
        self.folder.mkdir(parents=True, exist_ok=True)
        self.done_bytes = 0
        for f in FILES:
            dest = self.folder / f.name
            if dest.is_file() and dest.stat().st_size == f.size:
                self.done_bytes += f.size
                continue
            tmp = dest.with_name(dest.name + ".part")
            before = self.done_bytes
            cached = _hf_cache_copy(f)
            if cached is not None:
                shutil.copyfile(cached, tmp)
            else:
                self.downloading = True
                url = f"https://huggingface.co/{REPO}/resolve/{REVISION}/{f.name}"
                with self._client() as c, c.stream("GET", url) as r, tmp.open("wb") as out:
                    r.raise_for_status()
                    for chunk in r.iter_bytes(1 << 20):
                        out.write(chunk)
                        self.done_bytes += len(chunk)
            if tmp.stat().st_size != f.size or _sha256(tmp) != f.sha256:
                tmp.unlink(missing_ok=True)
                raise RuntimeError(f"{f.name} does not match its checksum")
            tmp.replace(dest)
            self.done_bytes = before + f.size
        self.downloading = False
        log.info("Parakeet model ready in %s", self.folder)

    # ---- engine ---------------------------------------------------------------------------------------------
    @property
    def device(self) -> str:
        """Where speech runs ("cpu"; the Whisper fallback's device while it stands in), like SpeechToText.device."""
        if self.using_fallback:
            return str(getattr(self.fallback(), "device", "") or "")
        if self._model is None:
            return ""
        return "cuda" if self.on_gpu else "cpu"

    @property
    def status(self) -> str:
        if self._model is not None:
            return f"READY ({NAME} on {self.device})"
        if self.using_fallback:
            return f"FALLBACK (Whisper; Parakeet: {self.error})"
        if self.downloading:
            return f"DOWNLOADING ({NAME}, {self.done_bytes // 1_000_000} of {TOTAL_BYTES // 1_000_000} MB)"
        if self.loading:
            return f"LOADING ({NAME})"
        if self.error:
            return f"ERROR ({self.error})"
        return f"NOT_LOADED ({NAME})"

    def _load(self) -> Any:
        import onnx_asr
        import onnxruntime as ort

        if not self.installed():
            if self.custom:
                raise RuntimeError(f"fine-tuned model incomplete in {self.folder} (needs {', '.join(CUSTOM_FILES)})")
            self.fetch()
        from .stt import cuda_usable  # also puts the CUDA DLL folders (pip wheels / GPU pack) on the search path

        opts = ort.SessionOptions()
        opts.log_severity_level = 3
        gpu = self.allow_gpu and "CUDAExecutionProvider" in ort.get_available_providers() and cuda_usable()
        providers = ["CUDAExecutionProvider", "CPUExecutionProvider"] if gpu else ["CPUExecutionProvider"]
        model = onnx_asr.load_model("nemo-parakeet-tdt-0.6b-v3", self.folder, sess_options=opts,
                                    providers=providers).with_timestamps()
        # onnxruntime quietly uses the CPU when the CUDA provider can't start (DLLs missing): ask where it runs
        self.on_gpu = model.asr._encoder.get_providers()[0] == "CUDAExecutionProvider"
        boost.install(model.asr)
        self._boost_key = None
        log.info("Parakeet loaded on %s", "the GPU" if self.on_gpu else "the CPU")
        return model

    def _ready(self) -> bool:
        if self._model is not None:
            return True
        self.loading = True
        try:
            self._model = self._load()
            self.error, self.using_fallback = "", False
            return True
        except Exception as e:
            self.error = str(e)[:160]
            self.downloading = False
            log.warning("Parakeet unavailable (%s) - transcribing with Whisper", e)
            return False
        finally:
            self.loading = False

    def transcribe_segments(self, audio: Any, on_segment: Any = None,
                            beam_size: int | None = None) -> list[tuple[float, float, str]]:
        """Timed lines of a long recording (float32 mono 16 kHz)."""
        with self._lock:
            if not self._ready():
                self.using_fallback = True
                return self.fallback().transcribe_segments(audio, on_segment, beam_size)
            if audio.size < 1600:
                return []
            from faster_whisper.vad import VadOptions, get_speech_timestamps

            self._set_boost()
            spans = get_speech_timestamps(audio, VadOptions(threshold=VAD_THRESHOLD, min_silence_duration_ms=500,
                                                            max_speech_duration_s=MAX_SPAN_S, speech_pad_ms=200))
            chunks = join_spans([(s["start"], s["end"]) for s in spans], len(audio))
            out: list[tuple[float, float, str]] = []
            for i in range(0, len(chunks), BATCH):
                part = chunks[i:i + BATCH]
                results = self._recognize([audio[a:b] for a, b in part])
                for (a, b), r in zip(part, results, strict=True):
                    t0, t1 = a / SR, b / SR
                    if r.tokens and r.timestamps:
                        out += split_sentences(list(r.tokens), list(r.timestamps), t0, t1)
                    if on_segment:
                        on_segment(t1)
            return out

    def _set_boost(self) -> None:
        key = tuple(self.vocabulary)
        if key != self._boost_key:
            asr = self._model.asr
            asr.pip_boost = boost.BoostTree(key, asr._vocab) if key else None
            self._boost_key = key

    def _recognize(self, chunks: list[Any]) -> list[Any]:
        try:
            return list(self._model.recognize(chunks, sample_rate=SR))
        except Exception as e:
            if not self.on_gpu:
                raise
            log.warning("Parakeet failed on the GPU (%s) - reloading it on the CPU", e)
            self._model, self.allow_gpu = None, False  # e.g. out of GPU memory: the CPU for the rest of this run
            self._model = self._load()
            self._boost_key = None  # the new model has no tree yet
            self._set_boost()
            return list(self._model.recognize(chunks, sample_rate=SR))

    def unload(self) -> None:
        """Free the ~3 GB the model holds in (GPU) memory: the meeting worker does this when it goes idle and before a
        summary, so the local AI and Parakeet never share the GPU."""
        with self._lock:
            self._model = None
            self.allow_gpu = True
            gc.collect()  # onnxruntime returns the GPU memory only when the sessions are really gone
        fb = self.fallback() if self.using_fallback else None
        if fb is not None:
            fb.unload()


def default_folder(data_dir: Path) -> Path:
    return data_dir / "models" / NAME


def is_parakeet(name: str) -> bool:
    return name == NAME

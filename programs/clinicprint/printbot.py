#!/usr/bin/env python3
"""
ClinicPrint - print files that arrive by email, then email back a confirmation.

Runs on the always-on clinic PC (Windows 10/11). How it works:
  1. Checks a mailbox (IMAP, e.g. a dedicated Gmail) every N seconds for unread mail.
  2. Accepts mail only from allowed senders (and, by default, only if the sender
     passed Gmail's SPF/DKIM/DMARC checks, so the From address can't be faked).
  3. Converts each attachment to PDF (photos, Word, Excel) and prints it silently
     with SumatraPDF.
  4. Watches the Windows print queue and the printer's own page counter (SNMP)
     until the pages have physically come out.
  5. Replies to the sender: printed / problem (out of paper, jam, ...).

Usage:
  pythonw printbot.py                 run the service (what the scheduled task does)
  python  printbot.py --check         test config, printer, page counter, mailbox
  python  printbot.py --list-printers show Windows printer names
  python  printbot.py --test-print FILE [--options "x2 duplex"]
"""
from __future__ import annotations

import argparse
import email
import email.policy
import imaplib
import json
import logging
import logging.handlers
import math
import os
import queue
import re
import shutil
import smtplib
import socket
import subprocess
import sys
import threading
import time
import uuid
from dataclasses import dataclass, field
from email.message import EmailMessage
from email.utils import make_msgid, parseaddr
from pathlib import Path
from typing import Callable, Optional

IS_WIN = sys.platform == "win32"
APP_DIR = Path(__file__).resolve().parent
JOBS_DIR = APP_DIR / "jobs"
LOG_DIR = APP_DIR / "logs"
log = logging.getLogger("printbot")

PDF_EXT = {".pdf"}
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".bmp", ".gif", ".tif", ".tiff", ".webp", ".heic", ".heif"}
WORD_EXT = {".doc", ".docx", ".rtf", ".odt", ".txt"}
EXCEL_EXT = {".xls", ".xlsx", ".csv", ".ods"}
SUPPORTED_EXT = PDF_EXT | IMAGE_EXT | WORD_EXT | EXCEL_EXT

# --------------------------------------------------------------------------- config

DEFAULT_CONFIG = {
    "printer": {
        "name": "",                 # exact Windows printer name (see --list-printers)
        "ip": "",                   # printer IP, for the SNMP page counter ("" = off)
        "snmp_community": "public",
        "base_settings": "fit",     # SumatraPDF -print-settings base
        "max_pages_per_file": 60,
        "max_copies": 10,
        "confirm_timeout_sec": 180,  # normal wait for paper to come out (+5 s/page)
        "max_wait_minutes": 240,    # wait this long if printer reports a problem
    },
    "email": {
        "imap_host": "imap.gmail.com",
        "imap_port": 993,
        "smtp_host": "smtp.gmail.com",
        "smtp_port": 587,
        "user": "",
        "password": "",             # Gmail: an App Password, not the normal password
        "folder": "INBOX",          # or a Gmail label, e.g. "PrintJobs"
        "poll_seconds": 30,
        "require_sender_auth": True,
        "trusted_authserv_id": "mx.google.com",
        "max_attachment_mb": 25,
        "purge_after_days": 30,     # move handled print emails to Trash after N days (0 = never)
    },
    "allowed_senders": [],          # addresses allowed to print
    "admin_email": "",              # gets a note about ignored / failed emails
    "keep_files": False,            # keep job files after printing (patient data!)
    "sumatra_path": "",
}


def deep_merge(base: dict, override: dict) -> dict:
    out = dict(base)
    for k, v in override.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def load_config(path: Path) -> dict:
    if not path.exists():
        raise SystemExit(f"Config file not found: {path}\nCopy config.example.json to config.json and edit it.")
    with open(path, encoding="utf-8") as f:
        user = json.load(f)
    cfg = deep_merge(DEFAULT_CONFIG, user)
    cfg["allowed_senders"] = [a.strip().lower() for a in cfg["allowed_senders"] if a.strip()]
    cfg["admin_email"] = (cfg.get("admin_email") or "").strip().lower()
    return cfg


# --------------------------------------------------------------------------- state

class State:
    """Small JSON file remembering which emails were already handled."""

    def __init__(self, path: Path):
        self.path = path
        self.lock = threading.Lock()
        self.data = {"seen_email_ids": []}
        if path.exists():
            try:
                self.data.update(json.loads(path.read_text(encoding="utf-8")))
            except Exception:
                log.warning("state.json unreadable, starting fresh")

    def _save(self):
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data), encoding="utf-8")
        os.replace(tmp, self.path)

    def seen(self, key: str) -> bool:
        with self.lock:
            return key in self.data["seen_email_ids"]

    def mark_seen(self, key: str):
        with self.lock:
            ids = self.data["seen_email_ids"]
            if key not in ids:
                ids.append(key)
                del ids[:-2000]
                self._save()


# --------------------------------------------------------------------------- SNMP
# Minimal SNMP v1 GET (no external library) - enough to read the page counter
# and error flags that every network printer publishes (RFC 3805 / RFC 2790).

OID_PAGE_COUNTER = "1.3.6.1.2.1.43.10.2.1.4.1.1"   # prtMarkerLifeCount
OID_ERROR_STATE = "1.3.6.1.2.1.25.3.5.1.2.1"       # hrPrinterDetectedErrorState

# (byte, bit, text, blocks printing?)
ERROR_BITS = [
    (0, 7, "low paper", False), (0, 6, "out of paper", True),
    (0, 5, "low toner", False), (0, 4, "out of toner", True),
    (0, 3, "door open", True), (0, 2, "paper jam", True),
    (0, 1, "offline", True), (0, 0, "service requested", False),
    (1, 7, "paper tray missing", True), (1, 6, "output tray missing", True),
    (1, 5, "toner cartridge missing", True), (1, 4, "output tray almost full", False),
    (1, 3, "output tray full", True), (1, 2, "paper tray empty", True),
    (1, 1, "maintenance overdue", False),
]


class SnmpError(Exception):
    pass


def _enc_len(n: int) -> bytes:
    if n < 0x80:
        return bytes([n])
    b = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return bytes([0x80 | len(b)]) + b


def _tlv(tag: int, val: bytes) -> bytes:
    return bytes([tag]) + _enc_len(len(val)) + val


def _enc_int(i: int) -> bytes:
    return _tlv(0x02, i.to_bytes(max(1, (i.bit_length() + 8) // 8), "big", signed=True))


def _enc_oid(oid: str) -> bytes:
    p = [int(x) for x in oid.strip(".").split(".")]
    out = bytearray([40 * p[0] + p[1]])
    for n in p[2:]:
        chunk = [n & 0x7F]
        n >>= 7
        while n:
            chunk.append(0x80 | (n & 0x7F))
            n >>= 7
        out += bytes(reversed(chunk))
    return _tlv(0x06, bytes(out))


def _dec_tlv(buf: bytes, pos: int):
    tag = buf[pos]
    pos += 1
    ln = buf[pos]
    pos += 1
    if ln & 0x80:
        n = ln & 0x7F
        ln = int.from_bytes(buf[pos:pos + n], "big")
        pos += n
    if pos + ln > len(buf):
        raise SnmpError("truncated packet")
    return tag, buf[pos:pos + ln], pos + ln


def _dec_value(tag: int, val: bytes):
    if tag == 0x02:
        return int.from_bytes(val, "big", signed=True)
    if tag in (0x41, 0x42, 0x43, 0x46):   # Counter32, Gauge32, TimeTicks, Counter64
        return int.from_bytes(val, "big", signed=False)
    if tag == 0x04:
        return bytes(val)
    return None                            # NULL / noSuchObject / endOfMibView


def snmp_get(host: str, community: str, oid: str, timeout: float = 2.0, retries: int = 1):
    reqid = int.from_bytes(os.urandom(3), "big")
    varbinds = _tlv(0x30, _tlv(0x30, _enc_oid(oid) + b"\x05\x00"))
    pdu = _tlv(0xA0, _enc_int(reqid) + _enc_int(0) + _enc_int(0) + varbinds)
    msg = _tlv(0x30, _enc_int(0) + _tlv(0x04, community.encode()) + pdu)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(timeout)
        for _ in range(retries + 1):
            s.sendto(msg, (host, 161))
            try:
                data, _addr = s.recvfrom(65535)
            except socket.timeout:
                continue
            _, top, _ = _dec_tlv(data, 0)
            _, _, p = _dec_tlv(top, 0)            # version
            _, _, p = _dec_tlv(top, p)            # community
            tag, pdu_b, _ = _dec_tlv(top, p)
            if tag != 0xA2:
                continue
            _, rid, q = _dec_tlv(pdu_b, 0)
            if int.from_bytes(rid, "big", signed=True) != reqid:
                continue
            _, err, q = _dec_tlv(pdu_b, q)
            _, _, q = _dec_tlv(pdu_b, q)          # error-index
            if int.from_bytes(err, "big"):
                raise SnmpError(f"SNMP error-status {int.from_bytes(err, 'big')}")
            _, vbl, _ = _dec_tlv(pdu_b, q)
            _, vb, _ = _dec_tlv(vbl, 0)
            _, _oid, r = _dec_tlv(vb, 0)
            vtag, vval, _ = _dec_tlv(vb, r)
            return _dec_value(vtag, vval)
    raise SnmpError(f"no SNMP answer from {host}")


def decode_error_state(raw: bytes) -> tuple[list[str], list[str]]:
    blocking, warnings = [], []
    for byte, bit, text, blocks in ERROR_BITS:
        if byte < len(raw) and raw[byte] & (1 << bit):
            (blocking if blocks else warnings).append(text)
    return blocking, warnings


# --------------------------------------------------------------------------- printer

class PrintError(Exception):
    """A problem worth telling the sender about in plain words."""


# Windows job status flags
JOB_DONE_FLAGS = 0x80 | 0x1000 | 0x2000   # PRINTED | COMPLETE | RETAINED ("keep printed documents")
JOB_PROBLEM_FLAGS = {0x1: "paused", 0x2: "error", 0x20: "printer offline",
                     0x40: "out of paper", 0x200: "blocked", 0x400: "needs attention"}


def find_sumatra(configured: str) -> Optional[str]:
    cands = [configured] if configured else []
    for env in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
        base = os.environ.get(env)
        if base:
            cands.append(os.path.join(base, "SumatraPDF", "SumatraPDF.exe"))
    w = shutil.which("SumatraPDF")
    if w:
        cands.append(w)
    for c in cands:
        if c and os.path.isfile(c):
            return c
    return None


class Printer:
    def __init__(self, cfg: dict, sumatra_path: str = ""):
        p = cfg["printer"]
        self.name = p["name"]
        self.ip = p["ip"].strip()
        self.community = p["snmp_community"]
        self.base_settings = p["base_settings"]
        self.confirm_timeout = int(p["confirm_timeout_sec"])
        self.max_wait = int(p["max_wait_minutes"]) * 60
        self.sumatra = find_sumatra(sumatra_path)
        self.poll = 3.0          # seconds between checks while waiting
        self.settle = 20.0       # counter must be still this long to call a partial count "done"

    # ---- Windows spooler
    @staticmethod
    def list_printers() -> list[str]:
        if not IS_WIN:
            return []
        import win32print
        flags = win32print.PRINTER_ENUM_LOCAL | win32print.PRINTER_ENUM_CONNECTIONS
        return [p["pPrinterName"] for p in win32print.EnumPrinters(flags, None, 4)]

    def queue_jobs(self) -> list[dict]:
        if not IS_WIN:
            return []
        import win32print
        h = win32print.OpenPrinter(self.name)
        try:
            return list(win32print.EnumJobs(h, 0, 999, 1))
        finally:
            win32print.ClosePrinter(h)

    # ---- SNMP
    def page_counter(self) -> Optional[int]:
        if not self.ip:
            return None
        try:
            v = snmp_get(self.ip, self.community, OID_PAGE_COUNTER)
            return v if isinstance(v, int) else None
        except Exception as e:
            log.debug("page counter read failed: %s", e)
            return None

    def problems(self) -> Optional[tuple[list[str], list[str]]]:
        """(blocking, warnings) from the printer itself, or None if unavailable."""
        if not self.ip:
            return None
        try:
            v = snmp_get(self.ip, self.community, OID_ERROR_STATE)
            return decode_error_state(v) if isinstance(v, bytes) else None
        except Exception as e:
            log.debug("error state read failed: %s", e)
            return None

    def status_text(self) -> str:
        pr = self.problems()
        cnt = self.page_counter()
        parts = []
        if pr is None:
            parts.append("printer status unavailable (SNMP off or wrong IP)")
        else:
            b, w = pr
            parts.append("printer reports: " + ", ".join(b + w) if b or w else "printer reports no problems")
        if cnt is not None:
            parts.append(f"page counter {cnt}")
        return "; ".join(parts)

    # ---- printing
    def submit(self, pdf: Path, settings: str):
        if not self.sumatra:
            raise PrintError("SumatraPDF is not installed on the print PC")
        cmd = [self.sumatra, "-print-to", self.name, "-print-settings", settings,
               "-silent", "-exit-on-print", str(pdf)]
        log.info("printing: %s", cmd)
        try:
            r = subprocess.run(cmd, timeout=300, capture_output=True)
        except subprocess.TimeoutExpired:
            raise PrintError("the print program timed out")
        if r.returncode != 0:
            log.warning("SumatraPDF exit code %s: %s", r.returncode, r.stderr[:500])

    def print_pdf(self, pdf: Path, settings: str, expected: int,
                  warn: Callable[[str], None]) -> tuple[bool, str]:
        """Print and wait for confirmation. Returns (ok, message)."""
        before = self.page_counter()
        try:
            existing = {j["JobId"] for j in self.queue_jobs()}
        except Exception as e:
            raise PrintError(f"Windows can't open printer '{self.name}' ({e})")
        self.submit(pdf, settings)
        return self.wait_for_output(before, existing, expected, warn)

    def wait_for_output(self, before, existing, expected, warn) -> tuple[bool, str]:
        start = time.time()
        normal_deadline = start + self.confirm_timeout + 5 * expected
        seen_job = False
        spool_done_at = None
        warned_for: set[str] = set()
        problems: list[str] = []
        last_problem_check = 0.0
        last_counter, last_change = before, start
        delta = 0

        while True:
            time.sleep(self.poll)
            now = time.time()

            # 1. Windows queue
            try:
                new_jobs = [j for j in self.queue_jobs() if j["JobId"] not in existing]
            except Exception:
                new_jobs = []
            if new_jobs:
                seen_job = True
            # a finished job may stay listed ("Complete, Retained") - it counts as done
            jobs = [j for j in new_jobs if not (j.get("Status", 0) & JOB_DONE_FLAGS)]
            job_problems = []
            if jobs:
                seen_job, spool_done_at = True, None
                for j in jobs:
                    for flag, text in JOB_PROBLEM_FLAGS.items():
                        if j.get("Status", 0) & flag:
                            job_problems.append(text)
            elif spool_done_at is None and (seen_job or now - start > 20):
                spool_done_at = now

            # 2. printer's own error flags (every ~15 s)
            if now - last_problem_check > 15:
                last_problem_check = now
                pr = self.problems()
                problems = list(pr[0]) if pr else []
            current = sorted(set(problems + job_problems))
            if current:
                normal_deadline = max(normal_deadline, now + self.confirm_timeout + 5 * expected)
                new = [p for p in current if p not in warned_for]
                if new:
                    warned_for.update(new)
                    warn(f"Printer reports: {', '.join(current)}. The job is waiting in the "
                         f"queue and will print once this is fixed.")

            # 3. page counter = paper physically came out
            if before is not None:
                counter = self.page_counter()
                if counter is not None:
                    if counter != last_counter:
                        last_counter, last_change = counter, now
                    delta = counter - before
                    if delta >= expected:
                        return True, f"printed, {expected} page(s) confirmed by the printer"
                    if (spool_done_at and delta >= max(1, math.ceil(expected / 2))
                            and now - last_change > self.settle and not current):
                        # counter may count sheets (duplex) rather than sides
                        return True, f"printed, printer counter +{delta} (2-sided sheets)"
            elif spool_done_at and now - spool_done_at > 5 and not current:
                return True, ("sent to the printer and accepted "
                              "(page counter not available, so paper output not verified)")

            # 4. give up?
            deadline = start + self.max_wait if current else normal_deadline
            if now > deadline:
                mins = round((now - start) / 60)
                if current:
                    return False, (f"NOT printed after {mins} min - printer reports: "
                                   f"{', '.join(current)}. It may still print once fixed.")
                if delta > 0:
                    return False, f"only {delta} of {expected} pages confirmed - please check the printer"
                if jobs:
                    return False, "still stuck in the Windows print queue - please check the printer"
                return False, "the printer did not confirm printing - please check the printer"


# --------------------------------------------------------------------------- conversion

def safe_name(name: str) -> str:
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name or "").strip(" .")
    stem, ext = os.path.splitext(name)
    return (stem[:100] or "file") + ext[:10].lower()


def image_to_pdf(src: Path, out: Path):
    from PIL import Image, ImageOps
    try:
        import pillow_heif
        pillow_heif.register_heif_opener()
    except ImportError:
        pass
    im = Image.open(src)
    n = getattr(im, "n_frames", 1) if src.suffix.lower() in (".tif", ".tiff") else 1
    frames = []
    for i in range(n):
        im.seek(i)
        fr = ImageOps.exif_transpose(im.copy()).convert("RGB")
        if fr.width > fr.height:           # landscape photo -> fill the A4 page
            fr = fr.rotate(90, expand=True)
        frames.append(fr)
    frames[0].save(out, "PDF", save_all=True, append_images=frames[1:], resolution=200)


def find_soffice() -> Optional[str]:
    for env in ("ProgramFiles", "ProgramFiles(x86)"):
        base = os.environ.get(env)
        if base:
            p = os.path.join(base, "LibreOffice", "program", "soffice.exe")
            if os.path.isfile(p):
                return p
    return shutil.which("soffice") or shutil.which("libreoffice")


def office_to_pdf(src: Path, out: Path, workdir: Path):
    ext = src.suffix.lower()
    if IS_WIN:
        try:
            import win32com.client
            if ext in WORD_EXT:
                app = win32com.client.DispatchEx("Word.Application")
                app.Visible, app.DisplayAlerts = False, 0
                try:
                    doc = app.Documents.Open(str(src), ReadOnly=True, AddToRecentFiles=False,
                                             ConfirmConversions=False)
                    doc.ExportAsFixedFormat(str(out), 17)      # 17 = PDF
                    doc.Close(False)
                finally:
                    app.Quit()
            else:
                app = win32com.client.DispatchEx("Excel.Application")
                app.Visible, app.DisplayAlerts = False, False
                try:
                    wb = app.Workbooks.Open(str(src), ReadOnly=True)
                    wb.ExportAsFixedFormat(0, str(out))       # 0 = PDF
                    wb.Close(False)
                finally:
                    app.Quit()
            if out.exists():
                return
        except Exception as e:
            log.info("MS Office conversion unavailable/failed (%s), trying LibreOffice", e)
    soffice = find_soffice()
    if not soffice:
        raise PrintError("can't convert this file type (Microsoft Office or LibreOffice is "
                         "needed on the print PC) - please send it as PDF")
    r = subprocess.run([soffice, "--headless", "--convert-to", "pdf", "--outdir", str(workdir), str(src)],
                       timeout=180, capture_output=True)
    produced = workdir / (src.stem + ".pdf")
    if r.returncode != 0 or not produced.exists():
        raise PrintError("conversion to PDF failed - please send it as PDF")
    produced.replace(out)


def prepare_pdf(src: Path, workdir: Path) -> Path:
    ext = src.suffix.lower()
    if ext in PDF_EXT:
        return src
    out = workdir / (src.stem + "__print.pdf")
    if ext in IMAGE_EXT:
        try:
            image_to_pdf(src, out)
        except Exception as e:
            raise PrintError(f"couldn't read this image ({e.__class__.__name__})")
        return out
    if ext in WORD_EXT | EXCEL_EXT:
        office_to_pdf(src, out, workdir)
        return out
    raise PrintError("file type not supported (send PDF, photo, Word or Excel)")


def count_pages(pdf: Path) -> int:
    from pypdf import PdfReader
    try:
        r = PdfReader(str(pdf))
        if r.is_encrypted and not r.decrypt(""):
            raise PrintError("the PDF is password-protected")
        return len(r.pages)
    except PrintError:
        raise
    except Exception as e:
        raise PrintError(f"the PDF looks damaged ({e.__class__.__name__})")


# --------------------------------------------------------------------------- options

@dataclass
class Options:
    copies: int = 1
    duplex: Optional[str] = None     # "duplexlong" | "simplex"
    color: Optional[str] = None      # "monochrome" | "color"

    def sumatra_settings(self, base: str) -> str:
        parts = [base] if base else []
        if self.copies > 1:
            parts.append(f"{self.copies}x")
        if self.duplex:
            parts.append(self.duplex)
        if self.color:
            parts.append(self.color)
        return ",".join(parts)

    def describe(self) -> str:
        bits = []
        if self.copies > 1:
            bits.append(f"{self.copies} copies")
        if self.duplex:
            bits.append("2-sided" if self.duplex == "duplexlong" else "1-sided")
        if self.color:
            bits.append("black & white" if self.color == "monochrome" else "color")
        return ", ".join(bits)


def parse_options(text: str, max_copies: int = 10) -> Options:
    """Read print options from the email subject, e.g. 'x2 duplex bw'."""
    t = (text or "").lower()
    o = Options()
    m = (re.search(r"(?<![\w.])(?:x\s?(\d{1,2})|(\d{1,2})\s?x)(?!\w)", t)
         or re.search(r"(?:copies|עותקים)\s*[:=]?\s*(\d{1,2})|(\d{1,2})\s*(?:copies|עותקים)", t))
    if m:
        n = int(next(g for g in m.groups() if g))
        o.copies = max(1, min(max_copies, n))
    if re.search(r"(?<!\w)duplex(?!\w)|דו[\s-]?צדדי", t):
        o.duplex = "duplexlong"
    elif re.search(r"(?<!\w)(?:simplex|single[\s-]?sided)(?!\w)|חד[\s-]?צדדי", t):
        o.duplex = "simplex"
    if re.search(r"(?<!\w)(?:bw|b&w|b/w|mono|grayscale|greyscale)(?!\w)|שחור[\s-]?לבן", t):
        o.color = "monochrome"
    elif re.search(r"(?<!\w)colou?r(?!\w)|צבעוני", t):
        o.color = "color"
    return o


# --------------------------------------------------------------------------- email

def sender_authenticated(sender: str, auth_headers: list[str], authserv: str) -> bool:
    """True if the receiving server (e.g. mx.google.com) verified the From domain."""
    domain = sender.rsplit("@", 1)[-1].lower()
    authserv = (authserv or "").lower()

    def same(d: str) -> bool:
        d = d.lower().strip(".")
        return d == domain or domain.endswith("." + d) or d.endswith("." + domain)

    for h in auth_headers:
        hl = " ".join(h.split()).lower()
        if authserv and not hl.startswith(authserv):
            continue            # ignore Authentication-Results added by someone else
        if re.search(r"dmarc=pass", hl):
            return True
        for m in re.finditer(r"dkim=pass[^;]*?header\.(?:i|d)=@?([\w.-]+)", hl):
            if same(m.group(1)):
                return True
        for m in re.finditer(r"spf=pass[^;]*?smtp\.mailfrom=(?:[^@;\s]*@)?([\w.-]+)", hl):
            if same(m.group(1)):
                return True
    return False


def extract_attachments(msg) -> list[tuple[str, bytes]]:
    """Real attachments only - skips logos/images embedded in signatures."""
    out = []

    def walk(part, in_related: bool):
        if part.is_multipart():
            related = part.get_content_subtype() == "related"
            for sub in part.iter_parts():
                walk(sub, in_related or related)
            return
        filename = part.get_filename()
        if not filename:
            return
        has_cid = bool(part.get("Content-ID"))
        disp = part.get_content_disposition()
        # Embedded in the email body (signature logo, pasted picture): skip.
        if has_cid and (in_related or disp != "attachment"):
            return
        data = part.get_payload(decode=True)
        if data:
            out.append((filename, data))

    walk(msg, False)
    return out


@dataclass
class Job:
    sender: str
    subject: str
    files: list[Path]
    workdir: Path
    reply: Callable[[str], None]
    rejected: list[str] = field(default_factory=list)


class Mailer:
    def __init__(self, cfg: dict):
        self.e = cfg["email"]

    def send(self, to: str, subject: str, body: str, in_reply_to: str = ""):
        m = EmailMessage()
        m["From"] = self.e["user"]
        m["To"] = to
        m["Subject"] = subject
        m["Message-ID"] = make_msgid()
        if in_reply_to:
            m["In-Reply-To"] = in_reply_to
            m["References"] = in_reply_to
        m.set_content(body)
        with smtplib.SMTP(self.e["smtp_host"], int(self.e["smtp_port"]), timeout=30) as s:
            s.starttls()
            s.login(self.e["user"], self.e["password"])
            s.send_message(m)
        log.info("emailed %s: %s", to, subject)


class EmailSource:
    def __init__(self, cfg: dict, state: State, mailer: Mailer, submit: Callable[[Job], None]):
        self.cfg = cfg
        self.e = cfg["email"]
        self.state = state
        self.mailer = mailer
        self.submit = submit

    def connect(self) -> imaplib.IMAP4_SSL:
        M = imaplib.IMAP4_SSL(self.e["imap_host"], int(self.e["imap_port"]), timeout=30)
        M.login(self.e["user"], self.e["password"])
        folder = self.e["folder"]
        typ, _ = M.select(f'"{folder}"' if " " in folder else folder)
        if typ != "OK":
            raise RuntimeError(f"mail folder '{folder}' not found")
        return M

    def poll_once(self):
        M = self.connect()
        try:
            typ, data = M.uid("search", None, "UNSEEN")
            for uid in (data[0].split() if data and data[0] else []):
                typ, md = M.uid("fetch", uid, "(BODY.PEEK[])")
                raw = next((x[1] for x in md if isinstance(x, tuple)), None)
                M.uid("store", uid, "+FLAGS", "(\\Seen)")
                if raw:
                    try:
                        self.handle(raw)
                    except Exception:
                        log.exception("failed handling email uid %s", uid)
        finally:
            try:
                M.logout()
            except Exception:
                pass

    def purge_old(self):
        """Move handled emails older than purge_after_days to the mailbox Trash."""
        days = int(self.e.get("purge_after_days") or 0)
        if days <= 0:
            return
        M = self.connect()
        try:
            trash = None
            typ, boxes = M.list()
            for b in boxes or []:
                line = b.decode(errors="replace") if isinstance(b, bytes) else str(b)
                if "\\Trash" in line:
                    m = re.search(r'"([^"]+)"\s*$', line) or re.search(r"(\S+)\s*$", line)
                    trash = m.group(1) if m else None
                    break
            t = time.gmtime(time.time() - days * 86400)
            month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()[t.tm_mon - 1]
            since = f"{t.tm_mday:02d}-{month}-{t.tm_year}"   # IMAP needs English month names
            typ, data = M.uid("search", None, f"SEEN BEFORE {since}")
            uids = data[0].split() if data and data[0] else []
            if not uids:
                return
            uid_set = b",".join(uids).decode()
            if trash:
                M.uid("copy", uid_set, f'"{trash}"')
            M.uid("store", uid_set, "+FLAGS", "(\\Deleted)")
            M.expunge()
            log.info("purged %d old print emails%s", len(uids), f" to {trash}" if trash else "")
        finally:
            try:
                M.logout()
            except Exception:
                pass

    def handle(self, raw: bytes):
        msg = email.message_from_bytes(raw, policy=email.policy.default)
        sender = parseaddr(str(msg.get("From", "")))[1].lower()
        subject = str(msg.get("Subject", "") or "")
        msg_id = str(msg.get("Message-ID", "") or "")
        key = msg_id or f"{sender}|{subject}|{msg.get('Date')}"
        if self.state.seen(key):
            return
        self.state.mark_seen(key)
        log.info("email from %s: %r", sender, subject)

        def reply(body: str):
            try:
                self.mailer.send(sender, "Print: " + (subject or "(no subject)"), body, msg_id)
            except Exception:
                log.exception("could not send reply to %s", sender)

        if sender not in self.cfg["allowed_senders"]:
            log.warning("ignored: %s is not an allowed sender", sender)
            self.notify_admin(f"Ignored a print email from {sender} (not on the allowed list).\n"
                              f"Subject: {subject}")
            return
        if self.e["require_sender_auth"]:
            auth = [str(h) for h in msg.get_all("Authentication-Results", [])]
            if not sender_authenticated(sender, auth, self.e["trusted_authserv_id"]):
                log.warning("ignored: %s failed sender verification", sender)
                self.notify_admin(
                    f"Ignored a print email claiming to be from {sender}: it failed sender "
                    f"verification (SPF/DKIM/DMARC), so it may be forged.\nSubject: {subject}\n\n"
                    f"If this was really you, that domain's email setup lacks SPF/DKIM. You can set "
                    f'"require_sender_auth": false in config.json (less safe).')
                return

        atts = extract_attachments(msg)
        if not atts:
            reply("Nothing to print: no attachment found.\n"
                  "Attach a PDF, photo, Word or Excel file.")
            return
        self.submit(build_job(self.cfg, sender, subject, atts, reply))

    def notify_admin(self, body: str):
        admin = self.cfg["admin_email"]
        if admin:
            try:
                self.mailer.send(admin, "ClinicPrint notice", body)
            except Exception:
                log.exception("could not email admin")


def build_job(cfg: dict, sender: str, subject: str, atts: list[tuple[str, bytes]],
              reply: Callable[[str], None]) -> Job:
    workdir = JOBS_DIR / f"{time.strftime('%Y%m%d-%H%M%S')}_{uuid.uuid4().hex[:6]}"
    workdir.mkdir(parents=True, exist_ok=True)
    limit = cfg["email"]["max_attachment_mb"] * 1024 * 1024
    files, rejected, used = [], [], set()
    for name, data in atts:
        fname = safe_name(name)
        if Path(fname).suffix.lower() not in SUPPORTED_EXT:
            rejected.append(f"❌ {name}: file type not supported (send PDF, photo, Word or Excel)")
            continue
        if len(data) > limit:
            rejected.append(f"❌ {name}: too large")
            continue
        stem, ext = os.path.splitext(fname)
        i = 1
        while fname.lower() in used:
            i += 1
            fname = f"{stem}_{i}{ext}"
        used.add(fname.lower())
        p = workdir / fname
        p.write_bytes(data)
        files.append(p)
    return Job(sender, subject, files, workdir, reply, rejected)


# --------------------------------------------------------------------------- worker

class Worker(threading.Thread):
    def __init__(self, cfg: dict, printer: Printer):
        super().__init__(daemon=True, name="worker")
        self.cfg = cfg
        self.printer = printer
        self.q: "queue.Queue[Job]" = queue.Queue()

    def submit(self, job: Job):
        self.q.put(job)

    def run(self):
        if IS_WIN:
            try:
                import pythoncom
                pythoncom.CoInitialize()
            except Exception:
                pass
        while True:
            job = self.q.get()
            try:
                job.reply(self.process(job))
            except Exception as e:
                log.exception("job failed")
                job.reply(f"❌ Internal error while printing: {e}")
            finally:
                if not self.cfg["keep_files"]:
                    shutil.rmtree(job.workdir, ignore_errors=True)

    def process(self, job: Job) -> str:
        p = self.cfg["printer"]
        opts = parse_options(job.subject, p["max_copies"])
        settings = opts.sumatra_settings(self.printer.base_settings)
        lines = list(job.rejected)
        for f in job.files:
            name = f.name
            try:
                pdf = prepare_pdf(f, job.workdir)
                pages = count_pages(pdf)
                if pages > p["max_pages_per_file"]:
                    lines.append(f"❌ {name}: {pages} pages is over the {p['max_pages_per_file']}-page "
                                 f"limit - not printed")
                    continue
                expected = pages * opts.copies

                def warn(text, n=name):
                    job.reply(f"⚠️ {n}: {text}")

                ok, msg = self.printer.print_pdf(pdf, settings, expected, warn)
                lines.append(f"{'✅' if ok else '❌'} {name} ({pages} p.): {msg}")
            except PrintError as e:
                lines.append(f"❌ {name}: {e}")
            except Exception as e:
                log.exception("error printing %s", name)
                lines.append(f"❌ {name}: unexpected error ({e.__class__.__name__}: {e})")
        out = "\n".join(lines) if lines else "Nothing was printed."
        if opts.describe():
            out += f"\n\nOptions: {opts.describe()}"
        pr = self.printer.problems()
        if pr and pr[1]:
            out += f"\nNote: printer reports {', '.join(pr[1])}."
        out += f"\n\n{time.strftime('%d/%m/%Y %H:%M')} - ClinicPrint"
        log.info("job result for %s:\n%s", job.sender, out)
        return out


# --------------------------------------------------------------------------- service

def poll_forever(source: EmailSource, mailer: Mailer, cfg: dict, interval: int):
    fails, alerted = 0, False
    last_purge = 0.0
    while True:
        if time.time() - last_purge > 86400:
            last_purge = time.time()
            try:
                source.purge_old()
            except Exception as e:
                log.warning("purge failed: %s", e)
        try:
            source.poll_once()
            if alerted:
                source.notify_admin("ClinicPrint: mailbox connection is working again.")
            fails, alerted = 0, False
        except Exception as e:
            fails += 1
            log.warning("mailbox check failed (%d): %s", fails, e)
            if fails == 10 and not alerted:
                alerted = True
                # likely the password/app-password changed; email may not work, but try
                source.notify_admin(f"ClinicPrint can't read the print mailbox: {e}")
        time.sleep(interval if fails == 0 else min(300, interval * (1 + fails)))


def setup_logging(verbose: bool):
    LOG_DIR.mkdir(exist_ok=True)
    fmt = logging.Formatter("%(asctime)s %(levelname)s %(threadName)s: %(message)s")
    fh = logging.handlers.RotatingFileHandler(LOG_DIR / "printbot.log", maxBytes=1_000_000,
                                              backupCount=5, encoding="utf-8")
    fh.setFormatter(fmt)
    root = logging.getLogger()
    root.addHandler(fh)
    if sys.stdout is not None:
        sh = logging.StreamHandler(sys.stdout)
        sh.setFormatter(fmt)
        root.addHandler(sh)
    root.setLevel(logging.DEBUG if verbose else logging.INFO)


def single_instance() -> socket.socket:
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("127.0.0.1", 47631))
    except OSError:
        log.error("another ClinicPrint is already running - exiting")
        sys.exit(0)
    return s


def cleanup_old_jobs(keep: bool):
    if keep or not JOBS_DIR.exists():
        return
    for d in JOBS_DIR.iterdir():
        if d.is_dir() and time.time() - d.stat().st_mtime > 3600:
            shutil.rmtree(d, ignore_errors=True)


def run_check(cfg: dict) -> int:
    ok = True
    printer = Printer(cfg, cfg["sumatra_path"])
    print(f"SumatraPDF:  {printer.sumatra or 'NOT FOUND'}")
    ok &= bool(printer.sumatra)
    names = Printer.list_printers()
    found = printer.name in names
    print(f"Printer:     '{printer.name}' {'found' if found else 'NOT FOUND'}")
    if not found:
        ok = False
        print("             Windows printers: " + "; ".join(names))
    if printer.ip:
        cnt = printer.page_counter()
        print(f"Page count:  {cnt if cnt is not None else 'NO ANSWER (check IP / SNMP on the printer)'}")
        print(f"Status:      {printer.status_text()}")
    else:
        print("Page count:  disabled (no printer IP) - confirmations will only mean 'accepted'")
    print(f"Allowed:     {', '.join(cfg['allowed_senders']) or 'NOBODY - add allowed_senders!'}")
    ok &= bool(cfg["allowed_senders"])
    try:
        src = EmailSource(cfg, State(APP_DIR / "state.json"), Mailer(cfg), lambda j: None)
        M = src.connect()
        typ, data = M.uid("search", None, "UNSEEN")
        n = len(data[0].split()) if data and data[0] else 0
        M.logout()
        print(f"Mailbox:     OK ({cfg['email']['user']}, folder {cfg['email']['folder']}, {n} unread)")
        if n:
            print("             Note: these unread emails WILL be processed when the bot starts.")
    except Exception as e:
        ok = False
        print(f"Mailbox:     FAILED - {e}")
    try:
        with smtplib.SMTP(cfg["email"]["smtp_host"], int(cfg["email"]["smtp_port"]), timeout=30) as s:
            s.starttls()
            s.login(cfg["email"]["user"], cfg["email"]["password"])
        print("Sending:     OK")
    except Exception as e:
        ok = False
        print(f"Sending:     FAILED - {e}")
    print("\nAll good." if ok else "\nFix the items above, then run --check again.")
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser(description="ClinicPrint email-to-printer service")
    ap.add_argument("--config", default=str(APP_DIR / "config.json"))
    ap.add_argument("--check", action="store_true", help="test setup and exit")
    ap.add_argument("--list-printers", action="store_true")
    ap.add_argument("--test-print", metavar="FILE", help="print a local file with confirmation")
    ap.add_argument("--options", default="", help='options for --test-print, e.g. "x2 duplex"')
    ap.add_argument("-v", "--verbose", action="store_true")
    a = ap.parse_args()

    if a.list_printers:
        for n in Printer.list_printers():
            print(n)
        return

    setup_logging(a.verbose)
    cfg = load_config(Path(a.config))

    if a.check:
        sys.exit(run_check(cfg))

    printer = Printer(cfg, cfg["sumatra_path"])

    if a.test_print:
        src = Path(a.test_print).resolve()
        job = build_job(cfg, "test", a.options, [(src.name, src.read_bytes())], print)
        w = Worker(cfg, printer)
        print(w.process(job))
        shutil.rmtree(job.workdir, ignore_errors=True)
        return

    _lock = single_instance()  # noqa: F841 (keep socket open)
    JOBS_DIR.mkdir(exist_ok=True)
    cleanup_old_jobs(cfg["keep_files"])
    log.info("ClinicPrint starting - printer '%s', mailbox %s", printer.name, cfg["email"]["user"])
    if not printer.sumatra:
        log.error("SumatraPDF not found - printing will fail")

    state = State(APP_DIR / "state.json")
    mailer = Mailer(cfg)
    worker = Worker(cfg, printer)
    worker.start()
    source = EmailSource(cfg, state, mailer, worker.submit)
    poll_forever(source, mailer, cfg, int(cfg["email"]["poll_seconds"]))


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""
PlainReader epub2audio — Chuyển EPUB / PDF sang Sách Nói MP3 Neural chất lượng cao.
Hỗ trợ:
  - Offline MP3 từng chương bằng Microsoft Edge Neural TTS (vi-VN-HoaiMyNeural, vi-VN-NamMinhNeural, ...)
  - Làm sạch header/footer, số trang, nối dòng gãy câu khi trích xuất PDF/EPUB
  - (Tuỳ chọn) Upload lên Cloudflare R2 (--r2-upload) và đăng ký vào PlainReader Sync (--sync-pin)
"""

import argparse
import asyncio
import html.parser
import json
import os
import posixpath
import re
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from pathlib import Path

VOICE_ALIASES = {
    "hoaimy": "vi-VN-HoaiMyNeural",
    "namminh": "vi-VN-NamMinhNeural",
    "andrew": "en-US-AndrewMultilingualNeural",
    "ava": "en-US-AvaMultilingualNeural",
}

DEFAULT_SYNC_URL = "https://plainreader-sync.dinoleeht2m.workers.dev/sync"


class _HtmlTextExtractor(html.parser.HTMLParser):
    """Extract clean readable text and heading title from XHTML chapter files."""

    BLOCK_TAGS = {
        "p", "div", "h1", "h2", "h3", "h4", "h5", "h6",
        "li", "tr", "blockquote", "pre", "section", "article",
    }
    SKIP_TAGS = {"script", "style", "head", "title"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self._skip_depth = 0
        self._in_heading = False
        self._heading_buf = []
        self.first_heading = ""

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t in self.SKIP_TAGS:
            self._skip_depth += 1
            return
        if self._skip_depth > 0:
            return
        if t == "br":
            self.parts.append("\n")
        elif t in {"h1", "h2", "h3"} and not self.first_heading:
            self._in_heading = True
            self._heading_buf = []
        elif t in self.BLOCK_TAGS:
            self.parts.append("\n\n")

    def handle_endtag(self, tag):
        t = tag.lower()
        if t in self.SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
            return
        if self._skip_depth > 0:
            return
        if t in {"h1", "h2", "h3"} and self._in_heading:
            self._in_heading = False
            heading = "".join(self._heading_buf).strip()
            if heading and len(heading) < 160 and not self.first_heading:
                self.first_heading = re.sub(r"\s+", " ", heading)
        if t in self.BLOCK_TAGS:
            self.parts.append("\n\n")

    def handle_data(self, data):
        if self._skip_depth > 0:
            return
        if self._in_heading:
            self._heading_buf.append(data)
        self.parts.append(data)


def clean_chapter_text(raw: str) -> str:
    """Fix soft hyphens, broken line wraps, and extra whitespace for natural TTS cadence."""
    if not raw:
        return ""
    txt = raw.replace("\r\n", "\n").replace("\u00ad", "")
    txt = re.sub(r"([A-Za-zÀ-ỹ])-\n([a-zà-ỹ])", r"\1\2", txt)
    txt = re.sub(r"[ \t]+\n", "\n", txt)
    txt = re.sub(r"\n{3,}", "\n\n", txt)

    paras = []
    for para in txt.split("\n\n"):
        lines = [re.sub(r"[ \t]{2,}", " ", l).strip() for l in para.split("\n") if l.strip()]
        if not lines:
            continue
        merged = lines[0]
        for nxt in lines[1:]:
            if not re.search(r'[.!?:…"\'”»)\]]$', merged) and not re.match(r"^([-•*‣]|\d+[.)])\s+", nxt):
                merged += " " + nxt
            else:
                merged += "\n" + nxt
        if merged.strip():
            paras.append(merged.strip())
    return "\n\n".join(paras).strip()


def slugify_filename(name: str, fallback: str = "book") -> str:
    s = re.sub(r"[^\w\s-]", "", str(name), flags=re.UNICODE).strip().lower()
    s = re.sub(r"[-\s]+", "_", s)
    return s[:64] or fallback


def parse_epub(epub_path: Path):
    """Extract ordered visible chapters [{title, content}] from an EPUB archive."""
    chapters = []
    with zipfile.ZipFile(epub_path, "r") as zf:
        container_xml = zf.read("META-INF/container.xml")
        c_root = ET.fromstring(container_xml)
        rootfile = c_root.find(".//{*}rootfile")
        if rootfile is None or "full-path" not in rootfile.attrib:
            raise ValueError("Không tìm thấy rootfile OPF trong EPUB")
        opf_path = rootfile.attrib["full-path"]
        opf_dir = posixpath.dirname(opf_path)

        opf_root = ET.fromstring(zf.read(opf_path))
        manifest = {}
        for item in opf_root.findall(".//{*}manifest/{*}item"):
            item_id = item.attrib.get("id")
            href = item.attrib.get("href")
            if item_id and href:
                full_href = posixpath.normpath(posixpath.join(opf_dir, href)) if opf_dir else posixpath.normpath(href)
                manifest[item_id] = {
                    "href": full_href,
                    "media_type": item.attrib.get("media-type", ""),
                    "properties": item.attrib.get("properties", ""),
                }

        toc_titles = {}
        spine_el = opf_root.find(".//{*}spine")
        toc_id = spine_el.attrib.get("toc") if spine_el is not None else None
        if toc_id and toc_id in manifest and manifest[toc_id]["href"] in zf.namelist():
            ncx_root = ET.fromstring(zf.read(manifest[toc_id]["href"]))
            ncx_dir = posixpath.dirname(manifest[toc_id]["href"])
            for np in ncx_root.findall(".//{*}navPoint"):
                lbl = np.find(".//{*}navLabel/{*}text")
                cnt = np.find(".//{*}content")
                if lbl is not None and cnt is not None and lbl.text:
                    src = cnt.attrib.get("src", "").split("#")[0]
                    resolved = posixpath.normpath(posixpath.join(ncx_dir, src)) if ncx_dir else posixpath.normpath(src)
                    toc_titles[resolved] = lbl.text.strip()

        spine_refs = [
            ir.attrib.get("idref")
            for ir in opf_root.findall(".//{*}spine/{*}itemref")
            if ir.attrib.get("idref")
        ]

        for idx, idref in enumerate(spine_refs, start=1):
            entry = manifest.get(idref)
            if not entry or entry["href"] not in zf.namelist():
                continue
            if "nav" in entry.get("properties", "").split():
                continue
            raw_bytes = zf.read(entry["href"])
            html_str = raw_bytes.decode("utf-8", errors="replace")
            parser = _HtmlTextExtractor()
            parser.feed(html_str)
            parser.close()
            cleaned = clean_chapter_text("".join(parser.parts))
            if len(cleaned) < 20:
                continue
            title = toc_titles.get(entry["href"]) or parser.first_heading or f"Chương {len(chapters) + 1}"
            chapters.append({"title": title, "content": cleaned})

    return chapters


def _is_page_number_line(line: str) -> bool:
    s = line.strip()
    if not s:
        return True
    if re.match(r"^[-–—\[\]()\s]*\d{1,4}[-–—\[\]()\s]*$", s):
        return True
    if re.match(r"^(trang|page|p\.)\s*\d+(\s*/\s*\d+)?$", s, re.IGNORECASE):
        return True
    return False


def parse_pdf(pdf_path: Path):
    """Extract and clean PDF chapters (removing repeated headers/footers & page numbers)."""
    raw_pages = []
    outline_chapters = []

    try:
        from pypdf import PdfReader
        reader = PdfReader(str(pdf_path))
        for page in reader.pages:
            raw_pages.append(page.extract_text() or "")
    except ImportError:
        try:
            import fitz  # PyMuPDF
            doc = fitz.open(str(pdf_path))
            for page in doc:
                raw_pages.append(page.get_text("text") or "")
        except ImportError as exc:
            raise RuntimeError(
                "Cần cài đặt 'pypdf' hoặc 'pymupdf' để đọc file PDF: pip install pypdf"
            ) from exc

    split_pages = []
    for p in raw_pages:
        lines = [l.strip() for l in p.splitlines() if l.strip() and not _is_page_number_line(l)]
        split_pages.append(lines)

    freq = Counter()
    min_repeat = max(3, int(len(split_pages) * 0.25))
    if len(split_pages) >= 4:
        for lines in split_pages:
            edges = set()
            for l in lines[:2] + lines[-2:]:
                if len(l) <= 75:
                    edges.add(re.sub(r"\d+", "#", l).lower())
            for k in edges:
                freq[k] += 1

    cleaned_pages = []
    for lines in split_pages:
        kept = []
        for i, l in enumerate(lines):
            is_edge = i < 2 or i >= len(lines) - 2
            if is_edge and len(l) <= 75 and freq[re.sub(r"\d+", "#", l).lower()] >= min_repeat:
                continue
            kept.append(l)
        cleaned_pages.append("\n".join(kept))

    pages_per_group = 1 if len(cleaned_pages) <= 15 else 10
    for start in range(0, len(cleaned_pages), pages_per_group):
        end = min(start + pages_per_group, len(cleaned_pages))
        body = clean_chapter_text("\n\n".join(cleaned_pages[start:end]))
        if len(body) >= 20:
            title = f"Trang {start + 1}" if start + 1 == end else f"Trang {start + 1}-{end}"
            outline_chapters.append({"title": title, "content": body})

    return outline_chapters


def split_text_chunks(text: str, max_chars: int = 4200):
    """Split chapter text along paragraph/sentence boundaries for reliable TTS synthesis."""
    paras = [p.strip() for p in text.split("\n\n") if p.strip()]
    chunks = []
    current = ""
    for para in paras:
        if len(current) + len(para) + 2 <= max_chars:
            current = (current + "\n\n" + para).strip()
        else:
            if current:
                chunks.append(current)
            if len(para) <= max_chars:
                current = para
            else:
                # Split extra-long paragraph on sentence ends
                sentences = re.split(r"(?<=[.!?…])\s+", para)
                buf = ""
                for s in sentences:
                    if len(buf) + len(s) + 1 <= max_chars:
                        buf = (buf + " " + s).strip()
                    else:
                        if buf:
                            chunks.append(buf)
                        buf = s[:max_chars]
                current = buf
    if current:
        chunks.append(current)
    return chunks


def normalize_edge_rate(rate_str: str) -> str:
    s = str(rate_str or "+0%").strip().lower()
    if s.endswith("x"):
        try:
            mult = max(0.5, min(2.0, float(s[:-1])))
            pct = round((mult - 1.0) * 100)
            return f"{pct:+d}%"
        except ValueError:
            return "+0%"
    if not s.startswith(("+", "-")):
        try:
            mult = max(0.5, min(2.0, float(s)))
            pct = round((mult - 1.0) * 100)
            return f"{pct:+d}%"
        except ValueError:
            return "+0%"
    return s if s.endswith("%") else s + "%"


async def synthesize_chapter_mp3(text: str, out_path: Path, voice: str, rate: str):
    """Synthesize a full chapter into a single MP3 file using edge-tts."""
    import edge_tts

    chunks = split_text_chunks(text, max_chars=4200)
    if not chunks:
        return False

    audio_parts = []
    for chunk in chunks:
        comm = edge_tts.Communicate(chunk, voice=voice, rate=rate)
        buf = bytearray()
        async for msg in comm.stream():
            if msg.get("type") == "audio":
                buf.extend(msg["data"])
        if buf:
            audio_parts.append(bytes(buf))

    if not audio_parts:
        return False
    out_path.write_bytes(b"".join(audio_parts))
    return True


def upload_to_r2(mp3_files, book_slug: str, r2_cfg_path: Path):
    """Upload generated MP3s to Cloudflare R2 via S3-compatible boto3 API."""
    try:
        import boto3
    except ImportError as exc:
        raise RuntimeError("Cần cài 'boto3' để upload lên Cloudflare R2: pip install boto3") from exc

    if not r2_cfg_path.exists():
        raise FileNotFoundError(
            f"Không tìm thấy cấu hình R2 tại {r2_cfg_path}. Tạo file JSON gồm: "
            "endpoint_url, bucket, access_key_id, secret_access_key, public_base_url."
        )

    cfg = json.loads(r2_cfg_path.read_text(encoding="utf-8"))
    s3 = boto3.client(
        "s3",
        endpoint_url=cfg["endpoint_url"],
        aws_access_key_id=cfg["access_key_id"],
        aws_secret_access_key=cfg["secret_access_key"],
        region_name="auto",
    )
    bucket = cfg["bucket"]
    public_base = cfg["public_base_url"].rstrip("/")

    uploaded = []
    for local_file, chapter_title in mp3_files:
        key = f"audiobooks/{book_slug}/{local_file.name}"
        print(f"  -> Đang upload R2: {key}")
        s3.upload_file(
            str(local_file),
            bucket,
            key,
            ExtraArgs={"ContentType": "audio/mpeg"},
        )
        uploaded.append({"title": chapter_title, "url": f"{public_base}/{key}"})
    return uploaded


def register_in_plainreader_sync(book_title: str, uploaded_tracks, sync_url: str, sync_pin: str):
    """Register uploaded audiobook tracks into PlainReader Worker KV schema cleanly."""
    if not uploaded_tracks:
        return 0

    req = urllib.request.Request(
        sync_url,
        headers={"X-Sync-Pin": sync_pin, "Accept": "application/json"},
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        payload = json.loads(resp.read().decode("utf-8"))

    if not isinstance(payload, dict) or payload.get("empty"):
        payload = {"version": 1}

    custom_audio = payload.get("customAudio")
    if not isinstance(custom_audio, dict):
        custom_audio = {}

    identifier = f"r2_{slugify_filename(book_title)}"
    tracks = [
        {
            "index": idx,
            "title": str(track.get("title") or f"Chương {idx + 1}"),
            "url": track["url"],
            "duration": 0,
        }
        for idx, track in enumerate(uploaded_tracks)
    ]

    custom_audio[identifier] = {
        "identifier": identifier,
        "type": "custom",
        "title": book_title,
        "author": "PlainReader AI Audio",
        "cover": "icon-192.png",
        "tracks": tracks,
    }
    payload["customAudio"] = custom_audio

    now_ms = int(__import__("time").time() * 1000)

    audio_progress = payload.get("audioProgress")
    if not isinstance(audio_progress, dict):
        audio_progress = {}
    if identifier not in audio_progress:
        audio_progress[identifier] = {
            "identifier": identifier,
            "type": "custom",
            "title": book_title,
            "author": "PlainReader AI Audio",
            "cover": "icon-192.png",
            "trackIndex": 0,
            "trackTitle": tracks[0]["title"],
            "currentTime": 0,
            "duration": 0,
            "percent": 0,
            "timestamp": now_ms,
        }
    payload["audioProgress"] = audio_progress

    audio_bookmarks = payload.get("audioBookmarks")
    if not isinstance(audio_bookmarks, list):
        audio_bookmarks = []
    if identifier not in audio_bookmarks:
        audio_bookmarks.append(identifier)
    payload["audioBookmarks"] = audio_bookmarks

    payload.pop("updatedAt", None)
    payload["lastUpdated"] = now_ms

    post_req = urllib.request.Request(
        sync_url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "X-Sync-Pin": sync_pin},
        method="POST",
    )
    with urllib.request.urlopen(post_req, timeout=20) as resp:
        if resp.status >= 300:
            raise RuntimeError(f"Sync POST lỗi HTTP {resp.status}")
    return len(tracks)


async def main_async(args):
    try:
        import edge_tts  # noqa: F401
    except ImportError:
        print("LỖI: Chưa cài thư viện 'edge-tts'. Hãy chạy: pip install edge-tts pypdf", file=sys.stderr)
        return 1

    input_path = Path(args.input).expanduser().resolve()
    if not input_path.exists():
        print(f"LỖI: Không tìm thấy file: {input_path}", file=sys.stderr)
        return 1

    ext = input_path.suffix.lower()
    if ext not in {".epub", ".pdf"}:
        print("LỖI: Chỉ hỗ trợ file .epub hoặc .pdf", file=sys.stderr)
        return 1

    voice = VOICE_ALIASES.get(args.voice.lower(), args.voice)
    rate = normalize_edge_rate(args.rate)
    book_title = args.title or input_path.stem
    book_slug = slugify_filename(book_title)

    out_root = Path(args.output_dir).expanduser().resolve() if args.output_dir else (
        Path(__file__).resolve().parent / "output" / book_slug
    )
    out_root.mkdir(parents=True, exist_ok=True)

    print(f"[1/3] Đang đọc & làm sạch văn bản: {input_path.name}")
    chapters = parse_epub(input_path) if ext == ".epub" else parse_pdf(input_path)
    if args.max_chapters and args.max_chapters > 0:
        chapters = chapters[: args.max_chapters]

    if not chapters:
        print("LỖI: Không trích xuất được nội dung nào từ sách.", file=sys.stderr)
        return 1

    print(f"[2/3] Tìm thấy {len(chapters)} chương. Bắt đầu tạo MP3 (voice={voice}, rate={rate})")
    generated = []
    m3u_lines = ["#EXTM3U"]

    for idx, ch in enumerate(chapters, start=1):
        ch_slug = slugify_filename(ch["title"], fallback=f"chuong_{idx}")
        mp3_name = f"{idx:03d}_{ch_slug}.mp3"
        mp3_path = out_root / mp3_name
        print(f"  [{idx}/{len(chapters)}] {ch['title']} ({len(ch['content'])} ký tự) -> {mp3_name}")
        text_for_tts = f"{ch['title']}.\n\n{ch['content']}"
        ok = await synthesize_chapter_mp3(text_for_tts, mp3_path, voice=voice, rate=rate)
        if ok:
            generated.append((mp3_path, ch["title"]))
            m3u_lines.append(f"#EXTINF:-1,{ch['title']}")
            m3u_lines.append(mp3_name)

    (out_root / "playlist.m3u").write_text("\n".join(m3u_lines) + "\n", encoding="utf-8")
    manifest_data = {
        "title": book_title,
        "voice": voice,
        "rate": rate,
        "chapters": [{"index": i + 1, "title": t, "file": p.name} for i, (p, t) in enumerate(generated)],
    }
    (out_root / "chapters_manifest.json").write_text(
        json.dumps(manifest_data, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"[3/3] Hoàn tất! Đã tạo {len(generated)} file MP3 tại: {out_root}")

    if args.r2_upload:
        cfg_path = Path(args.r2_config).expanduser().resolve() if args.r2_config else (
            Path(__file__).resolve().parent / "r2_config.json"
        )
        uploaded = upload_to_r2(generated, book_slug=book_slug, r2_cfg_path=cfg_path)
        print(f"  -> Đã upload {len(uploaded)} file lên Cloudflare R2.")
        if args.sync_pin:
            added = register_in_plainreader_sync(book_title, uploaded, args.sync_url, args.sync_pin)
            print(f"  -> Đã thêm {added} chương vào tab Sách nói (PlainReader Sync).")

    return 0


def build_arg_parser():
    parser = argparse.ArgumentParser(
        description="PlainReader epub2audio — Chuyển EPUB/PDF thành MP3 Neural TTS từng chương"
    )
    parser.add_argument("input", help="Đường dẫn file .epub hoặc .pdf")
    parser.add_argument(
        "--voice",
        default="vi-VN-HoaiMyNeural",
        help="Giọng đọc Edge Neural (hoặc: hoaimy, namminh, andrew, ava). Mặc định: vi-VN-HoaiMyNeural",
    )
    parser.add_argument(
        "--rate",
        default="+0%",
        help="Tốc độ đọc (ví dụ +0%%, +15%%, -10%%, hoặc 1.15x). Mặc định: +0%%",
    )
    parser.add_argument("--title", default="", help="Tên sách hiển thị (tùy chọn)")
    parser.add_argument("--output-dir", default="", help="Thư mục lưu file MP3 đầu ra")
    parser.add_argument("--max-chapters", type=int, default=0, help="Giới hạn số chương để chạy thử")
    parser.add_argument("--r2-upload", action="store_true", help="Upload MP3 lên Cloudflare R2 (sau khi bật R2)")
    parser.add_argument("--r2-config", default="", help="Đường dẫn tới r2_config.json")
    parser.add_argument("--sync-pin", default="", help="Sync PIN để tự đăng ký vào PlainReader")
    parser.add_argument("--sync-url", default=DEFAULT_SYNC_URL, help="URL Worker /sync của PlainReader")
    return parser


def main():
    parser = build_arg_parser()
    args = parser.parse_args()
    sys.exit(asyncio.run(main_async(args)))


if __name__ == "__main__":
    main()

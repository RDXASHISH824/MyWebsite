#!/usr/bin/env python3
"""Audit local image references in the HP INTERIORS static site (stdlib only)."""
from __future__ import annotations
import argparse
import hashlib
import re
import struct
import sys
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import unquote, urlsplit

EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".avif", ".ico"}
ATTR_RE = re.compile(r'''\b(?:src|href|poster)\s*=\s*["']([^"']+)["']|\bsrcset\s*=\s*["']([^"']+)["']''', re.I)
CSS_URL_RE = re.compile(r'''url\(\s*["']?([^"')]+)["']?\s*\)''', re.I)
JS_PATH_RE = re.compile(r'''["'`]([^"'`\s<>]+\.(?:png|jpe?g|webp|gif|svg|avif|ico)(?:[?#][^"'`]*)?)["'`]''', re.I)
SKIP_PARTS = {".git", ".netlify", ".wrangler", "node_modules", "qa", "backups"}


def image_files(root: Path):
    for p in root.rglob("*"):
        if not p.is_file() or p.suffix.lower() not in EXTS:
            continue
        if any(part.lower() in SKIP_PARTS or part.lower().startswith("backup_") for part in p.relative_to(root).parts):
            continue
        yield p


def validate(p: Path):
    try:
        b = p.read_bytes()
        ext = p.suffix.lower()
        if not b:
            return False, "empty file"
        if ext == ".png":
            ok = b.startswith(b"\x89PNG\r\n\x1a\n") and len(b) >= 24 and b[12:16] == b"IHDR" and struct.unpack(">II", b[16:24]) > (0, 0)
            return ok, "PNG" if ok else "invalid PNG signature/header/dimensions"
        if ext in {".jpg", ".jpeg"}:
            ok = b.startswith(b"\xff\xd8\xff") and b.endswith(b"\xff\xd9")
            return ok, "JPEG" if ok else "invalid JPEG signature/end marker"
        if ext == ".webp":
            ok = len(b) >= 30 and b[:4] == b"RIFF" and b[8:12] == b"WEBP" and int.from_bytes(b[4:8], "little") + 8 <= len(b)
            return ok, "WebP" if ok else "invalid WebP RIFF header/length"
        if ext == ".gif":
            ok = b[:6] in (b"GIF87a", b"GIF89a") and len(b) >= 14 and b[-1:] == b";"
            return ok, "GIF" if ok else "invalid GIF signature/terminator"
        if ext == ".svg":
            ET.fromstring(b)
            return True, "SVG XML"
        if ext == ".ico":
            ok = len(b) >= 22 and b[:4] == b"\x00\x00\x01\x00"
            return ok, "ICO" if ok else "invalid ICO header"
        if ext == ".avif":
            ok = len(b) >= 16 and b[4:8] == b"ftyp" and b"avif" in b[8:32]
            return ok, "AVIF" if ok else "invalid AVIF container header"
        return False, "unsupported"
    except Exception as exc:
        return False, f"invalid: {exc}"


def extract(path: Path, text: str):
    ext = path.suffix.lower()
    found = []
    if ext in {".html", ".htm"}:
        for m in ATTR_RE.finditer(text):
            raw = m.group(1) or m.group(2)
            if m.group(2):
                for item in raw.split(","):
                    candidate = item.strip().split()[0]
                    if Path(urlsplit(candidate).path).suffix.lower() in EXTS:
                        found.append((candidate, text.count("\n", 0, m.start()) + 1))
                continue
            if Path(urlsplit(raw).path).suffix.lower() in EXTS:
                found.append((raw, text.count("\n", 0, m.start()) + 1))
    elif ext == ".css":
        for m in CSS_URL_RE.finditer(text):
            raw = m.group(1).strip()
            if Path(urlsplit(raw).path).suffix.lower() in EXTS:
                found.append((raw, text.count("\n", 0, m.start()) + 1))
    elif ext == ".js":
        for m in JS_PATH_RE.finditer(text):
            found.append((m.group(1), text.count("\n", 0, m.start()) + 1))
    return found


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("site", nargs="?", default=".", help="site root to scan (defaults to current directory)")
    ap.add_argument("--public", action="store_true", help="scan the Pages publish directory and resolve URLs from it")
    args = ap.parse_args()
    root = Path(args.site).resolve()
    site = root / "public" if args.public and (root / "public").is_dir() else root
    files = [p for p in site.rglob("*") if p.is_file() and p.suffix.lower() in {".html", ".htm", ".css", ".js"} and not any(x.lower() in SKIP_PARTS or x.lower().startswith("backup_") for x in p.relative_to(site).parts)]
    refs = []
    for src in files:
        try:
            for raw, line in extract(src, src.read_text(encoding="utf-8", errors="replace")):
                u = urlsplit(raw)
                if u.scheme or raw.startswith("//") or raw.startswith("data:"):
                    continue
                decoded = unquote(u.path).replace("\\", "/").lstrip("/")
                resolved = (site / decoded) if raw.startswith("/") else (src.parent / decoded)
                refs.append((src, line, raw, resolved.resolve()))
        except OSError as exc:
            print(f"READ ERROR {src.relative_to(site)}: {exc}")
    all_assets = list(image_files(site))
    case_map = defaultdict(list)
    for p in all_assets:
        case_map[p.relative_to(site).as_posix().casefold()].append(p)
    counts = Counter()
    used = set()
    missing = []
    invalid = []
    for src, line, raw, p in refs:
        counts["total"] += 1
        if not p.is_file():
            counts["missing"] += 1
            missing.append((src.relative_to(site).as_posix(), line, raw, p))
            continue
        counts["existing"] += 1
        used.add(p.resolve())
        ok, kind = validate(p)
        if not ok:
            counts["invalid"] += 1
            invalid.append((src.relative_to(site).as_posix(), line, raw, kind))
    dupe_refs = [(k, n) for k, n in Counter((str(p).casefold() for _, _, _, p in refs)).items() if n > 1]
    print(f"Site root: {site}")
    print(f"Scanned source files (HTML/CSS/JS): {len(files)}")
    print(f"Total local image references: {counts['total']}")
    print(f"Existing references: {counts['existing']}")
    print(f"Missing references: {counts['missing']}")
    print(f"Invalid referenced files: {counts['invalid']}")
    print(f"Repeated references to the same path: {sum(n-1 for _, n in dupe_refs)} across {len(dupe_refs)} paths")
    if missing:
        print("\nMISSING:")
        for src, line, raw, p in missing:
            rel = p.relative_to(site).as_posix() if p.is_relative_to(site) else str(p)
            candidates = case_map.get(rel.casefold(), [])
            hint = f"; case match: {candidates[0].relative_to(site).as_posix()}" if candidates else ""
            same_name = [x for x in all_assets if x.name.casefold() == Path(rel).name.casefold()]
            if not hint and same_name:
                hint = "; same filename elsewhere: " + ", ".join(x.relative_to(site).as_posix() for x in same_name[:4])
            print(f"  {src}:{line} -> {raw} [{rel}]{hint}")
    if invalid:
        print("\nINVALID:")
        for src, line, raw, kind in invalid:
            print(f"  {src}:{line} -> {raw} ({kind})")
    if dupe_refs:
        print("\nREPEATED PATHS:")
        for path, n in dupe_refs:
            print(f"  {n} refs: {path}")
    unreferenced = [p for p in all_assets if p.resolve() not in used]
    print(f"\nUnreferenced image assets: {len(unreferenced)} of {len(all_assets)}")
    for p in unreferenced:
        print(f"  {p.relative_to(site).as_posix()} ({p.stat().st_size} bytes)")
    hashes = defaultdict(list)
    for p in all_assets:
        try:
            hashes[hashlib.sha256(p.read_bytes()).hexdigest()].append(p)
        except OSError:
            pass
    duplicate_files = [items for items in hashes.values() if len(items) > 1]
    print(f"Byte-identical image asset groups: {len(duplicate_files)}")
    for items in duplicate_files:
        print("  " + " = ".join(p.relative_to(site).as_posix() for p in items))
    return 1 if missing or invalid else 0

if __name__ == "__main__":
    sys.exit(main())



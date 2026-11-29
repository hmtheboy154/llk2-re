#!/usr/bin/env python3
"""Generate compact OFL-1.1 web fonts for the llk2-imgui WebAssembly build.

Outputs:
  web/fonts/latin_vi.ttf     - Noto Sans Regular subset (full Latin + Vietnamese + UI symbols)
  web/fonts/cjk_subset.otf   - Source Han Sans subset covering all glyphs in locales/*.json
                               plus common Traditional/Simplified CJK characters for high scores
  web/fonts/OFL-LICENSE.txt  - SIL Open Font License 1.1 attribution notice
"""
from __future__ import annotations

import glob
import json
import os
import sys
from fontTools.ttLib import TTFont
from fontTools.subset import Options, Subsetter

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(REPO_ROOT, "web", "fonts")

LATIN_CANDIDATES = [
    "/usr/share/fonts/noto/NotoSans-Regular.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
    "/usr/share/fonts/TTF/DejaVuSans.ttf",
]

CJK_CANDIDATES = [
    "/usr/share/fonts/adobe-source-han-sans/SourceHanSansTW-Regular.otf",
    "/usr/share/fonts/adobe-source-han-sans/SourceHanSansCN-Regular.otf",
    "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
]


def find_first(paths: list[str]) -> str:
    for p in paths:
        if os.path.isfile(p):
            return p
    raise FileNotFoundError(f"None of these system fonts were found: {paths}")


def collect_locale_codepoints() -> set[int]:
    cps: set[int] = set()
    for jp in sorted(glob.glob(os.path.join(REPO_ROOT, "locales", "*.json"))):
        with open(jp, "r", encoding="utf-8") as f:
            data = json.load(f)
        for v in data.values():
            if isinstance(v, str):
                for ch in v:
                    cps.add(ord(ch))
    # Extra UI labels used in ImGui / WASM menus
    for extra in (
        "KAWAI連連看2 — Unofficial Remastered",
        "KAWAI连连看2 — 非官方重制版",
        "繁體中文 (zh-TW) 简体中文 (zh-CN) English Tiếng Việt",
        "GeneralUser-GS.sf2 Builtin-GM-Fallback.sf2",
        "→←↑↓×≤≥·•…—–「」『』【】（）〔〕《》、。，：；！？",
    ):
        for ch in extra:
            cps.add(ord(ch))
    return cps


def collect_common_cjk_codepoints() -> set[int]:
    """Collect GB2312 Level-1 (~3,755 SC) + Big5 Level-1 (~5,401 TC) chars for player names."""
    cps: set[int] = set()
    # GB2312 Level-1 hanzi: rows 0xB0..0xD7, cols 0xA1..0xFE
    for b1 in range(0xB0, 0xD8):
        for b2 in range(0xA1, 0xFF):
            try:
                ch = bytes([b1, b2]).decode("gb2312")
                if len(ch) == 1:
                    cps.add(ord(ch))
            except UnicodeDecodeError:
                pass
    # Big5 frequently-used hanzi: 0xA440..0xC67E
    for b1 in range(0xA4, 0xC7):
        for b2 in list(range(0x40, 0x7F)) + list(range(0xA1, 0xFF)):
            if b1 == 0xC6 and b2 > 0x7E:
                continue
            try:
                ch = bytes([b1, b2]).decode("big5")
                if len(ch) == 1:
                    cps.add(ord(ch))
            except UnicodeDecodeError:
                pass
    # CJK symbols & fullwidth punctuation
    for cp in range(0x3000, 0x3040):
        cps.add(cp)
    for cp in range(0xFF01, 0xFF60):
        cps.add(cp)
    return cps


def subset_font(src_path: str, dst_path: str, unicodes: set[int], font_number: int = 0) -> int:
    font = TTFont(src_path, fontNumber=font_number)
    cmap = font.getBestCmap() or {}
    present = sorted(cp for cp in unicodes if cp in cmap)
    opts = Options()
    opts.layout_features = ["kern", "mark", "mkmk", "ccmp"]
    opts.hinting = True
    opts.desubroutinize = False
    opts.notdef_outline = True
    subsetter = Subsetter(options=opts)
    subsetter.populate(unicodes=present)
    subsetter.subset(font)
    font.save(dst_path)
    font.close()
    return len(present)


def main() -> int:
    os.makedirs(OUT_DIR, exist_ok=True)
    locale_cps = collect_locale_codepoints()

    latin_src = find_first(LATIN_CANDIDATES)
    latin_cps: set[int] = set()
    for start, end in (
        (0x0020, 0x007E),
        (0x00A0, 0x024F),
        (0x1E00, 0x1EFF),  # Full Vietnamese diacritics
        (0x2000, 0x206F),  # Punctuation
        (0x2190, 0x21FF),  # Arrows
        (0x2500, 0x25FF),  # Box/geometric
        (0x2600, 0x26FF),  # Misc symbols
    ):
        latin_cps.update(range(start, end + 1))
    latin_cps.update(cp for cp in locale_cps if cp < 0x2E80)

    latin_dst = os.path.join(OUT_DIR, "latin_vi.ttf")
    latin_cnt = subset_font(latin_src, latin_dst, latin_cps)
    print(f"[fonts] {latin_dst}: {latin_cnt} glyphs, {os.path.getsize(latin_dst) / 1024:.1f} KiB (from {os.path.basename(latin_src)})")

    cjk_src = find_first(CJK_CANDIDATES)
    cjk_cps = collect_common_cjk_codepoints()
    cjk_cps.update(cp for cp in locale_cps if cp >= 0x2E80)
    # Remove codepoints already covered cleanly by latin_vi.ttf
    latin_font = TTFont(latin_dst)
    latin_covered = set((latin_font.getBestCmap() or {}).keys())
    latin_font.close()
    cjk_cps -= latin_covered

    # Verify 100% locale coverage across latin + cjk
    cjk_check = TTFont(cjk_src, fontNumber=0)
    cjk_avail = set((cjk_check.getBestCmap() or {}).keys())
    cjk_check.close()
    missing = [chr(cp) for cp in sorted(locale_cps) if cp >= 0x20 and cp not in latin_covered and cp not in cjk_avail]
    if missing:
        print(f"[fonts] WARNING: {len(missing)} locale glyphs missing in {os.path.basename(cjk_src)}: {''.join(missing[:30])}")
        # Fallback to SourceHanSansCN if TW missed any SC glyphs (or vice versa)
        alt = "/usr/share/fonts/adobe-source-han-sans/SourceHanSansCN-Regular.otf"
        if cjk_src != alt and os.path.isfile(alt):
            alt_font = TTFont(alt)
            alt_avail = set((alt_font.getBestCmap() or {}).keys())
            alt_font.close()
            alt_missing = [chr(cp) for cp in sorted(locale_cps) if cp >= 0x20 and cp not in latin_covered and cp not in alt_avail]
            if len(alt_missing) < len(missing):
                print(f"[fonts] Switching to {os.path.basename(alt)} ({len(alt_missing)} missing instead of {len(missing)})")
                cjk_src = alt

    cjk_dst = os.path.join(OUT_DIR, "cjk_subset.otf")
    cjk_cnt = subset_font(cjk_src, cjk_dst, cjk_cps)
    print(f"[fonts] {cjk_dst}: {cjk_cnt} glyphs, {os.path.getsize(cjk_dst) / 1024:.1f} KiB (from {os.path.basename(cjk_src)})")

    lic_path = os.path.join(OUT_DIR, "OFL-LICENSE.txt")
    with open(lic_path, "w", encoding="utf-8") as f:
        f.write(
            "Web font subsets bundled for llk2-imgui WebAssembly UI rendering:\n"
            "- latin_vi.ttf: Subset of Noto Sans Regular (Copyright Google LLC, SIL Open Font License 1.1)\n"
            "- cjk_subset.otf: Subset of Source Han Sans Regular (Copyright Adobe, SIL Open Font License 1.1)\n\n"
            "Both fonts are licensed under the SIL Open Font License, Version 1.1 (OFL-1.1):\n"
            "https://openfontlicense.org/\n"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())

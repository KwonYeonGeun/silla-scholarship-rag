#!/usr/bin/env python3
"""Build Hangul (.hwpx) and Word (.docx) copies of docs/final-report.md.

Produces native Hangul tables/headings/images (not a half-converted Word dump).
"""

from __future__ import annotations

import re
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from hwpx import HwpxDocument

ROOT = Path(__file__).resolve().parents[1]
MD = ROOT / "docs" / "final-report.md"
OUT_HWPX = ROOT / "docs" / "신라대-RAG-기말보고서.hwpx"
OUT_DOCX = ROOT / "docs" / "신라대-RAG-기말보고서.docx"
ART = Path("/opt/cursor/artifacts")

IMG_RE = re.compile(r"^!\[([^\]]*)\]\(([^)]+)\)$")
SEP_RE = re.compile(r"^\|\s*:?-{3,}")


def clean_inline(text: str) -> str:
    text = re.sub(r"\*\*(.*?)\*\*", r"\1", text)
    text = re.sub(r"`([^`]+)`", r"\1", text)
    return text.strip()


def parse_blocks(text: str) -> list[tuple]:
    """Parse markdown into typed blocks: title/h1/h2/p/caption/img/table."""
    lines = text.splitlines()
    blocks: list[tuple] = []
    i = 0
    while i < len(lines):
        raw = lines[i].rstrip()
        line = raw.strip()
        if not line or line == "---":
            i += 1
            continue

        img = IMG_RE.match(line)
        if img:
            blocks.append(("img", img.group(2).strip(), img.group(1).strip()))
            i += 1
            continue

        if line.startswith("|"):
            rows: list[list[str]] = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                row_line = lines[i].strip()
                i += 1
                if SEP_RE.match(row_line):
                    continue
                cells = [clean_inline(c) for c in row_line.strip("|").split("|")]
                rows.append(cells)
            if rows:
                width = max(len(r) for r in rows)
                rows = [r + [""] * (width - len(r)) for r in rows]
                blocks.append(("table", rows))
            continue

        if line.startswith("# "):
            blocks.append(("title", clean_inline(line[2:])))
        elif line.startswith("## "):
            blocks.append(("h1", clean_inline(line[3:])))
        elif line.startswith("### "):
            blocks.append(("h2", clean_inline(line[4:])))
        elif line.startswith("- "):
            blocks.append(("p", "• " + clean_inline(line[2:])))
        elif line.startswith("*") and line.endswith("*") and not line.startswith("**"):
            blocks.append(("caption", clean_inline(line.strip("*"))))
        elif re.match(r"^\d+\. ", line):
            blocks.append(("p", clean_inline(line)))
        else:
            cleaned = clean_inline(line)
            if cleaned:
                blocks.append(("p", cleaned))
        i += 1
    return blocks


def resolve_image(rel: str) -> Path | None:
    path = (MD.parent / rel).resolve()
    return path if path.is_file() else None


def build_hwpx(blocks: list[tuple], path: Path) -> None:
    doc = HwpxDocument.new()

    for block in blocks:
        kind = block[0]
        if kind == "title":
            doc.add_heading(block[1], level=1)
        elif kind == "h1":
            doc.add_heading(block[1], level=1)
        elif kind == "h2":
            doc.add_heading(block[1], level=2)
        elif kind == "p":
            doc.add_paragraph(block[1])
        elif kind == "caption":
            doc.add_paragraph(block[1])
        elif kind == "img":
            rel, caption = block[1], block[2]
            img_path = resolve_image(rel)
            if not img_path:
                doc.add_paragraph(f"[이미지 없음: {rel}]")
            else:
                data = img_path.read_bytes()
                fmt = img_path.suffix.lstrip(".").lower() or "png"
                doc.add_picture(data, fmt, width_mm=148.0, alignment="CENTER")
            if caption:
                doc.add_paragraph(caption)
        elif kind == "table":
            rows: list[list[str]] = block[1]
            n_rows = len(rows)
            n_cols = len(rows[0])
            table = doc.add_table(
                rows=n_rows,
                cols=n_cols,
                treat_as_char=False,
                header_rows=1,
            )
            # ~15cm usable width in HWPX units (1mm ≈ 7200/10? library uses internal).
            # equalize columns for readability
            try:
                table.equalize_column_widths()
            except Exception:
                pass
            for r, row in enumerate(rows):
                for c, cell_text in enumerate(row):
                    table.set_cell_text(r, c, cell_text)

    path.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(path))


def _set_run_font(run, name: str = "맑은 고딕", size_pt: float | None = None, bold=False):
    run.font.name = name
    run._element.rPr.rFonts.set(qn("w:eastAsia"), name)
    if size_pt is not None:
        run.font.size = Pt(size_pt)
    run.bold = bold


def build_docx(blocks: list[tuple], path: Path) -> None:
    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = "맑은 고딕"
    style.font.size = Pt(11)
    style._element.rPr.rFonts.set(qn("w:eastAsia"), "맑은 고딕")

    for block in blocks:
        kind = block[0]
        if kind == "title":
            p = doc.add_heading(block[1], level=0)
            for run in p.runs:
                _set_run_font(run, size_pt=18, bold=True)
        elif kind == "h1":
            p = doc.add_heading(block[1], level=1)
            for run in p.runs:
                _set_run_font(run, size_pt=14, bold=True)
        elif kind == "h2":
            p = doc.add_heading(block[1], level=2)
            for run in p.runs:
                _set_run_font(run, size_pt=12, bold=True)
        elif kind == "p":
            p = doc.add_paragraph(block[1])
            for run in p.runs:
                _set_run_font(run, size_pt=11)
        elif kind == "caption":
            p = doc.add_paragraph(block[1])
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            for run in p.runs:
                _set_run_font(run, size_pt=9)
                run.italic = True
                run.font.color.rgb = RGBColor(0x55, 0x55, 0x55)
        elif kind == "img":
            rel, caption = block[1], block[2]
            img_path = resolve_image(rel)
            if not img_path:
                doc.add_paragraph(f"[이미지 없음: {rel}]")
            else:
                p = doc.add_paragraph()
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                run = p.add_run()
                run.add_picture(str(img_path), width=Cm(14.5))
            if caption:
                cap = doc.add_paragraph(caption)
                cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
                for run in cap.runs:
                    _set_run_font(run, size_pt=9)
                    run.italic = True
        elif kind == "table":
            rows: list[list[str]] = block[1]
            table = doc.add_table(rows=len(rows), cols=len(rows[0]))
            table.style = "Table Grid"
            for r, row in enumerate(rows):
                for c, cell_text in enumerate(row):
                    cell = table.cell(r, c)
                    cell.text = cell_text
                    for paragraph in cell.paragraphs:
                        for run in paragraph.runs:
                            _set_run_font(run, size_pt=10, bold=(r == 0))
            doc.add_paragraph("")

    path.parent.mkdir(parents=True, exist_ok=True)
    doc.save(path)


def inject_access_password(blocks: list[tuple]) -> list[tuple]:
    """Put unlock password into submission builds only (from gitignored local file)."""
    secret_path = ROOT / "docs" / ".access-password"
    if not secret_path.is_file():
        return blocks
    secret = secret_path.read_text(encoding="utf-8").strip()
    if not secret:
        return blocks
    out: list[tuple] = []
    for block in blocks:
        if (
            block[0] == "p"
            and "접속 비밀번호" in block[1]
            and "제출용" in block[1]
        ):
            out.append(("p", f"• 접속 비밀번호: {secret}"))
        else:
            out.append(block)
    return out


def main() -> None:
    blocks = inject_access_password(parse_blocks(MD.read_text(encoding="utf-8")))
    build_hwpx(blocks, OUT_HWPX)
    build_docx(blocks, OUT_DOCX)
    if ART.exists():
        ART.mkdir(parents=True, exist_ok=True)
        payload_hwpx = OUT_HWPX.read_bytes()
        payload_docx = OUT_DOCX.read_bytes()
        (ART / "download-final-report.hwpx").write_bytes(payload_hwpx)
        (ART / "download-final-report.docx").write_bytes(payload_docx)
        (ART / "download-silla-rag-final-report.hwpx").write_bytes(payload_hwpx)
        (ART / "download-silla-rag-final-report.docx").write_bytes(payload_docx)
        (ART / "download-final-report.md").write_text(
            MD.read_text(encoding="utf-8"), encoding="utf-8"
        )
    print(f"wrote {OUT_HWPX} ({OUT_HWPX.stat().st_size} bytes)")
    print(f"wrote {OUT_DOCX} ({OUT_DOCX.stat().st_size} bytes)")


if __name__ == "__main__":
    main()

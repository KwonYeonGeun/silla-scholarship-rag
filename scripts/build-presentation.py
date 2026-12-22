#!/usr/bin/env python3
"""Rebuild docs/silla-rag-final-presentation.pptx from /opt/cursor/artifacts/ppt2026-*.png when available."""

from pathlib import Path
from shutil import copy2

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "silla-rag-final-presentation.pptx"
ART = Path("/opt/cursor/artifacts")

TEAL = RGBColor(0x0F, 0x76, 0x6E)
DARK = RGBColor(0x11, 0x18, 0x27)
MUTED = RGBColor(0x4B, 0x55, 0x63)
LIGHT = RGBColor(0xF3, 0xF4, 0xF6)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)


def picture_fit(slide, path, left, top, max_w, max_h):
    im = Image.open(path)
    iw, ih = im.size
    max_w_e, max_h_e = Inches(max_w), Inches(max_h)
    scale = min(max_w_e / iw, max_h_e / ih)
    w, h = int(iw * scale), int(ih * scale)
    slide.shapes.add_picture(
        str(path),
        Inches(left) + (max_w_e - w) // 2,
        Inches(top) + (max_h_e - h) // 2,
        width=w,
        height=h,
    )


def main() -> None:
    shots = {
        "home": ART / "ppt2026-home.png",
        "chat": ART / "ppt2026-chat-answer.png",
        "follow": ART / "ppt2026-followups.png",
        "admin": ART / "ppt2026-admin-presets.png",
        "docs": ART / "ppt2026-admin-docs.png",
        "lab": ART / "ppt2026-lab.png",
    }
    missing = [k for k, p in shots.items() if not p.exists()]
    if missing:
        raise SystemExit(f"missing screenshots: {', '.join(missing)}")

    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank = prs.slide_layouts[6]

    slide = prs.slides.add_slide(blank)
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    bg.fill.solid()
    bg.fill.fore_color.rgb = RGBColor(0x0B, 0x3D, 0x3A)
    bg.line.fill.background()
    box = slide.shapes.add_textbox(Inches(0.7), Inches(2.0), Inches(7.5), Inches(3))
    tf = box.text_frame
    p = tf.paragraphs[0]
    run = p.add_run()
    run.text = "신라대학교 RAG"
    run.font.size = Pt(36)
    run.font.bold = True
    run.font.color.rgb = WHITE
    p = tf.add_paragraph()
    run = p.add_run()
    run.text = "실제 화면 · 공개 학과 포함 · GPT 예제/관례 vs 신라대 맞춤"
    run.font.size = Pt(16)
    run.font.color.rgb = RGBColor(0xCC, 0xFB, 0xF1)
    picture_fit(slide, shots["home"], 8.2, 1.5, 4.7, 4.5)

    for title, img in [
        ("홈", shots["home"]),
        ("답변", shots["chat"]),
        ("다음 질문", shots["follow"]),
        ("관리자 프리셋", shots["admin"]),
        ("문서 관리", shots["docs"]),
        ("학습실", shots["lab"]),
    ]:
        slide = prs.slides.add_slide(blank)
        bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, Inches(1.0))
        bar.fill.solid()
        bar.fill.fore_color.rgb = LIGHT
        bar.line.fill.background()
        tb = slide.shapes.add_textbox(Inches(0.5), Inches(0.25), Inches(12), Inches(0.6))
        p = tb.text_frame.paragraphs[0]
        run = p.add_run()
        run.text = f"실제 화면 · {title}"
        run.font.size = Pt(24)
        run.font.bold = True
        run.font.color.rgb = DARK
        picture_fit(slide, img, 0.45, 1.15, 12.4, 5.7)

    # 느낀점
    slide = prs.slides.add_slide(blank)
    bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, Inches(1.0))
    bar.fill.solid()
    bar.fill.fore_color.rgb = LIGHT
    bar.line.fill.background()
    tb = slide.shapes.add_textbox(Inches(0.5), Inches(0.25), Inches(12), Inches(0.6))
    p = tb.text_frame.paragraphs[0]
    run = p.add_run()
    run.text = "느낀점"
    run.font.size = Pt(24)
    run.font.bold = True
    run.font.color.rgb = DARK

    points = [
        ("데이터 판단이 곧 품질", "무엇을 넣고 빼는지가 모델 크기보다 검색 품질을 좌우했다."),
        ("숫자는 같아도 안내 폭은 다름", "Top-1은 비슷했지만 맞춤 Top-K는 근거·문맥이 더 넓었다."),
        ("다음 질문이 대화를 만듦", "답 뒤 칩으로 RAG가 일회성 Q&A를 넘어 이어지는 안내가 됐다."),
        ("한계도 명확히 배움", "이미지 공지·로그인 영역·LLM HTTPS 제약은 공개 자료만의 벽이었다."),
    ]
    y = 1.3
    for title, body in points:
        card = slide.shapes.add_shape(
            MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.55), Inches(y), Inches(12.2), Inches(1.25)
        )
        card.fill.solid()
        card.fill.fore_color.rgb = WHITE
        card.line.color.rgb = RGBColor(0xD1, 0xD5, 0xDB)
        title_box = slide.shapes.add_textbox(Inches(0.85), Inches(y + 0.18), Inches(11.6), Inches(0.4))
        tp = title_box.text_frame.paragraphs[0]
        tr = tp.add_run()
        tr.text = title
        tr.font.size = Pt(18)
        tr.font.bold = True
        tr.font.color.rgb = TEAL
        body_box = slide.shapes.add_textbox(Inches(0.85), Inches(y + 0.58), Inches(11.6), Inches(0.45))
        bp = body_box.text_frame.paragraphs[0]
        br = bp.add_run()
        br.text = body
        br.font.size = Pt(15)
        br.font.color.rgb = MUTED
        y += 1.4

    # 정리
    slide = prs.slides.add_slide(blank)
    bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, prs.slide_width, prs.slide_height)
    bg.fill.solid()
    bg.fill.fore_color.rgb = RGBColor(0x0B, 0x3D, 0x3A)
    bg.line.fill.background()
    box = slide.shapes.add_textbox(Inches(0.8), Inches(2.4), Inches(11.5), Inches(2.5))
    tf = box.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "정리 · Q&A"
    run.font.size = Pt(36)
    run.font.bold = True
    run.font.color.rgb = WHITE
    p = tf.add_paragraph()
    p.alignment = PP_ALIGN.CENTER
    run = p.add_run()
    run.text = "공개 자료 · 설정 비교 · 다음 질문 · 느낀점까지"
    run.font.size = Pt(18)
    run.font.color.rgb = RGBColor(0xCC, 0xFB, 0xF1)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    prs.save(OUT)
    copy2(OUT, ART / "download-silla-rag-ppt-with-screens.pptx")
    copy2(OUT, ART / "download-silla-rag-final-ppt.pptx")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()

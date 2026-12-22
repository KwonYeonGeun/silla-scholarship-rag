"""
1단계 (Offline) Indexing 파이프라인 — 신라대학교 장학공지 RAG 학습 과제 참고 코드

(1) Load      : DocumentLoader로 신라대 장학공지 게시판(pCode=scnotice) 수집
(2) Split     : RecursiveCharacterTextSplitter로 작은 Chunk 분할
(3) Embedding : 한국어 임베딩 모델(jhgan/ko-sroberta-multitask)로 벡터화
(4) Store     : FAISS Vector Store에 저장 (온라인 2단계에서 로드)
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Iterator

import requests
from bs4 import BeautifulSoup
from langchain_community.vectorstores import FAISS
from langchain_core.document_loaders import BaseLoader
from langchain_core.documents import Document
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter

SILLA_ORIGIN = "https://www.silla.ac.kr"
LIST_URL = f"{SILLA_ORIGIN}/ko/index.php?pCode=scnotice"
VECTOR_DIR = Path(__file__).resolve().parent / "faiss_index"
RAW_JSON_PATH = Path(__file__).resolve().parent.parent / "data" / "raw-notices.json"


class SillaNoticeLoader(BaseLoader):
    """신라대학교 장학공지 전용 Custom DocumentLoader"""

    def __init__(self, pages: int = 2, max_docs: int = 30) -> None:
        self.pages = pages
        self.max_docs = max_docs

    def lazy_load(self) -> Iterator[Document]:
        if RAW_JSON_PATH.exists():
            # 이미 수집된 오프라인 JSON이 있으면 재사용
            items = json.loads(RAW_JSON_PATH.read_text(encoding="utf-8"))
            for item in items[: self.max_docs]:
                yield Document(
                    page_content=item["pageContent"],
                    metadata=item["metadata"],
                )
            return

        seen_idx: list[str] = []
        headers = {"User-Agent": "Mozilla/5.0"}

        for pg in range(1, self.pages + 1):
            resp = requests.get(f"{LIST_URL}&pg={pg}", headers=headers, timeout=15)
            resp.raise_for_status()
            soup = BeautifulSoup(resp.text, "html.parser")
            for a in soup.select(".board-li-wrap .ptitle a[href*='mode=view']"):
                match = re.search(r"idx=(\d+)", a.get("href", ""))
                if match and match.group(1) not in seen_idx:
                    seen_idx.append(match.group(1))
                    if len(seen_idx) >= self.max_docs:
                        break

        for idx in seen_idx:
            url = f"{LIST_URL}&mode=view&idx={idx}"
            resp = requests.get(url, headers=headers, timeout=15)
            resp.raise_for_status()
            soup = BeautifulSoup(resp.text, "html.parser")
            title_el = soup.select_one(".board-view-title h4")
            body_el = soup.select_one("#boardContents")
            title = title_el.get_text(" ", strip=True) if title_el else f"공지 {idx}"
            body = body_el.get_text("\n", strip=True) if body_el else title
            yield Document(
                page_content=f"[{title}]\n{body}",
                metadata={"idx": idx, "title": title, "url": url},
            )


def run_indexing() -> None:
    print("(1) Load: 신라대학교 장학공지 문서 로딩 중...")
    loader = SillaNoticeLoader(pages=2, max_docs=30)
    docs = loader.load()
    print(f"    -> {len(docs)}건 로딩 완료")

    print("(2) Split: RecursiveCharacterTextSplitter로 청크 분할 중...")
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=450,
        chunk_overlap=90,
        separators=["\n\n", "\n", ". ", " ", ""],
    )
    chunks = splitter.split_documents(docs)
    print(f"    -> {len(chunks)}개 청크 생성 완료")

    print("(3) Embedding: 한국어 임베딩 모델 로딩 중...")
    embeddings = HuggingFaceEmbeddings(model_name="jhgan/ko-sroberta-multitask")

    print(f"(4) Store: FAISS Vector DB 저장 -> {VECTOR_DIR}")
    vector_store = FAISS.from_documents(chunks, embeddings)
    vector_store.save_local(str(VECTOR_DIR))
    print("1단계 Indexing 완료!")


if __name__ == "__main__":
    run_indexing()

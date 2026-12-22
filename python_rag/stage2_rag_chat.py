"""
2단계 (Online) Retrieval and Generation 파이프라인 — 신라대학교 장학공지 RAG 챗봇

(1) Retrieve : FAISS Vector Store에서 질문과 유사한 Top-K 청크 추출
(2) Generate : (question + retrieved data)를 학교 LLM 서버로 전송해 답변 생성

Bearer 토큰(LLM_API_KEY)은 HTTPS 주소에서만 붙입니다.
기본 교내/교외 주소가 HTTP이면 토큰 없이 호출하거나,
LLM_CAMPUS_BASE_URL / LLM_EXTERNAL_BASE_URL 에 https:// 를 넣으세요.
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
from urllib.parse import urlparse

from langchain_community.vectorstores import FAISS
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnablePassthrough
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_openai import ChatOpenAI

VECTOR_DIR = Path(__file__).resolve().parent / "faiss_index"

def resolve_endpoint(env_name: str) -> str:
    env_key = (
        "LLM_CAMPUS_BASE_URL" if env_name == "campus" else "LLM_EXTERNAL_BASE_URL"
    )
    from_env = (os.getenv(env_key) or "").strip()
    if not from_env:
        raise SystemExit(
            f"{env_key} 환경변수가 필요합니다. 학교 LLM의 https:// 주소를 설정하세요."
        )
    parsed = urlparse(from_env if "://" in from_env else f"https://{from_env}")
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise SystemExit(f"{env_key} 값이 올바른 URL이 아닙니다: {from_env}")
    base = f"{parsed.scheme}://{parsed.netloc}"
    return base if base.endswith("/v1") else f"{base.rstrip('/')}/v1"


def is_https(url: str) -> bool:
    try:
        return urlparse(url).scheme == "https"
    except Exception:
        return False


def format_docs(docs) -> str:
    parts = []
    for i, doc in enumerate(docs, start=1):
        title = doc.metadata.get("title", "제목 없음")
        url = doc.metadata.get("url", "")
        parts.append(f"[근거 {i}] {title} ({url})\n{doc.page_content}")
    return "\n\n---\n\n".join(parts)


def main() -> None:
    parser = argparse.ArgumentParser(description="신라대 장학공지 RAG 2단계 CLI")
    parser.add_argument(
        "--env",
        choices=["campus", "external"],
        default="external",
        help="LLM 서버 위치 (campus / external; HTTPS URL은 환경변수로 지정)",
    )
    parser.add_argument(
        "--model",
        default=os.getenv("LLM_MODEL", "Qwen3.8-27B"),
        help="학교 LLM 서버에 로드된 모델 이름",
    )
    parser.add_argument("--k", type=int, default=4, help="검색할 청크 개수 (Top-K)")
    args = parser.parse_args()

    if not VECTOR_DIR.exists():
        raise FileNotFoundError(
            f"Vector DB({VECTOR_DIR})가 없습니다. 먼저 `python stage1_indexing.py`를 실행하세요."
        )

    embeddings = HuggingFaceEmbeddings(model_name="jhgan/ko-sroberta-multitask")
    vector_store = FAISS.load_local(
        str(VECTOR_DIR),
        embeddings,
        allow_dangerous_deserialization=True,
    )

    retriever = vector_store.as_retriever(search_kwargs={"k": args.k})

    prompt = ChatPromptTemplate.from_messages(
        [
            (
                "system",
                "당신은 신라대학교 장학공지 안내 AI입니다. 제공된 [검색 근거]만을 바탕으로 "
                "신청 자격, 장학 금액, 신청 기간, 제출 방법, 문의처를 정확히 답변하세요.",
            ),
            (
                "human",
                "[검색 근거]\n{context}\n\n[질문]\n{question}",
            ),
        ]
    )

    base_url = resolve_endpoint(args.env)
    token = (os.getenv("LLM_API_KEY") or "").strip()
    # Never send the bearer token over cleartext HTTP.
    api_key = token if (token and is_https(base_url)) else "not-needed"
    if token and not is_https(base_url):
        print(
            "경고: LLM 주소가 HTTP라 LLM_API_KEY를 보내지 않습니다. "
            "HTTPS URL(LLM_CAMPUS_BASE_URL / LLM_EXTERNAL_BASE_URL)을 쓰세요."
        )

    llm = ChatOpenAI(
        base_url=base_url,
        api_key=api_key,
        model=args.model,
        temperature=0.2,
    )

    rag_chain = (
        {"context": retriever | format_docs, "question": RunnablePassthrough()}
        | prompt
        | llm
        | StrOutputParser()
    )

    print(f"연결 대상 LLM: {base_url} (model={args.model})")
    print("질문을 입력하세요 (종료: exit)\n")

    while True:
        question = input("질문 > ").strip()
        if not question or question.lower() in {"exit", "quit"}:
            break
        answer = rag_chain.invoke(question)
        print(f"\n[답변]\n{answer}\n")


if __name__ == "__main__":
    main()

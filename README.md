# 신라대학교 RAG 학습 과제 (ChatGPT 스타일 웹 앱 + 2단계 파이프라인)

신라대학교 장학공지와 학교 안내를 색인하고, **2단계 RAG (Indexing → Retrieval & Generation)** 로 신라대 질문에 답하는 ChatGPT 스타일 웹 앱입니다. 장학 공지는 `https://www.silla.ac.kr/ko/index.php?pCode=scnotice` 에서 수집한 실제 게시물이고, 주소·이념·단과대학·찾아오는 길·생활관은 학교 홈페이지에서 확인한 안내입니다. 관리자 페이지에서 문서를 더 넣을 수 있습니다.

기말 보고서는 `docs/final-report.md` 이며, 한글 파일은 `python3 scripts/build-report-hangul.py` 로 `.hwpx`(한글) / `.docx` 를 생성합니다. 발표 시나리오는 `docs/presentation-scenario.md`, 슬라이드는 `python3 scripts/build-presentation.py` 입니다(바이너리는 저장소에 커밋하지 않음). 실제 실행 화면은 보고서 2.4절과 `docs/screens/`에 있습니다.


## 실제 실행 화면

현재 앱을 실행해 캡처한 화면입니다.

![홈 화면](docs/screens/01-home.png)

![주소·전화 답변](docs/screens/02-chat-answer.png)

![다음 질문과 검색 근거](docs/screens/03-followups.png)

![관리자 검색 설정](docs/screens/04-admin-presets.png)

![RAG 학습실 검색](docs/screens/05-lab.png)

![관리자 문서 목록](docs/screens/06-admin-docs.png)

## 관리자 페이지

`/admin`에서 채팅에 적용되는 RAG 설정을 고르고, 지식 문서를 추가·수정·삭제합니다. 각 항목은 두 가지입니다.

| 항목 | OpenAI GPT 예제/관례 | 신라대 맞춤 |
| --- | --- | --- |
| Top-K | **4** | 신라대 안내에 맞춘 **6** |
| 청크 크기 | **1000자 / 겹침 200자** | 한국어 공지에 맞춘 **450자 / 겹침 90자** |
| 청크 순서 | **유사도 높은 순** | Lost in the Middle을 반영한 **앞·뒤 우선 재배치** |

답변 아래에는 다음에 물어볼 질문과 할 수 있는 행동(근거 원문 열기 등)을 예측해 보여 줍니다.

청크 크기를 바꾸거나 문서를 저장·삭제하면 전체 문서를 다시 나누고 임베딩합니다. 설정과 문서는 앱 데이터베이스에 저장됩니다. 이 환경에서는 `DATABASE_URL`이 없으면 로컬 PGlite(`data/pglite`)를 사용합니다.

관리자 페이지의 **최신 글 가져오기**는 마지막 수집일부터 버튼을 누른 날(서울)까지 학교 게시판의 새 글만 가져와 그 글만 색인에 더합니다. 한 번에 다 가져오지 못하면 같은 버튼을 다시 누르면 이어서 받습니다.

데이터 범위는 **최근 약 3년(2023-11~현재)** 의 일반·학사·장학·행사 공지를 중심으로 두고, 입찰처럼 오래 남는 자료는 **2016년**까지 포함합니다. 여기에 **공개 단과대학·학과 홈페이지**(`*.silla.ac.kr`) 안내 페이지도 색인합니다. 공개 게시판 수집은 `npx tsx scripts/crawl-decade.ts`, 학과 홈 수집은 `npx tsx scripts/crawl-departments.ts` 입니다. 학교 사이트에 실제로 열려 있는 공개 글만 넣습니다. Q&A·자유게시판·분실물 등 개인 게시판과 **신라넷 성적·학적 등 개인정보**는 넣지 않습니다. 많은 공지 본문은 이미지라서 제목과 첨부파일 이름만 검색됩니다.

## 주요 기능

1. **ChatGPT 스타일 장학 상담 인터페이스**
   - 좌측 대화 기록 사이드바(새 대화 생성·전환·삭제, 브라우저 `localStorage` 저장)
   - 실제 수집된 신라대학교 장학공지 기반 추천 질문 카드
   - 모든 AI 답변 하단에 **다음에 물어볼 질문·행동 예측**과 **2단계 RAG 실행 근거(검색된 Top-K 청크 + 유사도 점수 + 원문 링크 + LLM에 전달된 최종 프롬프트)** 실시간 공개
2. **신라대 학교 LLM 서버 연동 + 오프라인 폴백**
   - **교내 LLM 서버**: `LLM_CAMPUS_BASE_URL` (HTTPS 권장)
   - **교외 LLM 서버**: `LLM_EXTERNAL_BASE_URL` (HTTPS 권장)
   - 인증: `Authorization: Bearer <LLM_API_KEY>` (서버 기본 모델 `Qwen3.8-27B`)
   - OpenAI 호환 API(`/v1/chat/completions`, `/v1/models`) 및 Ollama API(`/api/chat`, `/api/tags`) 자동 지원
   - 학교 LLM 서버에 접속할 수 없는 환경(방화벽/오프라인 등)에서는 검색된 실제 장학공지 청크를 바탕으로 답변을 정리하는 **로컬 RAG 근거 합성 모드**로 자동 폴백
3. **RAG 2단계 파이프라인 학습실 (`RAG 학습실` 탭)**
   - 1단계/2단계 전체 구조 및 색인 통계 확인
   - **Split 시뮬레이터**: `chunkSize`와 `chunkOverlap` 슬라이더를 조절하며 실제 장학공지 분할 결과를 실시간 확인
   - **Vector DB 검색 테스트**: 질의 토큰, 코사인 유사도, 키워드 점수, 256차원 벡터 미리보기 확인
   - **수집된 신라대 장학공지 원문 목록** 필터링 및 원클릭 질문

## RAG 2단계 구현 매핑

### 1단계: Indexing (Offline에서 미리 적용)

| 단계 | 역할 | 구현 파일 |
| --- | --- | --- |
| **(1) Load** | 신라대학교 장학공지 게시판 크롤링 (`SillaNoticeDocumentLoader`) | `src/lib/rag/loader.ts` |
| **(2) Split** | 긴 공지를 작은 청크로 분할 (`RecursiveCharacterTextSplitter`) | `src/lib/rag/splitter.ts` |
| **(3) Embedding** | 한국어 형태소·n-gram + IDF 기반 256차원 밀집 벡터 변환 | `src/lib/rag/embeddings.ts` |
| **(4) Store** | 문서를 데이터베이스에 저장하고 청크 벡터를 다시 만듦 | `src/lib/rag/catalog.ts`, `migrations/001_rag.sql` |
| **Offline CLI** | 1단계 전체 파이프라인 일괄 실행 스크립트 | `scripts/index-notices.ts` (`npm run index`) |

### 2단계: Retrieval and Generation (Online 실시간 실행)

| 단계 | 역할 | 구현 파일 |
| --- | --- | --- |
| **(1) Retrieve** | 사용자 질문 벡터화 → Vector DB 코사인 유사도 Top-K 추출 | `src/lib/rag/retriever.ts`, `src/app/api/retrieve/route.ts` |
| **(2) Generate** | `(Question + Retrieved Data)` 프롬프트 구성 → 학교 LLM/폴백 응답 생성 | `src/lib/rag/generator.ts`, `src/app/api/chat/route.ts` |

## 로컬 실행 방법

### 1. 의존성 설치

```bash
npm install
```

### 2. (선택) 1단계 Offline Indexing 다시 실행하기

저장소에는 이미 최신 신라대학교 장학공지가 색인된 `data/vector-store.json`이 포함되어 있습니다. 번들 코퍼스는 `data/silla-decade.jsonl`이며, 파일이 없으면 `data/silla-decade.jsonl.gz`를 풀어 읽습니다. 최신 공지로 다시 색인하려면 아래 명령을 실행하세요.

```bash
npm run index
```

선택 환경 변수:
- `INDEX_PAGES=4` (수집할 게시판 페이지 수, 기본 2)
- `INDEX_MAX_DOCS=45` (최대 수집 공지 수, 기본 26)
- `CHUNK_SIZE=450` (청크 최대 글자 수)
- `CHUNK_OVERLAP=90` (청크 중첩 글자 수)

### 3. 개발 서버 실행

```bash
npm run dev -- --port 43120
```

브라우저에서 `http://localhost:43120`을 열면 채팅과 RAG 학습실을 사용할 수 있습니다. 검색 설정과 문서 관리는 `http://localhost:43120/admin` 입니다.

### 4. 학교 LLM 서버 환경 변수 (선택)

학교 LLM 서버가 특정 모델명이나 API 키를 요구하는 경우 환경 변수를 설정할 수 있습니다.

- `LLM_MODEL`: 기본 모델 ID. 미설정이거나 `auto`이면 서버 `/health`의 모델명(현재 `Qwen3.8-27B`)을 사용합니다.
- `LLM_API_KEY`: 교내·교외 LLM의 Bearer 토큰. 요청 헤더 `Authorization: Bearer <LLM_API_KEY>`로만 전송되며, 저장소에는 넣지 않습니다. 로컬에서는 `.env.local`에 두고, 예시 키 이름은 `.env.example`을 보면 됩니다.

## Python LangChain 참고 과제 코드 (`python_rag/`)

강의 과제 제출이나 Python/LangChain 실습을 위한 참고 스크립트도 함께 포함되어 있습니다.

```bash
cd python_rag
pip install -r requirements.txt
python stage1_indexing.py
LLM_CAMPUS_BASE_URL=https://… python stage2_rag_chat.py --env campus
# 또는
LLM_EXTERNAL_BASE_URL=https://… python stage2_rag_chat.py --env external
```


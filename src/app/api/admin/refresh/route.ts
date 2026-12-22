import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import {
  findExistingDocumentIds,
  getSourceSync,
  ingestFreshDocuments,
  type SourceSyncStatus,
} from "@/lib/rag/catalog";
import { fetchFreshNotices, listNoticesSince } from "@/lib/rag/refresh-source";

const MAX_NEW = 80;

interface RefreshResult extends SourceSyncStatus {
  inserted: number;
  remaining: number;
  complete: boolean;
  message: string;
}

function rejectCrossSite(request: NextRequest): NextResponse | null {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return NextResponse.json(
      { error: "다른 사이트에서 온 요청은 거절합니다." },
      { status: 403 },
    );
  }
  return null;
}

function refreshMessage(input: {
  inserted: number;
  unfetched: number;
  truncated: boolean;
  complete: boolean;
  from: string;
  until: string;
}): string {
  if (input.complete && input.inserted === 0) {
    return `${input.from}부터 ${input.until}까지 확인했습니다. 새로 올라온 글이 없습니다.`;
  }
  if (input.complete) {
    return `${input.from}부터 ${input.until}까지 ${input.inserted}건을 가져와 색인에 더했습니다.`;
  }
  const more =
    input.unfetched > 0
      ? ` 이번 범위에 ${input.unfetched}건이 더 있습니다.`
      : input.truncated
        ? " 게시판 뒤쪽은 이번 요청에서 끝까지 보지 못했습니다."
        : " 일부 글을 받지 못했습니다.";
  return `${input.from}부터 ${input.until}까지 ${input.inserted}건을 가져왔습니다.${more} 한 번 더 누르면 이어서 가져옵니다.`;
}

async function runRefresh(): Promise<RefreshResult> {
  const before = await getSourceSync();
  const listed = await listNoticesSince(before.through, before.until);
  const existing = await findExistingDocumentIds(listed.items.map((item) => item.id));
  const missing = listed.items.filter((item) => !existing.has(item.id));
  const batch = missing.slice(0, MAX_NEW);
  const docs = await fetchFreshNotices(batch);
  const complete =
    !listed.truncated && batch.length === missing.length && docs.length === batch.length;
  const saved = await ingestFreshDocuments(docs, {
    complete,
    through: before.until,
  });
  const unfetched = Math.max(missing.length - docs.length, 0);
  const status = await getSourceSync();
  return {
    ...status,
    inserted: saved.inserted,
    remaining: unfetched,
    complete,
    message: refreshMessage({
      inserted: saved.inserted,
      unfetched,
      truncated: listed.truncated,
      complete,
      from: before.through,
      until: before.until,
    }),
  };
}

let inflight: Promise<RefreshResult> | null = null;

export async function GET(request: NextRequest) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  return NextResponse.json(await getSourceSync());
}

export async function POST(request: NextRequest) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  try {
    if (!inflight) {
      inflight = runRefresh().finally(() => {
        inflight = null;
      });
    }
    return NextResponse.json(await inflight);
  } catch (error) {
    const message = error instanceof Error ? error.message : "최신 글을 가져오지 못했습니다.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

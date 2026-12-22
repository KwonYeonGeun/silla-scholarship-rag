"use client";

import { FormEvent, useEffect, useState } from "react";
import { GraduationCap, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type GateStatus = {
  unlocked: boolean;
  configured: boolean;
  via: "password" | "cursor" | null;
};

export function AccessGate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<GateStatus | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/gate/status", { cache: "no-store" });
        const data = (await res.json()) as GateStatus;
        if (!cancelled) setStatus(data);
      } catch {
        if (!cancelled) {
          setStatus({ unlocked: false, configured: true, via: null });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/gate/unlock", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "잠금을 풀지 못했습니다.");
        setBusy(false);
        return;
      }
      setStatus({ unlocked: true, configured: true, via: "password" });
      setPassword("");
    } catch {
      setError("네트워크 오류가 났습니다.");
    } finally {
      setBusy(false);
    }
  }

  if (!status) {
    return (
      <div className="flex min-h-full items-center justify-center bg-[radial-gradient(ellipse_at_top,_#ecfdf5_0%,_#f8fafc_55%,_#f1f5f9_100%)] p-6 text-sm text-slate-600">
        접속 확인 중…
      </div>
    );
  }

  if (status.unlocked) {
    return <>{children}</>;
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-[radial-gradient(ellipse_at_top,_#ecfdf5_0%,_#f8fafc_55%,_#f1f5f9_100%)] px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-emerald-900/10 bg-white/90 p-8 shadow-[0_20px_60px_-30px_rgba(6,95,70,0.45)] backdrop-blur">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-700 text-white">
            <GraduationCap className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium tracking-wide text-emerald-800/70">
              신라대학교 RAG
            </p>
            <h1 className="text-lg font-semibold text-slate-900">
              접속 비밀번호
            </h1>
          </div>
        </div>

        <p className="mb-5 text-sm leading-relaxed text-slate-600">
          데모용 공개 앱입니다. 보고서·발표 자료에 안내된 접속 비밀번호를 입력하면
          채팅과 검색을 바로 사용할 수 있습니다.
        </p>

        {!status.configured ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            아직 접속 비밀번호가 설정되지 않았습니다. 앱 소유자가 App Secrets에
            ADMIN_PASSWORD를 등록해야 합니다.
          </p>
        ) : (
          <form onSubmit={onSubmit} className="space-y-3">
            <label className="block text-sm font-medium text-slate-700">
              비밀번호
              <div className="relative mt-1.5">
                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-9"
                  placeholder="접속 비밀번호"
                  required
                />
              </div>
            </label>
            {error ? (
              <p className="text-sm text-red-600" role="alert">
                {error}
              </p>
            ) : null}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "확인 중…" : "입장하기"}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

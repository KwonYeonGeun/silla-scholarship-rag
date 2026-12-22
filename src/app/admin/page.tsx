import type { Metadata } from "next";
import { AccessGate } from "@/components/access-gate";
import { AdminConsole } from "@/components/admin-console";

export const metadata: Metadata = {
  title: "신라대 RAG 관리자",
};

export default function AdminPage() {
  return (
    <AccessGate>
      <AdminConsole />
    </AccessGate>
  );
}

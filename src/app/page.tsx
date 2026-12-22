import { AccessGate } from "@/components/access-gate";
import { RagWorkspace } from "@/components/rag-workspace";

export default function HomePage() {
  return (
    <AccessGate>
      <RagWorkspace />
    </AccessGate>
  );
}

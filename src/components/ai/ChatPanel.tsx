import { ResearchAssistant } from "@/components/ai/ResearchAssistant";
import { ErrorBoundary } from "@/components/ErrorBoundary";

export function ChatPanel() {
  return (
    <div className="relative h-full">
      <ErrorBoundary surface="assistant panel">
        <ResearchAssistant />
      </ErrorBoundary>
    </div>
  );
}

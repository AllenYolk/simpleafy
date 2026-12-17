import { Suspense } from "react";
import { lazy } from "@/lib/preloadable";
import { useTranslation } from "react-i18next";
import { AssistantShellAcpActions, AssistantShellAcpIdentity } from "@/components/ai/AssistantShellAcpActions";
import {
  AssistantShellHeader,
  AssistantShellProvider,
} from "@/components/ai/AssistantShellHeader";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useFilesStore } from "@/store/files";

const AcpWorkspaceAssistant = lazy(() =>
  import("@/components/ai/acp/AcpWorkspaceAssistant").then((module) => ({
    default: module.AcpWorkspaceAssistant,
  })),
);

export function ResearchAssistant() {
  const { t } = useTranslation(["common", "ai"]);
  const projectId = useFilesStore((state) => state.projectId);

  return (
    <AssistantShellProvider leading={null}>
      <div className="flex h-full min-h-0 flex-col bg-[var(--surface-card)]" data-testid="research-assistant" data-tour="ai-panel">
        <AssistantShellHeader
          data-testid="acp-assistant-header"
          data-tour="ai-panel-header"
          leading={<AssistantShellAcpIdentity projectId={projectId} />}
          actions={<AssistantShellAcpActions projectId={projectId} />}
        />
        <div className="min-h-0 flex-1">
          <ErrorBoundary surface="research assistant">
            {projectId ? (
              <Suspense
                fallback={
                  <p className="p-4 text-sm text-muted-foreground">
                    {t(($) => $.ai.shell.loadingAgents)}
                  </p>
                }
              >
                <AcpWorkspaceAssistant projectId={projectId} />
              </Suspense>
            ) : (
              <p className="p-5 text-sm text-muted-foreground">
                {t(($) => $.ai.shell.openProjectForCli)}
              </p>
            )}
          </ErrorBoundary>
        </div>
      </div>
    </AssistantShellProvider>
  );
}

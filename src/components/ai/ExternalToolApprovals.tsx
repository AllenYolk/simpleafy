import { useTranslation } from "react-i18next";
import { isAutoApprovable, useMcpApprovalStore } from "@/store/mcp-approvals";
import { AiChrome } from "@/components/ai/AiChrome";
import { ToolConfirm } from "@/components/ai/ToolConfirm";

export function ExternalToolApprovals() {
  const { t } = useTranslation(["common", "ai"]);
  const queue = useMcpApprovalStore((s) => s.queue);
  const sessionAutoApprove = useMcpApprovalStore((s) => s.sessionAutoApprove);
  const decide = useMcpApprovalStore((s) => s.decide);
  const approveSession = useMcpApprovalStore((s) => s.approveSession);
  const head = queue[0];
  if (!head) return null;
  return (
    <AiChrome
      data-testid="mcp-approval-panel"
      className="fixed bottom-4 right-4 z-[70] w-[420px] max-w-[calc(100vw-2rem)] overflow-hidden"
    >
      <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
        <p className="text-xs font-medium text-foreground">{t(($) => $.ai.approval.external.title)}</p>
        {queue.length > 1 && (
          <span className="text-[0.6875rem] text-muted-foreground">
            {t(($) => $.ai.approval.external.moreWaiting, { count: queue.length - 1 })}
          </span>
        )}
      </div>
      <div className="p-2 pt-2">
        <ToolConfirm
          embedded
          req={head.req}
          onApprove={() => decide(head.id, true)}
          onReject={() => decide(head.id, false)}
          onApproveSession={
            isAutoApprovable(head.req.tool) ? () => approveSession(head.id) : undefined
          }
          sessionAutoApprove={sessionAutoApprove}
        />
      </div>
    </AiChrome>
  );
}

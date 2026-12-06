import { useAcpSessionsStore } from "@/store/acp-sessions";

export function useProjectAgentBusy(projectId: string): boolean {
  return useAcpSessionsStore((state) =>
    Object.values(state.sessions ?? {}).some(
      (session) =>
        session.projectId === projectId &&
        !session.taskId &&
        (session.status === "running" || session.status === "cancelling"),
    ),
  );
}

import { useAcpSessionsStore } from "@/store/acp-sessions";

interface BusySessionCandidate {
  projectId: string;
  taskId?: string | null;
  status: string;
}

export function isAgentSessionBusyForProject(session: BusySessionCandidate): boolean {
  return (
    !session.taskId &&
    (session.status === "running" || session.status === "cancelling")
  );
}

export function selectBusyAgentProjectIds(
  sessions: Readonly<Record<string, BusySessionCandidate>> | undefined,
): string[] {
  const ids = new Set<string>();
  for (const session of Object.values(sessions ?? {})) {
    if (session.projectId && isAgentSessionBusyForProject(session)) {
      ids.add(session.projectId);
    }
  }
  return [...ids].sort();
}

export function getBusyAgentProjectIds(): string[] {
  return selectBusyAgentProjectIds(useAcpSessionsStore.getState().sessions);
}

export function useProjectAgentBusy(projectId: string): boolean {
  return useAcpSessionsStore((state) =>
    Object.values(state.sessions ?? {}).some(
      (session) =>
        session.projectId === projectId && isAgentSessionBusyForProject(session),
    ),
  );
}

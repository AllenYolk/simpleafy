import "./agent-progress-rule.css";
import { cn } from "@/lib/utils";

const EPOCH_MS_FLOOR = 1_000_000_000_000;

export function isRealEpochMs(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= EPOCH_MS_FLOOR;
}

export function formatStepDuration(
  startedAt: number | undefined,
  endedAt: number | undefined,
): string | null {
  if (!isRealEpochMs(startedAt) || !isRealEpochMs(endedAt)) return null;
  const seconds = Math.floor((endedAt - startedAt) / 1000);
  if (seconds < 1) return null;
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `${minutes}m ${rem}s` : `${minutes}m`;
}

export function AgentProgressRule({ className }: Readonly<{ className?: string }>) {
  return (
    <div
      aria-hidden="true"
      data-testid="agent-progress-rule"
      className={cn("simpleafy-agent-progress-track h-px w-full motion-reduce:hidden", className)}
    >
      <span className="simpleafy-agent-progress-bar" />
    </div>
  );
}

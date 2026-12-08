import type { AttachmentKind, StoredAttachmentRef } from "@/components/ai/composer/types";
import type { TurnChanges } from "@/lib/agent-turns";
import type { ComposerContextItem } from "@/lib/composer-context";

export interface ToolEntry {
  id?: string;
  name: string;
  status: "running" | "done" | "error";
  output?: string;
  input?: string;
  image?: string;
  imageRef?: StoredAttachmentRef;
  code?: string;
  approval?: "approved" | "rejected";
  diffs?: ToolDiff[];
}

export interface ToolDiff {
  path: string;
  oldText: string | null;
  newText: string | null;
  truncated?: boolean;
}

export interface ChatTurnChanges extends TurnChanges {
  committed?: Record<string, string>;
  completedAt?: number | null;
  finishedRevision?: number | null;
  hasDeclaredScope?: boolean;
}

export interface AttachmentMeta {
  name: string;
  mediaType: string;
  sha256?: string;
  size?: number;
  pages?: number;
  kind?: AttachmentKind;
  hasText?: boolean;
  pageImages?: StoredAttachmentRef[];
}

export interface SubagentEntry {
  id: string;
  label: string;
  state: string;
  detail?: string;
  runtime?: string;
  sessionId?: string;
  providerId?: string;
  modelId?: string;
  agentId?: string;
}

export interface ChatMessage {
  id?: string;
  role: "user" | "assistant";
  content: string;
  createdAt?: number;
  subagents?: SubagentEntry[];
  checkpointOid?: string;
  checkpointRestored?: boolean;
  turnChanges?: ChatTurnChanges;
  toolCalls?: ToolEntry[];
  toolUpdatedAt?: number;
  attachments?: AttachmentMeta[];
  steered?: boolean;
  skillId?: string;
  skill?: { id: string; name: string };
  mentions?: string[];
  context?: ComposerContextItem[];
  notices?: string[];
  reasoning?: string;
  reasoningMs?: number;
  failed?: boolean;
  turnId?: string;
  reasoningBlocks?: ReasoningBlockData[];
}

export interface ReasoningBlockData {
  id?: string;
  text: string;
  ms?: number;
  beforeTool: number;
}

import type { AiToolsetSource } from "@simpleafy/registry";
import type { ToolSet } from "@/lib/chat-types";

export interface AvailableToolEntry {
  name: string;
  description: string;
}

export type AvailableToolGroupKind = "figure" | "mcp" | "project" | "skills";

export interface AvailableToolGroup {
  id: string;
  kind: AvailableToolGroupKind;
  server?: string;
  tools: AvailableToolEntry[];
}

export interface RuntimeToolset {
  id: string;
  source: AiToolsetSource;
  tools: ToolSet;
}

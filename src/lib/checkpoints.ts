export type {
  CheckpointCaptureNotice,
  CheckpointFileSummary,
  CheckpointIntegrity,
  CheckpointStoreInspection,
  CheckpointStorePack,
  CheckpointStoreStats,
  CheckpointStoreTableCounts,
  CheckpointSummary,
} from "@simpleafy/backend-port";
const ENGINE_LABELS: Record<string, string> = {
  latex: "LaTeX",
  latexmk: "LaTeX (latexmk)",
};

export function checkpointEngineLabel(engine: string): string {
  return ENGINE_LABELS[engine] ?? engine;
}

export {

  checkpointDelete,
  checkpointExport,
  checkpointFiles,
  checkpointImport,
  checkpointInspect,
  checkpointKeepLatest,
  checkpointList,
  checkpointReadText,
  checkpointReset,
  checkpointRestore,
  checkpointRevealStore,
  checkpointSave,
  checkpointSaveFile,
  checkpointSetLabel,
  checkpointStats,
  checkpointVerify,
} from "./tauri";

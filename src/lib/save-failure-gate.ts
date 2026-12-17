import { invoke, isTauri } from "@tauri-apps/api/core";

// Tells the quit gate whether this window holds edits whose last save failed.
// While it does, an unanswered quit must not fall back to the gate's grace
// budget: the page may only be slow to answer because that save is in the way,
// and quitting would throw the edits away.
export async function reportSaveFailing(failing: boolean): Promise<void> {
  if (!isTauri()) return;
  await invoke<void>("report_save_failing", { failing });
}

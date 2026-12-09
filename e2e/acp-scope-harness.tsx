import { useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { setEditorDocumentPath, setEditorView } from "@simpleafy/editor";
import { AcpComposer } from "/src/components/ai/acp/AcpComposer";
import { AcpComposerChips } from "/src/components/ai/acp/AcpComposerChips";
import { useAcpSessionsStore, useAcpSessionView } from "/src/store/acp-sessions";
import { useFilesStore } from "/src/store/files";
import { useIndexStore } from "/src/store/project-index";
import { buildIndex } from "/src/lib/index/build";
import type { AcpAgentStatus, AcpSession } from "/src/lib/acp";
import { prepareHarnessI18n } from "./harness-i18n";
import "/src/styles/globals.css";

await prepareHarnessI18n();
const state = (window as any).__scopeIpc;
const source: string = state.disk;
useFilesStore.setState({ projectId: "paper", activePath: "main.tex", openTabs: ["main.tex"], tree: [{ path: "main.tex", is_dir: false }], files: { "main.tex": { content: source, dirty: false } } });
useIndexStore.setState({ index: buildIndex({ "main.tex": source }), texts: { "main.tex": source }, building: false });
const editor = new EditorView({
  parent: document.getElementById("editor")!,
  state: EditorState.create({ doc: source }),
});
setEditorView(editor);
setEditorDocumentPath("main.tex");
const session: AcpSession = {
  id: "saved", projectId: "paper", projectPath: "/paper", agentId: "fixture", agentVersion: "1", nativeSessionId: "native", parentSessionId: null, taskId: null,
  title: "Scope test", status: "ready", createdAt: 1, updatedAt: 1, turnId: null, lastSequence: 0, error: null, authMethods: [],
  capabilities: { loadSession: true, resume: false, image: false, audio: false, embeddedContext: false, additionalDirectories: false, mcpHttp: true, steering: true },
  controls: { modelId: null, models: [] },
};
const agent: AcpAgentStatus = {
  definition: { id: "fixture", name: "Fixture agent", version: "1", description: "Test agent", builtin: false, distribution: { npx: { package: "fixture", cmd: "fixture" } } },
  platform: "test", installed: true, executable: "/fixture", installedVersion: "1", managed: false, canInstall: false, reason: null, signInHint: "", taskUnavailableReason: null, cli: null, bridgeSharedWithCli: false,
};
useAcpSessionsStore.setState({ catalog: [agent], sessions: { saved: session }, activeByProject: { paper: "saved" }, composers: { paper: { agentId: "fixture" } } });
state.moveCursor = (needle: string, select = false) => {
  const at = editor.state.doc.toString().indexOf(needle);
  if (at < 0) throw new Error("Missing fixture text: " + needle);
  editor.dispatch({ selection: { anchor: at, head: select ? at + needle.length : at } });
  editor.focus();
  document.dispatchEvent(new Event("selectionchange"));
};
state.setRunning = (running: boolean) => {
  const current = useAcpSessionsStore.getState().sessions.saved;
  useAcpSessionsStore.getState().setSnapshot({ session: { ...current, status: running ? "running" : "ready" }, permissions: [] });
};
state.dispatchQueue = async () => {
  state.setRunning(false);
  await useAcpSessionsStore.getState().dispatchQueued("paper", "saved");
};
state.queued = () => useAcpSessionsStore.getState().queues.saved ?? [];
state.closeFile = () => useFilesStore.setState({ activePath: null });
state.selection = () => editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to);
state.reply = () => {
  const current = useAcpSessionsStore.getState().sessions.saved;
  return { session: { ...current, status: "ready", lastSequence: current.lastSequence + 1 }, permissions: [] };
};
function App() {
  const session = useAcpSessionView("saved");
  const sessionError = useAcpSessionsStore((state) => state.sessionErrors.saved);
  const [error, setError] = useState<string | null>(null);
  return <>
    {(error || sessionError) && <p role="alert">{error || sessionError}</p>}
    <AcpComposerChips projectId="paper" session={session} />
    <AcpComposer projectId="paper" session={session} agent={agent} agentId="fixture" leftControls={null} onStart={() => { throw new Error("Unexpected session start"); }} onSend={() => {}} onError={setError} />
  </>;
}
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={new QueryClient()}><App /></QueryClientProvider>);
document.body.dataset.fixtureState = "mounted";

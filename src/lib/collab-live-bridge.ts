/**
 * Stubbed collaboration seam.
 *
 * Live collaboration (server sessions, Overleaf live editing, note live
 * editing, comments) was removed from the frontend. Every export below keeps
 * its name, shape and call signature so the surviving call sites still
 * compile, but the behaviour is inert: no port is ever installed, no session
 * is ever published, and every query reports "not collaborating".
 */

import { create } from "zustand";
import type { DocumentSession } from "@oleafly/editor/document-session";

export type CollabProjectRole = "owner" | "editor" | "reviewer" | "commenter" | "viewer" | "unknown";

export interface LiveNoteSession {
  projectId: string;
  role: CollabProjectRole;
  accountId: string;
  deviceId: string;
}

export interface NotePeerMark {
  id: string;
  name: string;
  hue: number;
  index: number;
}

export interface NotePeerCaret {
  id: string;
  name: string | null;
  hue: number;
  head: number;
  anchor: number;
}

export interface NoteSelectionOffsets {
  head: number;
  anchor: number;
}

export interface NoteCommentRange {
  from: number;
  to: number;
}

export interface NoteCommentSpan extends NoteCommentRange {
  id: string;
  resolved: boolean;
}

export interface NoteCommentView {
  spans: readonly NoteCommentSpan[];
  selected: string | null;
  draft: NoteCommentRange | null;
}

export interface NoteCommentTarget extends NoteCommentRange {
  quote: string;
}

export interface NoteLiveEditor {
  serialize(): string;
  show(previous: string, next: string, keepLocal: boolean): void;
  composing(): boolean;
  selectionOffsets(): NoteSelectionOffsets;
  blockAt(offset: number): number;
  setPeerMarks(marks: readonly NotePeerMark[]): void;
  setPeerCarets(carets: readonly NotePeerCaret[], replace?: ReadonlySet<string>): void;
  revealBlock(index: number): void;
  onCaret(listener: () => void): () => void;
  batch(run: () => void): void;
  shown?(): boolean;
  setComments?(view: NoteCommentView): void;
  commentDraft?(): NoteCommentRange | null;
  commentTarget?(): NoteCommentTarget | null;
  revealComment?(threadId: string): boolean;
}

export type NoteCommentOpenedFrom = "marker" | "text";

export interface NoteCommentSurface {
  readonly projectId: string;
  readonly path: string;
  readonly session: DocumentSession;
  flush(): void;
  show(view: NoteCommentView): void;
  draft(): NoteCommentRange | null;
  target(): NoteCommentTarget | null;
  reveal(threadId: string): boolean;
}

export type NoteCommentOpener = (threadIds: readonly string[], from: NoteCommentOpenedFrom, marker?: HTMLElement) => void;

export type NoteLiveEndReason = "released" | "dropped";

export interface NoteHandBack {
  text: string;
  base: string;
  edited: boolean;
  reason?: NoteLiveEndReason;
}

export type NoteLiveNotice = "read_only" | "refused";

export interface NoteLiveBindRequest {
  noteId: string;
  noticeId?: string;
  path: string;
  session: LiveNoteSession;
  document?: DocumentSession;
  editor: NoteLiveEditor;
  baseline: { text: string; serialized: string };
  onOpen?(): void;
  onEnd(state: NoteHandBack): void;
}

export interface NoteLiveHandle {
  localChanged(): void;
  compositionEnd(): void;
  resync(): void;
  flush(waitMs: number): Promise<void>;
  end(): void;
}

export interface NoteLivePort {
  bind(request: NoteLiveBindRequest): NoteLiveHandle;
  handBack?(noteId: string): Promise<void>;
}

export interface OverleafLinkedFile {
  path: string;
  provider: string;
  url: string | null;
  sourceProject: string | null;
  sourcePath: string | null;
}

export interface OverleafLiveProject {
  server: string;
  remoteId: string;
  signedIn: boolean;
  paused: boolean;
  account?: { userId: string; email: string | null } | null;
  unfilled?: boolean;
}

export interface OverleafPauseOutcome {
  paused: boolean;
  unsent: string[];
}

export interface OverleafLiveActions {
  pause(projectId: string, anyway: boolean): Promise<OverleafPauseOutcome>;
  resume(projectId: string): Promise<void>;
  unlink(projectId: string): Promise<void>;
  errorText?(error: unknown): string;
}

export interface CollabEditorPort {
  documentSession(path: string): DocumentSession | null;
  holds?(path: string): boolean;
  flush(projectId: string): Promise<void>;
  handBack?(projectId: string): Promise<void>;
  relive?(path: string): void;
}

export type ReviewAction = "compile" | "export";

export type RichTextLock = "view" | "connecting" | "suggest";

const noop = (): void => {};
const unsubscribe = () => noop;

export const useCollabLiveNote = create<{ noteId: string | null; session: LiveNoteSession | null }>(() => ({
  noteId: null,
  session: null,
}));

export function claimLiveNote(noteId: string | null): void {
  void noteId;
}

export const useCollabLiveProject = create<{ session: LiveNoteSession | null }>(() => ({ session: null }));

export function publishLiveProject(session: LiveNoteSession): () => void {
  void session;
  return unsubscribe;
}

export function registerNoteCommentSurface(surface: NoteCommentSurface): () => void {
  void surface;
  return unsubscribe;
}

export function noteCommentSurface(projectId: string | null, path?: string | null): NoteCommentSurface | null {
  void projectId;
  void path;
  return null;
}

export function onNoteCommentSurfaces(listener: () => void): () => void {
  void listener;
  return unsubscribe;
}

export function installNoteCommentOpener(open: NoteCommentOpener): () => void {
  void open;
  return unsubscribe;
}

export function openNoteComment(threadIds: readonly string[], from: NoteCommentOpenedFrom, marker?: HTMLElement): void {
  void threadIds;
  void from;
  void marker;
}

export const useNoteCommentsRequest = create<{ count: number }>(() => ({ count: 0 }));

export function requestNoteComments(): void {}

export const useCollabNoteNotices = create<{ notices: Readonly<Record<string, NoteLiveNotice>> }>(() => ({
  notices: {},
}));

export function showNoteLiveNotice(noteId: string, notice: NoteLiveNotice): void {
  void noteId;
  void notice;
}

export function dismissNoteLiveNotice(noteId: string): void {
  void noteId;
}

export function holdNoteLivePath(projectId: string, path: string): () => void {
  void projectId;
  void path;
  return unsubscribe;
}

export function noteLiveHolds(projectId: string | null, path: string | null): boolean {
  void projectId;
  void path;
  return false;
}

export function onNoteLiveHoldsChange(listener: () => void): () => void {
  void listener;
  return unsubscribe;
}

export const useCollabNoteLivePort = create<{ port: NoteLivePort | null }>(() => ({ port: null }));

export async function collabNoteHandBack(noteId: string | null): Promise<void> {
  void noteId;
}

export function installNoteLivePort(port: NoteLivePort): () => void {
  void port;
  return unsubscribe;
}

interface LiveBackendState {
  projectId: string | null;
  backend: "server" | "overleaf" | null;
  overleaf: OverleafLiveProject | null;
  pendingPaths: readonly string[];
  storedAsFiles: readonly string[];
  linked: readonly OverleafLinkedFile[];
}

export const useLiveBackend = create<LiveBackendState>(() => ({
  projectId: null,
  backend: null,
  overleaf: null,
  pendingPaths: [],
  storedAsFiles: [],
  linked: [],
}));

export function useNotOnOverleafYet(projectId: string | null, path: string): boolean {
  void projectId;
  void path;
  return false;
}

export function useStoredAsFileOnOverleaf(projectId: string | null, path: string): boolean {
  void projectId;
  void path;
  return false;
}

const NO_LINKED: readonly OverleafLinkedFile[] = [];

export function useOverleafLinkedFiles(projectId: string | null): readonly OverleafLinkedFile[] {
  void projectId;
  return NO_LINKED;
}

export function overleafLinkedAt(projectId: string | null, path: string | null): OverleafLinkedFile | null {
  void projectId;
  void path;
  return null;
}

export function useOverleafLinked(projectId: string | null, path: string | null): OverleafLinkedFile | null {
  void projectId;
  void path;
  return null;
}

const notRunning = () => Promise.reject<never>(new Error("live editing is not available"));

const NOT_RUNNING: OverleafLiveActions = { pause: notRunning, resume: notRunning, unlink: notRunning };

export function installOverleafLiveActions(next: OverleafLiveActions): () => void {
  void next;
  return unsubscribe;
}

export function overleafLiveActions(): OverleafLiveActions {
  return NOT_RUNNING;
}

export function liveOnOverleaf(projectId: string | null): boolean {
  void projectId;
  return false;
}

interface CollabEditorGate {
  projectId: string | null;
  viewer: boolean;
  locked: boolean;
  connecting: boolean;
  suggesting: boolean;
}

export const useCollabEditorGate = create<CollabEditorGate>(() => ({
  projectId: null,
  viewer: false,
  locked: false,
  connecting: false,
  suggesting: false,
}));

export function installCollabEditorPort(next: CollabEditorPort): () => void {
  void next;
  return unsubscribe;
}

export function collabDocumentSession(path: string): DocumentSession | null {
  void path;
  return null;
}

export function collabRelive(path: string): void {
  void path;
}

export function onCollabRelive(listener: (path: string) => void): () => void {
  void listener;
  return unsubscribe;
}

export function collabHoldsDocument(path: string, projectId: string | null): boolean {
  void path;
  void projectId;
  return false;
}

export async function collabCompileBarrier(projectId: string | null): Promise<void> {
  void projectId;
}

export function installReviewNotice(next: (projectId: string, action: ReviewAction) => void): () => void {
  void next;
  return unsubscribe;
}

export function noteUnreviewedSuggestions(projectId: string | null, action: ReviewAction): void {
  void projectId;
  void action;
}

export async function collabHandBack(projectId: string | null): Promise<void> {
  void projectId;
}

export function collabProjectReadOnly(projectId: string | null): boolean {
  void projectId;
  return false;
}

export function useCollabProjectReadOnly(projectId: string | null): boolean {
  void projectId;
  return false;
}

export function collabRichTextLock(projectId: string | null): RichTextLock | null {
  void projectId;
  return null;
}

export function useCollabRichTextLock(projectId: string | null): RichTextLock | null {
  void projectId;
  return null;
}

export function collabSettingsLocked(projectId: string | null): boolean {
  void projectId;
  return false;
}

export function useCollabSettingsLocked(projectId: string | null): boolean {
  void projectId;
  return false;
}

export function collabProjectShared(projectId: string | null): boolean {
  void projectId;
  return false;
}

export function useCollabProjectShared(projectId: string | null): boolean {
  void projectId;
  return false;
}

export const useOverleafFilling = create<{ projectId: string | null }>(() => ({ projectId: null }));

export const useOverleafSignedOut = create<{ server: string | null; userId: string | null }>(() => ({
  server: null,
  userId: null,
}));

export function useProjectFilling(projectId: string | null): boolean {
  void projectId;
  return false;
}

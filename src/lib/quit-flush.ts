import { isTauri } from "@tauri-apps/api/core";
import { confirmQuitDuringInstall, confirmQuitFlush, cancelQuitFlush } from "@/lib/tauri";
import {
  cancelWindowClose,
  confirmWindowClose,
  requestAppQuit,
  windowAnswersClose,
} from "@/lib/tauri-windows";
import { listenHere } from "@/lib/window-events";
import { logError } from "@/lib/log";
import { useFilesStore } from "@/store/files";
import { i18n } from "@/i18n";

export const QUIT_FLUSH_REQUESTED = "quit-flush-requested";
export const WINDOW_CLOSE_REQUESTED = "window-close-requested";
export const INSTALL_QUIT_BLOCKED = "tinytex-quit-blocked";
const QUIT_FLUSH_TIMEOUT_MS = 5_000;

type QuitResponder = "flush" | "install";

const claims: Record<QuitResponder, number> = { flush: 0, install: 0 };
let answering = false;

export function requestRestart(): Promise<void> {
  return requestAppQuit(true);
}

export function flushForQuitWithDeadline(): Promise<void> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      reject(new Error(i18n.t(($) => $.shell.quitGuard.flushTimeout)));
    }, QUIT_FLUSH_TIMEOUT_MS);
  });
  return Promise.race([useFilesStore.getState().flushForQuit(), deadline]).finally(() => {
    if (timeout !== undefined) clearTimeout(timeout);
  });
}

function claim(responder: QuitResponder): () => void {
  claims[responder] += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    claims[responder] -= 1;
  };
}

export function claimQuitRequests(): () => void {
  return claim("flush");
}

export function claimInstallQuitRequests(): () => void {
  return claim("install");
}

export function answerQuitRequest(answer: () => Promise<void>): void {
  if (answering) return;
  answering = true;
  void answer()
    .catch((error: unknown) => logError("answer the quit request", error))
    .finally(() => {
      answering = false;
    });
}

async function flushThenConfirm(
  leave: () => Promise<void>,
  stay: () => Promise<void>,
): Promise<void> {
  try {
    await flushForQuitWithDeadline();
  } catch (error) {
    // No dialog is left to ask here, so staying is the only answer that keeps
    // the unsaved edits: the next request tries the save again.
    await logError("save before quitting without the workspace", error);
    await stay().catch((stayError: unknown) =>
      logError("stay after a failed save without the workspace", stayError),
    );
    return;
  }
  await leave();
}

export async function installQuitFallback(): Promise<() => void> {
  if (!isTauri()) return () => {};
  const stops = await Promise.all([
    listenHere<boolean>(QUIT_FLUSH_REQUESTED, (event) => {
      if (claims.flush > 0) return;
      answerQuitRequest(() =>
        flushThenConfirm(
          () => confirmQuitFlush(event.payload === true),
          () => cancelQuitFlush(),
        ),
      );
    }),
    listenHere(WINDOW_CLOSE_REQUESTED, () => {
      if (claims.flush > 0) return;
      answerQuitRequest(() => flushThenConfirm(confirmWindowClose, cancelWindowClose));
    }),
    listenHere(INSTALL_QUIT_BLOCKED, () => {
      if (claims.install > 0) return;
      void confirmQuitDuringInstall().catch((error: unknown) =>
        logError("quit during install without the workspace", error),
      );
    }),
  ]);
  void windowAnswersClose().catch((error: unknown) => logError("say this window answers close requests", error));
  return () => {
    for (const stop of stops) stop();
  };
}

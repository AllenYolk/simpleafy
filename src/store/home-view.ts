import { create } from "zustand";

export type HomePage = "library" | "deadlines" | "diagram-composer" | "notes";

export const useHomeViewStore = create<{
  page: HomePage;
  goTo: (page: HomePage) => void;
  queuedPageAfterProjectClose: HomePage | null;
  queuePageAfterProjectClose: (page: HomePage) => void;
  clearQueuedPageAfterProjectClose: () => void;
  consumeQueuedPageAfterProjectClose: () => HomePage | null;
}>((set, get) => ({
  page: "library",
  goTo: (page) => set({ page }),
  queuedPageAfterProjectClose: null,
  queuePageAfterProjectClose: (page) =>
    set({ queuedPageAfterProjectClose: page }),
  clearQueuedPageAfterProjectClose: () =>
    set({ queuedPageAfterProjectClose: null }),
  consumeQueuedPageAfterProjectClose: () => {
    const page = get().queuedPageAfterProjectClose;
    set({ queuedPageAfterProjectClose: null });
    return page;
  },
}));

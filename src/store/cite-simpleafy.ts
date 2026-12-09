import { create } from "zustand";

interface CiteSimpleafyState {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const useCiteSimpleafyStore = create<CiteSimpleafyState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

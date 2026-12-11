export const HOME_CHROME_SURFACE =
  "border-[0.5px] border-[var(--surface-card-border)] bg-[var(--surface-card)] shadow-[var(--surface-card-shadow)]";

export const HOME_CARD_SURFACE =
  "overflow-clip rounded-[11px] border-[0.5px] border-[var(--surface-card-border)] bg-[var(--surface-card)] shadow-[var(--surface-card-shadow)]";

// Symmetric 3-column header grids that keep the search bar strictly centered at
// 50% of the window width while reserving enough room in the right track at the
// 900px minimum window width so controls never encroach on the center column:
// - Windows/Linux: BulkDelete (32) + OpenFolder (32) + Import (32) + 3×2px gaps + WindowControls (9 + 3×46 = 147) = 249px <= 252px
// - macOS: left brand inset (84 + ~82 = 166px) and right actions with padding (120px) <= 176px
export const HOME_HEADER_GRID_WINDOW_CONTROLS =
  "grid-cols-[minmax(252px,1fr)_minmax(0,36rem)_minmax(252px,1fr)]";

export const HOME_HEADER_GRID_MAC =
  "grid-cols-[minmax(176px,1fr)_minmax(0,36rem)_minmax(176px,1fr)]";

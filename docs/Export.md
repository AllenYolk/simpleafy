# Export

Export writes what the app already produced. It does not convert between
formats: the only outputs are the compiled PDF and a raster image of a page
from that PDF.

## What can be exported

- **The compiled PDF.** Export from the toolbar or the command palette saves
  the PDF on screen. The result says so when that PDF came from a failed
  compile or is missing the latest edits.
- **The current page as a PNG.** The page shown in the preview is rasterized
  and written as a PNG. A project that holds a single figure offers it as
  "Export as PNG" instead of "Export page as PNG".

Both come from the same source: the PDF the last compile produced. With no
compiled PDF, the export items stay disabled and say to compile first.

## Where an export can go

- The destination is a file you pick in a save dialog. The app rejects a
  destination inside the project folder, so a compile and an export never
  write the same file.
- The file is written to a staging path first and moved into place at the
  end, so a failed write leaves the previous file untouched.
- PDF and image downloads use explicit filenames and do not expose
  credentials.
- Each PDF export is recorded in the project's metadata with its file name and
  path. The list keeps the last 50 records.

## Engineering anchors

- `src-tauri/src/project.rs`: `export_pdf`, the destination check, and the
  export record.
- `src-tauri/src/commands.rs`: `export_project_image` and the shared
  atomic write.
- `src-tauri/src/sandbox.rs`: the staging and commit of an export.
- `src-tauri/src/path_grants.rs`: the save-path policy.

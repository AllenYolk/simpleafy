# Project library

## Open a folder or make a copy

| What you want | Action |
| --- | --- |
| Edit the files you already have | Press ⇧⌘O and select the folder that contains the paper. Saves go back to that folder. |
| Start a paper in the library | Click **+** in the dock, choose **New project**, enter a name and click **Create project**. Simpleafy creates `main.tex`. |
| Bring an external folder into the library | Right-click its row and choose **Copy into library**. The new project includes Git history and leaves out Git hooks and build files. The original folder stays where it is. |
| Make a separate draft of a library project | Right-click the project and choose **Fork project**. The fork keeps the Git history and starts with an empty checkpoint history. |

Simpleafy stores library projects in `~/.simpleafy/projects` by default. [Cloud sync](Integrations.md) covers library projects. To sync a folder you opened in place, copy it into the library and continue working on the copy.

### Choose the main document

If the folder contains several papers, select the file that starts the document you want to compile and click **Open**. To inspect the folder first, choose **Just browse files**. Later, right-click a file in the Explorer and choose **Set as main document**.

For a folder with local project settings, ⌘K → **Save project settings to this folder** writes `project.json` into the folder. Use this when you want the settings to travel with the source.

**Trust this folder** enables features that can run project code, including CLI agents and latexmk. For a read-only folder, choose **Copy into library** to edit a writable copy.

## Import a project

Click **Import** in the library header. It is there in an empty library too. **New project** → **Import a project** opens the same sources.

| Source | What to enter |
| --- | --- |
| Existing project | Pick a ZIP containing the LaTeX source, bibliography and figures. |
| arXiv paper | Paste an arXiv ID or a paper link and click **Import**. The paper needs a downloadable source archive. |
| Git repository | Enter an HTTPS or SSH address and click **Clone**. Private repositories use your Git credentials or SSH key. Keep passwords and tokens out of the address. |
| Overleaf | Sign in, select the projects and click **Import**. Each becomes a local copy. Editing the copy leaves the Overleaf project unchanged. |

## Find a manuscript

Click the filter button beside **Search projects** or type a query. Changing a filter updates the query.

| Query | Results |
| --- | --- |
| `"field notes" in:name` | Titles containing that phrase |
| `is:folder` | Folders opened in place |
| `is:library -is:forked` | Library projects excluding forks |
| `is:bookmarked updated:>@today-1w` | Bookmarked projects updated in the past week |
| `has:preview no:exports` | Projects with a preview and no export history |
| `(survey OR review) sort:name-asc` | Matches for either word, sorted by name |

Use `in:file` for the main filename, `in:path` for a folder path and `in:export` for an exported filename. Dates accept ranges such as `created:2026-01-01..2026-03-31`.

Click the **Status** cell to mark a manuscript as drafting, revising, ready, submitted or archived. A **stale** word count predates the latest change. Open the project to refresh it.

## Remove or recover a project

- For a library project, **Delete project** moves it to the Recycle Bin. In **Settings → Data Storage → Recycle Bin**, choose **Restore** to get it back. Permanent deletion removes the files, Git history and checkpoints.
- For a folder opened in place, **Remove from Simpleafy** keeps the source on disk. It clears the local build files, trust and approvals. If the folder moved, choose **Locate** to reconnect it.
- If a row says **Recovery needed**, open that project to finish recovery before using the other actions.

[User guide](README.md) · [Finder and windows](os-integration.md) · [Checkpoints](Checkpoints.md)

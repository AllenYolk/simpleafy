# Citations and bibliographies

## Cite a source

In a LaTeX file, type `@` followed by an author, title, year or key. Choose a result, or open **Insert → Cite from project** above the editor. Inside `\cite{…}`, completion inserts the key. In prose, Simpleafy inserts a citation command.

The picker searches your project, [shared bibliography](#share-references-between-projects) and connected Zotero libraries. Choosing an outside entry copies it into a project `.bib` file so the paper can compile elsewhere.

### Try a complete BibTeX example

In a new project, create `references.bib` beside `main.tex`. Put this entry in it.

```bibtex
@misc{simpleafy,
  author = {Huang, Yifan and {The Simpleafy contributors}},
  title  = {Simpleafy},
  year   = {2026},
  note   = {Version 0.7.2}
}
```

Use this as `main.tex` and press ⌘Enter. Look for `Simpleafy [1]` and a **References** section in the PDF.

```tex
\documentclass{article}
\begin{document}
We used Simpleafy~\cite{simpleafy} to edit the paper.
\bibliographystyle{plain}
\bibliography{references}
\end{document}
```

For a paper that already uses `biblatex`, put `\addbibresource{references.bib}` in the preamble and `\printbibliography` where the list belongs. Keep one bibliography system per paper.

## Import a library

Click **Import references** in the **Citations** header. The filter appears when the project has bibliography entries or citations. Choose an EndNote XML, RIS, BibTeX or Zotero RDF file. With a connected Zotero account, **Import Zotero library** brings in the library in one operation. Entries with a DOI already in the project are skipped.

In a `.bib` file, type `@` at the start of a line to pick an entry type. Tab steps through the fields. The editor marks repeated fields, missing required values and invalid years.

## Share references between projects

Press ⌘K and choose **Add a shared reference to this project**. Use **Edit shared bibliography** to create or edit `~/.simpleafy/library.bib`. Search for a reference and add it to the project without inserting a citation. To cite it immediately, select it from the editor's `@` results.

The project keeps its own copy. A matching key or DOI reuses the existing project entry. [Cloud sync](Integrations.md) can carry the shared library to your other Mac.

## Use Zotero

1. Open Zotero 7 or later. In Zotero's **Settings → Advanced**, enable **Allow other applications on this computer to communicate with Zotero**.
2. In Simpleafy, open **Settings → Integrations → Zotero**. Use **Test connection** and select the libraries to search. For access through zotero.org, enter your user ID and API key.
3. Type `@` in the paper. If several bibliographies are declared, choose which file receives the new entry.

Simpleafy reads Zotero without editing it. Citation keys come from Better BibTeX, Zotero's citation key field, the `Citation Key:` line in Extra, or a generated key, in that order.

Use ⌘K → **Sync Zotero library** to refresh the search results. **Add missing citations from Zotero** looks up keys used in the paper but absent from its bibliography. **Update .bib entries from Zotero** lets you review changed records before replacing local entries.

## Verify an entry

In the **Citations** sidebar, click **Verify bibliography**. Expand **Preflight → References & assets** to see the returned fields and any differences.

| Result | What to check |
| --- | --- |
| Consistent | The returned fields agree. Confirm that the record is the work you cited. |
| Field mismatch | Compare the title, authors, year, venue and DOI. Use **Update from verified record** to apply the returned values, then review the change. |
| Record not found | Check the identifier and title against the published paper. |
| Unverified | Read the reason. A service failure, incomplete record or ambiguous version can leave a citation unresolved. |

Verification reads the bibliography. It sends identifiers and titles to DOI.org, arXiv and Crossref. Turn off **Settings → Integrations → Bibliography → Verify bibliography entries online** to skip those requests in the app and [CLI](cli.md). New and changed entries are also checked after agent turns when online verification is on.

## Clean or freeze the bibliography

In the **Citations** sidebar, click **Clean reference library** and choose a `.bib` file. **Preview changes** saves open files and shows proposed key changes, duplicates and citation rewrites. Review the affected files, then choose **Apply and rewrite citations**. Simpleafy checks that the files still match the preview and backs up the originals.

Automatic cleanup after an agent turn preserves existing keys. It can merge duplicates and update citations within the allowed scope. A merge that needs to rewrite a frozen citation is reported and left for review.

An interrupted turn is not cleaned up when Simpleafy recovers it at the next launch. Run **Clean reference library** yourself, or let the next finished turn clean the file.

For a submission freeze, finish the current agent turn and choose **Freeze bibliography files**. This keeps project bibliographies read-only across restarts. Verification still works. Choose **Unfreeze bibliography files** before applying corrections.

[User guide](README.md) · [Resolve a missing citation](features.md#a-citation-shows-a-question-mark) · [Preflight](Preflight.md)

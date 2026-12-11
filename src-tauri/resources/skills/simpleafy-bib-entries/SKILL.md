---
name: simpleafy-bib-entries
description: Add or correct a BibTeX entry using metadata returned by a citation resolver. Use when a project needs new references, a citation key needs a record, or a bibliography entry has conflicting metadata.
license: MIT
compatibility: Uses the project's bibliography and Simpleafy citation verification. Online resolution requires network permission.
allowed-tools: read_file verify_citation run_command
metadata:
  version: "1.0.0"
  skill-author: Simpleafy
  simpleafy-tier: native
  simpleafy-phase: authoring
  simpleafy-tools: read_file verify_citation run_command
---

# Write a bibliography entry from a resolved record

1. Check the project bibliography for the DOI and citation key. Reuse the existing key when the record is already present.
2. Use `verify_citation` with the supplied DOI and title when available. Inspect the returned title and the version before using the record. Write only metadata supplied by the resolver. Never compose an entry from memory or guess the authors, year, venue or DOI.
3. If resolution fails, network access is disabled, or the preprint and published version cannot be distinguished, report the citation as **unverified** and identify the missing evidence. Leave the unresolved entry out of the bibliography.
4. To check existing entries, run `simpleafy verify-bib references.bib --json` with the project's actual bibliography path and network permission. Review the source, fields and differences for each key. A field mismatch is a proposed correction for the author's review.

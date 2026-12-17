# Check a paper before submission

1. Press ⌘Enter to compile the version you plan to submit.
2. Press ⌘K and run **Checks: Open Preflight Panel**.
3. Expand **Submission readiness** and select a **Publication profile**. For blind review, enable **Privacy & blind review** and check **Anonymous review**.
4. Select the checks you want. Click **Run** on one row or use the button at the top to run all enabled checks.
5. Open a finding to locate it. After editing, compile again and re-run the affected checks.

Results are grouped under **Project & source** and **Compiled output**. If a PDF check says it needs a build, read **Logs**, fix the compile error and run the check again.

## Choose a profile

| Profile | What Simpleafy checks |
| --- | --- |
| General publication | Abstract and exact capitalization of file paths |
| arXiv | Portable filenames, exact paths and figure formats |
| NeurIPS | Anonymous review, embedded fonts, a 9-page main-text limit and a paper checklist |
| ICLR | Anonymous review, embedded fonts and a 10-page main-text limit |
| ICML | Anonymous review, embedded fonts and an 8-page main-text limit |
| IEEE conference / journal | IEEEtran class, keywords, embedded fonts and PDF restrictions |
| ACM conference / journal | acmart class, abstract and keywords |

The three anonymous profiles enable identity checks automatically. Simpleafy compares the **whole PDF** with the main-text limit. When a warning appears, check where the references and appendices begin. A ten-page PDF with eight pages of text and two pages of references can trigger the ICML warning.

## Act on findings

| Check | Where to start |
| --- | --- |
| Compile & layout | Fix the first compiler error, then review missing glyphs, overfull boxes and rerun warnings. |
| References & assets | Follow a missing citation to its key, or check the path and capitalization of a missing figure. For metadata, run [Verify bibliography](Citations.md#verify-an-entry). |
| Submission readiness | Inspect the document class, page count, checklist and source files that would travel with the submission. |
| Privacy & blind review | Check author fields, acknowledgements, PDF metadata, draft comments and private files. |
| Writing style | Choose a writing profile or add a project rule. Review each suggested edit before applying a batch fix. |

**Writing style** can flag spacing, quotation marks, references and equation punctuation. Select text in the editor and choose **Make a style rule** from the context menu to flag a phrase or suggest a replacement. Turning off **Show style underlines in the editor** leaves the Preflight check available.

## Run a consistency check

The five checks above run locally. **Consistency check** sends the assembled manuscript to your configured [Writing AI model](AICopilot.md) when you run it. It reports terminology changes, unsupported claims, repeated wording, passive voice and contradictions. It leaves the source unchanged. A truncation notice means the results cover only the part sent. The check is not offered while [Disable AI](AICopilot.md#turn-ai-off) is on.

[User guide](README.md) · [Export a submission](Export.md) · [Run checks from the terminal](cli.md)

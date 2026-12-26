# Simpleafy glossary

Use these terms in code, tests and documentation. See the [product scope](SPEC.md) for how the features fit together.

## Writing

| Term | Meaning |
| --- | --- |
| CLI agent | A process connected through ACP that can read and edit project files across a turn. |
| Agent panel | The sidebar for sending requests, inspecting the timeline and reviewing changes. |
| Writing AI | A single text request without a tool loop or ongoing conversation. |
| Selection rewrite | An in-place comparison of a selected passage with one proposed replacement. |
| Sentence suggestions | Revisions the author can inspect after confirming the restatement. None is applied by default. |
| Restatement | A short account of the sentence's role in the argument. |
| Annotation only | Sentence feedback that identifies problems without suggesting replacement text. |
| Consistency check | A manual, read-only review of terminology, evidence, repetition, passive voice and contradictions. |
| Inline AI completion | Gray text offered during a pause. Tab accepts it and typing dismisses it. Local LaTeX suggestions work separately. |

## Agent review and recovery

| Term | Meaning |
| --- | --- |
| Turn | One agent request through completion, cancellation or failure and the review that follows. |
| Edit scope | The source range whose edits Simpleafy keeps after the turn. Execution permissions are separate. |
| Scope bar | The control that captures a selection, section, file or the entire project. |
| Intent | The author's description of the goal. It guides the agent without enforcing permissions. |
| Frozen region | Source outside the captured scope. Reconciliation handles changes here after the turn. |
| Change unit | A reviewable piece of LaTeX, such as a command, formula or bibliography entry. |
| Out-of-scope report | The list of reverted changes and files that could not be safely restored. |
| Checkpoint | A recoverable project version, normally saved after a successful build. The temporary snapshot used for agent review has a different lifetime. |

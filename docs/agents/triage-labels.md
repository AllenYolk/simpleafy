# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human decision or implementation (not hands-on acceptance) |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

Edit the "Label in our tracker" column to match whatever vocabulary you actually use.

**No hands-on acceptance gate:** This repository does not gate completion on hands-on device checks, manual GUI walkthroughs, or live Playwright runs. A historical `ready-for-human` label on an issue does **not** mean leaving the ticket in `In Review` waiting for manual acceptance: once non-hands-on changes are merged into `main` and automated checks (lint, typecheck, tests, build, cloud CI) pass, move Project #7 `Status` straight to `Done` and clear `Machine` per `docs/agents/workflow.md` (without editing issue labels or bodies). User feedback from later acceptance testing opens new issues.

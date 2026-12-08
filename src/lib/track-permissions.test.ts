import { describe, expect, it } from "vitest";
import { TRACK_PERMISSIONS, type TrackPermission } from "./track-permissions";

const CONTRACTS: [TrackPermission, string, string][] = [
  [
    "structure",
    "Agent edit · review",
    "Structure track: AI edits within scope. Review or undo per change unit."
  ],
  [
    "paragraph",
    "Preview · accept",
    "Paragraph track: preview only. Nothing writes to source until you accept."
  ],
  [
    "sentence_suggest",
    "Suggest only",
    "Sentence track: restates intent and offers options. Leaves source untouched by default."
  ],
  [
    "sentence_annotate",
    "Annotate only",
    "Sentence track (annotate): flags issues without proposing rewrites."
  ]
];

describe("writing track permission contracts", () => {
  it.each(CONTRACTS)("describes %s without changing its permission boundary", (permission, label, description) => {
    expect(TRACK_PERMISSIONS[permission]).toEqual({ label, description });
  });
});

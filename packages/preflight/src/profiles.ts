export const SUBMISSION_PROFILE_IDS = [
  "generic",
  "arxiv",
  "neurips",
  "iclr",
  "icml",
  "ieee",
  "acm",
] as const;

export type SubmissionProfileId = (typeof SUBMISSION_PROFILE_IDS)[number];

export interface SubmissionProfile {
  id: SubmissionProfileId;
  label: string;
  description: string;
  anonymousByDefault?: boolean;
  source: {
    portableFileNames?: boolean;
    exactCasePaths?: boolean;
    allowedFigureExtensions?: readonly string[];
    recommendedDocumentClasses?: readonly string[];
    requireAbstract?: boolean;
    requireKeywords?: boolean;
    requireChecklist?: boolean;
  };
  pdf: {
    minimumVersion?: string;
    requireEmbeddedFonts?: boolean;
    forbidBookmarks?: boolean;
    forbidLinks?: boolean;
    forbidAttachments?: boolean;
    forbidRestrictions?: boolean;
    maxMainPages?: number;
  };
}

export const SUBMISSION_PROFILES: Record<SubmissionProfileId, SubmissionProfile> = {
  generic: {
    id: "generic",
    label: "General publication",
    description: "Portable source, clean output, complete metadata, and common publication risks.",
    source: { exactCasePaths: true, requireAbstract: true },
    pdf: {},
  },
  arxiv: {
    id: "arxiv",
    label: "arXiv",
    description: "Portable source that can be rebuilt on arXiv's case-sensitive submission system.",
    source: {
      portableFileNames: true,
      exactCasePaths: true,
      allowedFigureExtensions: [".pdf", ".png", ".jpg", ".jpeg", ".gif", ".ps", ".eps"],
      requireAbstract: true,
    },
    pdf: {},
  },
  neurips: {
    id: "neurips",
    label: "NeurIPS (anonymous submission)",
    description: "Double-blind NeurIPS checks: 9-page main-body cap, paper checklist, embedded fonts, and clean source packaging.",
    anonymousByDefault: true,
    source: {
      portableFileNames: true,
      exactCasePaths: true,
      requireAbstract: true,
      requireChecklist: true,
    },
    pdf: {
      requireEmbeddedFonts: true,
      maxMainPages: 9,
    },
  },
  iclr: {
    id: "iclr",
    label: "ICLR (anonymous submission)",
    description: "Double-blind ICLR checks: 10-page main-body cap, embedded fonts, portable source, and blind-review hygiene.",
    anonymousByDefault: true,
    source: {
      portableFileNames: true,
      exactCasePaths: true,
      requireAbstract: true,
    },
    pdf: {
      requireEmbeddedFonts: true,
      maxMainPages: 10,
    },
  },
  icml: {
    id: "icml",
    label: "ICML (anonymous submission)",
    description: "Double-blind ICML checks: 8-page main-body cap, embedded fonts, portable source, and blind-review hygiene.",
    anonymousByDefault: true,
    source: {
      portableFileNames: true,
      exactCasePaths: true,
      requireAbstract: true,
    },
    pdf: {
      requireEmbeddedFonts: true,
      maxMainPages: 8,
    },
  },
  ieee: {
    id: "ieee",
    label: "IEEE conference / journal",
    description: "IEEEtran source plus the PDF constraints checked for IEEE Xplore publication.",
    source: {
      exactCasePaths: true,
      recommendedDocumentClasses: ["IEEEtran"],
      requireAbstract: true,
      requireKeywords: true,
    },
    pdf: {
      minimumVersion: "1.4",
      requireEmbeddedFonts: true,
      forbidBookmarks: true,
      forbidLinks: true,
      forbidAttachments: true,
      forbidRestrictions: true,
    },
  },
  acm: {
    id: "acm",
    label: "ACM conference / journal",
    description: "ACM acmart source structure and publication-ready research metadata.",
    source: {
      exactCasePaths: true,
      recommendedDocumentClasses: ["acmart"],
      requireAbstract: true,
      requireKeywords: true,
    },
    pdf: { requireEmbeddedFonts: true },
  },
};

export function submissionProfile(id: SubmissionProfileId): SubmissionProfile {
  return SUBMISSION_PROFILES[id] ?? SUBMISSION_PROFILES.generic;
}

function skipWhitespace(source: string, from: number): number {
  let cursor = from;
  while (cursor < source.length && /\s/.test(source[cursor])) cursor++;
  return cursor;
}

function skipClassOptions(source: string, from: number): number | null {
  if (source[from] !== "[") return from;
  const optionsEnd = source.indexOf("]", from + 1);
  if (optionsEnd < 0) return null;
  return skipWhitespace(source, optionsEnd + 1);
}

export function extractDocumentClass(source: string): string | null {
  const command = String.raw`\documentclass`;
  let searchFrom = 0;
  while (searchFrom < source.length) {
    const commandAt = source.indexOf(command, searchFrom);
    if (commandAt < 0) return null;
    const cursor = skipClassOptions(source, skipWhitespace(source, commandAt + command.length));
    if (cursor === null) return null;
    if (source[cursor] === "{") {
      const classEnd = source.indexOf("}", cursor + 1);
      if (classEnd < 0) return null;
      return source.slice(cursor + 1, classEnd).trim() || null;
    }
    searchFrom = commandAt + command.length;
  }
  return null;
}

const NEURIPS_PACKAGE = /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bneurips(?:_\d{4})?\b[^}]*\}/i;
const ICLR_PACKAGE = /\\usepackage(?:\[[^\]]*\])?\{[^}]*\biclr\d{4}(?:_conference)?\b[^}]*\}/i;
const ICML_PACKAGE = /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bicml\d{0,4}\b[^}]*\}/i;

export function detectSubmissionProfile(source: string): SubmissionProfileId {
  if (NEURIPS_PACKAGE.test(source)) return "neurips";
  if (ICLR_PACKAGE.test(source)) return "iclr";
  if (ICML_PACKAGE.test(source)) return "icml";
  const className = extractDocumentClass(source)?.toLowerCase();
  if (className === "ieeetran") return "ieee";
  if (className === "acmart") return "acm";
  return "generic";
}

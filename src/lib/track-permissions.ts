import { i18n } from "@/i18n";

export const TRACK_PERMISSIONS = {
  structure: {
    get label() { return i18n.t(($) => $.ai.trackPermissions.structure.label); },
    get description() { return i18n.t(($) => $.ai.trackPermissions.structure.description); },
  },
  paragraph: {
    get label() { return i18n.t(($) => $.ai.trackPermissions.paragraph.label); },
    get description() { return i18n.t(($) => $.ai.trackPermissions.paragraph.description); },
  },
  sentence_suggest: {
    get label() { return i18n.t(($) => $.ai.trackPermissions.sentence_suggest.label); },
    get description() { return i18n.t(($) => $.ai.trackPermissions.sentence_suggest.description); },
  },
  sentence_annotate: {
    get label() { return i18n.t(($) => $.ai.trackPermissions.sentence_annotate.label); },
    get description() { return i18n.t(($) => $.ai.trackPermissions.sentence_annotate.description); },
  },
} as const;

export type TrackPermission = keyof typeof TRACK_PERMISSIONS;

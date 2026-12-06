import { LanguageSupport, StreamLanguage } from "@codemirror/language";
import { json } from "@codemirror/lang-json";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { properties } from "@codemirror/legacy-modes/mode/properties";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { dockerFile } from "@codemirror/legacy-modes/mode/dockerfile";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import type { Extension } from "@codemirror/state";
import { latexLanguage } from "./latex";
import { bibtexLanguage } from "./bibtex";

export function languageForPath(path: string): LanguageSupport | null {
  const p = path.toLowerCase();
  const base = p.slice(p.lastIndexOf("/") + 1);

  if (/\.(tex|latex|sty|cls|ltx)$/.test(p)) return latexLanguage();
  if (p.endsWith(".bib")) return bibtexLanguage();
  if (/\.(json|ipynb)$/.test(p)) return json();
  if (/\.(css|scss)$/.test(p)) return css();
  if (/\.html?$/.test(p)) return html();
  if (/\.[cm]?jsx?$/.test(p)) return javascript({ jsx: p.endsWith("x") });
  if (/\.tsx?$/.test(p)) return javascript({ typescript: true, jsx: p.endsWith("x") });
  if (base === ".gitignore" || base.endsWith(".gitignore") || p.endsWith(".env"))
    return new LanguageSupport(StreamLanguage.define(properties));
  if (/\.(ya?ml)$/.test(p)) return new LanguageSupport(StreamLanguage.define(yaml));
  if (p.endsWith(".toml")) return new LanguageSupport(StreamLanguage.define(toml));
  if (base === "dockerfile" || p.endsWith(".dockerfile"))
    return new LanguageSupport(StreamLanguage.define(dockerFile));
  if (/\.(sh|bash)$/.test(p)) return new LanguageSupport(StreamLanguage.define(shell));

  return null;
}

export function editorLanguageForPath(path: string): Extension {
  return languageForPath(path) ?? [];
}

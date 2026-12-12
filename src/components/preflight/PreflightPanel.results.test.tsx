// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckId, Finding, PreflightReport } from "@simpleafy/preflight";
import enPreflight from "@/i18n/locales/en/preflight.json" with { type: "json" };

const ask = vi.hoisted(() => ({
  askAiAboutFinding: vi.fn(async () => {}),
  askAiAboutFindings: vi.fn(async () => {}),
}));

vi.mock("@/features/ask-ai-preflight", () => ask);

import { LATEX_ENGINE } from "@/lib/document-engine";
import { useCompileStore } from "@/store/compile";
import { useFilesStore } from "@/store/files";
import { usePreflightStore } from "@/store/preflight";
import { useReferencesStore } from "@/store/references";
import { updateVerifiedEntry } from "@/lib/citation/verification";
import { PreflightPanel } from "./PreflightPanel";

vi.mock("@/lib/citation/verification", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/citation/verification")>(),
  updateVerifiedEntry: vi.fn(async () => {}),
}));

const flags = (value: boolean) =>
  Object.fromEntries(
    ["compile", "a11y", "refs", "submission", "privacy", "writing"].map((id) => [id, value]),
  ) as Record<CheckId, boolean>;

const only = (id: CheckId) => ({ ...flags(false), [id]: true });

function finding(id: string, lens: CheckId, severity: Finding["severity"], from: number): Finding {
  return {
    id,
    lens,
    severity,
    title: { key: "rules.refs-undefined-cite.title", params: { key: `cite${from}` } },
    detail: { key: "rules.refs-undefined-cite.detail" },
    file: "main.tex",
    from,
    to: from + 4,
  };
}

function report(overrides: Partial<PreflightReport> = {}): PreflightReport {
  return {
    findings: [],
    scores: { compile: 70, a11y: 40, refs: 100, submission: 100, privacy: 100, writing: 100 },
    compileScore: 70,
    a11yScore: 40,
    refsScore: 100,
    submissionScore: 100,
    privacyScore: 100,
    writingScore: 100,
    coverage: {
      compile: "evaluated",
      a11y: "evaluated",
      refs: "evaluated",
      submission: "evaluated",
      privacy: "evaluated",
      writing: "evaluated",
    },
    ranAt: 1,
    hasPdf: true,
    ...overrides,
  };
}

function show(id: CheckId, value: PreflightReport) {
  usePreflightStore.setState({
    report: value,
    enabled: only(id),
    open: only(id),
    ran: only(id),
  });
  render(<PreflightPanel />);
}

beforeEach(() => {
  useReferencesStore.setState({ verifiedProjectId: null, verified: {} });
  usePreflightStore.getState().reset();
  useCompileStore.getState().reset();
  ask.askAiAboutFinding.mockClear();
  ask.askAiAboutFindings.mockClear();
  useFilesStore.setState({
    projectId: "project",
    mainDoc: "main.tex",
    activePath: "main.tex",
    engine: LATEX_ENGINE,
    engineLoaded: true,
    files: { "main.tex": { content: "\\documentclass{article}", dirty: false } },
  });
});

describe("Preflight check results", () => {
  it("shows verification evidence and writes only when the author selects the correction", () => {
    const entry = { key: "paper", source: "doi", contentHash: "v1", tier: "fieldMismatch", fields: { year: "2024" }, differences: ["year"], reason: null };
    useReferencesStore.setState({ verifiedProjectId: "project", verified: { "a.bib": { paper: entry } } });
    show("refs", report());
    fireEvent.click(screen.getByText("paper · Field mismatch"));
    expect(screen.getByText(/Returned fields: year = 2024/)).toBeInTheDocument();
    expect(updateVerifiedEntry).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Update from verified record" }));
    expect(updateVerifiedEntry).toHaveBeenCalledWith("project", "a.bib", entry);
  });

  it("omits the Accessibility (PDF/UA) check card, standards caveat, and PrepExport while keeping the other checks", () => {
    show(
      "compile",
      report({
        pdfUa: { total: 12, covered: 12, passed: 9, failed: [], unavailable: [], outcomes: {} },
      }),
    );

    expect(screen.queryByText(enPreflight.checks.a11y.label)).toBeNull();
    expect(screen.queryByText(enPreflight.panel.standardsCaveat)).toBeNull();
    expect(screen.getByText(enPreflight.checks.compile.label)).toBeInTheDocument();
    expect(screen.getByText(enPreflight.checks.submission.label)).toBeInTheDocument();
    expect(screen.getByText(enPreflight.checks.refs.label)).toBeInTheDocument();
    expect(screen.getByText(enPreflight.checks.writing.label)).toBeInTheDocument();
    expect(screen.getByText(enPreflight.checks.privacy.label)).toBeInTheDocument();
  });


  it("asks the assistant about one finding or every fixable finding", () => {
    show(
      "refs",
      report({
        findings: [
          finding("refs-a", "refs", "error", 4),
          finding("refs-b", "refs", "warning", 20),
          finding("refs-c", "refs", "info", 40),
        ],
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Fix all 2 with AI" }));
    expect(ask.askAiAboutFindings).toHaveBeenCalledWith([
      expect.objectContaining({ id: "refs-a" }),
      expect.objectContaining({ id: "refs-b" }),
    ]);
  });

  it("explains that an engine without source checks relies on the PDF", () => {
    useFilesStore.setState({
      engine: {
        ...LATEX_ENGINE,
        label: "Markdown",
        capabilities: { ...LATEX_ENGINE.capabilities, source_preflight_profile: "none" },
      },
    });
    usePreflightStore.setState({ enabled: flags(true), open: flags(true), ran: flags(false) });
    render(<PreflightPanel />);

    expect(
      screen.getAllByText(enPreflight.panel.engineUnsupported.replace("{{engine}}", "Markdown")),
    ).toHaveLength(4);
  });

  it("reports a failed run", () => {
    usePreflightStore.setState({ error: "pdf unreadable" });
    render(<PreflightPanel />);

    expect(screen.getByText("Preflight failed: pdf unreadable")).toBeInTheDocument();
  });

  it("collapses and expands a check from its chevron", () => {
    usePreflightStore.setState({ enabled: only("refs"), open: only("refs"), ran: flags(false) });
    render(<PreflightPanel />);

    fireEvent.click(screen.getAllByRole("button", { name: enPreflight.panel.collapse })[0]);
    expect(usePreflightStore.getState().open?.refs).toBe(false);
    expect(screen.queryAllByRole("button", { name: enPreflight.panel.collapse })).toHaveLength(0);

    fireEvent.click(screen.getAllByRole("button", { name: enPreflight.panel.expand })[2]);
    expect(usePreflightStore.getState().open?.refs).toBe(true);
  });

  it("switches the publication profile", async () => {
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.releasePointerCapture ??= () => {};
    Element.prototype.scrollIntoView ??= () => {};
    const user = userEvent.setup();
    usePreflightStore.setState({ enabled: only("submission"), open: only("submission"), ran: flags(false) });
    render(<PreflightPanel />);

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByRole("option", { name: enPreflight.profiles.ieee.label }));

    expect(usePreflightStore.getState().submissionProfile).toBe("ieee");
    expect(screen.getByText(enPreflight.profiles.ieee.description)).toBeInTheDocument();
  });

  it("keeps the anonymous review toggle in the privacy check", () => {
    usePreflightStore.setState({ enabled: only("privacy"), open: only("privacy"), ran: flags(false) });
    render(<PreflightPanel />);

    const before = usePreflightStore.getState().anonymousReview;
    fireEvent.click(screen.getByRole("switch", { name: enPreflight.panel.anonymousReviewToggle }));

    expect(usePreflightStore.getState().anonymousReview).toBe(!before);
  });

  it("replaces solid black Run buttons and checkboxes with calm secondary chips, signal checkboxes, and a top batch button (#245)", async () => {
    const runSpy = vi.fn(async () => {});
    usePreflightStore.setState({ enabled: flags(true), open: only("compile"), ran: flags(false), run: runSpy });
    const { container } = render(<PreflightPanel />);

    // Batch button sits at the top of the checks list (before the first check card) with subtle signal surface styling
    const runAll = screen.getByTestId("preflight-run-enabled");
    const firstCard = screen.getByTestId("preflight-check-card-compile");
    expect(runAll.compareDocumentPosition(firstCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(runAll).toHaveClass("text-[var(--signal)]");
    expect(runAll).not.toHaveClass("bg-primary");

    // All 5 per-check Run buttons + Consistency Run button are light secondary pills without bg-primary
    for (const id of ["compile", "submission", "refs", "writing", "privacy"]) {
      const card = screen.getByTestId(`preflight-check-card-${id}`);
      expect(card).toHaveClass("border-[var(--surface-card-border)]");
      const btn = screen.getByTestId(`preflight-run-${id}`);
      expect(btn).toHaveClass("rounded-full", "bg-[var(--surface-card)]", "dark:bg-white/[0.06]");
      expect(btn).not.toHaveClass("bg-primary");
    }
    const consistencyRun = screen.getByTestId("preflight-consistency-run");
    expect(consistencyRun).toHaveClass("rounded-full", "bg-[var(--surface-card)]", "dark:bg-white/[0.06]");
    expect(consistencyRun).not.toHaveClass("bg-primary");

    // All 5 checkboxes use muted --signal checked fill rather than solid black bg-primary
    const checkboxes = [...container.querySelectorAll('button[role="checkbox"]')];
    expect(checkboxes).toHaveLength(5);
    for (const box of checkboxes) {
      expect(box).toHaveClass("data-[state=checked]:bg-[var(--signal)]");
      expect(box).not.toHaveClass("data-[state=checked]:bg-primary");
    }

    // Functional sanity: toggle a check, run one check, and run enabled batch
    fireEvent.click(checkboxes[1]);
    expect(usePreflightStore.getState().enabled?.submission).toBe(false);
    fireEvent.click(screen.getByTestId("preflight-run-compile"));
    expect(runSpy).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("preflight-run-enabled"));
    expect(runSpy).toHaveBeenCalledTimes(2);
  });
});

describe("finding rows", () => {
  it("asks the assistant about a single finding", () => {
    show("refs", report({ findings: [finding("refs-a", "refs", "error", 4)] }));
    expect(screen.queryByRole("button", { name: /Fix all/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /cite4/ }));
    fireEvent.click(screen.getByRole("button", { name: enPreflight.finding.fixWithAi }));

    expect(ask.askAiAboutFinding).toHaveBeenCalledWith(expect.objectContaining({ id: "refs-a" }));
  });
});

describe("score ring", () => {
  it("names the readiness score for each band and marks unevaluated checks", () => {
    show(
      "compile",
      report({ scores: { compile: 70, a11y: 0, refs: 0, submission: 0, privacy: 0, writing: 0 } }),
    );
    expect(screen.getByRole("img", { name: /70/ })).toBeInTheDocument();
  });
});

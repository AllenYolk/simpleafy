import { describe, expect, it } from "vitest";
import { rewriteChanges } from "./rewrite-changes";

describe("selection rewrite checks", () => {
  it("ignores wording around unchanged quantities, formulas and keys", () => {
    expect(rewriteChanges(
      "We ran 10 trials at 2 ms with $x$ and \\cite{Doe2025}.",
      "The 10 tests took 2 ms using $x$ per \\cite{Doe2025}.",
    )).toBeNull();
  });

  it.each([
    ["-2.50\\%", "+2.50\\%"],
    ["+.5%", "−.5%"],
    ["1.2e-3 kg", "1.2e-3 mg"],
    ["5\\,ms", "5\\,s"],
    ["$5$ ms", "$5$ s"],
    ["5\\,\\mathrm{ms}", "5\\,\\mathrm{s}"],
    ["$5%$", "$6%$"],
    ["8m/s", "8km/s"],
    ["\\SI{3}{\\milli\\second}", "\\SI{3}{\\second}"],
    ["\\ref{fig:2}", "\\ref{fig:3}"],
    ["\\label{tab:1}", "\\label{tab:2}"],
    ["$x^2$", "$x^3$"],
    ["\\(x\\)", "\\(y\\)"],
    ["\\[a=b\\]", "\\[b=a\\]"],
    ["$$a+b$$", "$$a-b$$"],
    ["\\begin{align*}x&=2\\end{align*}", "\\begin{align*}x&=4\\end{align*}"],
  ])("shows %s and %s as complete items", (before, after) => {
    expect(rewriteChanges(before, after)).toEqual({ before, after });
  });

  it("counts repeated values and preserves their order", () => {
    expect(rewriteChanges("2 ms and 2 ms", "2 ms")).toEqual({ before: "2 ms", after: "" });
    expect(rewriteChanges("2", "2 and 2")).toEqual({ before: "", after: "2" });
    expect(rewriteChanges("2 then 3", "3 then 2")).toEqual({ before: "2 · 3", after: "3 · 2" });
  });

  it("keeps numbers inside keys and math out of the data, even after a percentage", () => {
    expect(rewriteChanges(
      "10% \\citep[see]{A,2024:b} \\cref{fig:1,tab:2} $x+2$",
      "10% \\citep[see]{A,2025:c} \\cref{fig:1,tab:2} $x+2$",
    )).toEqual({ before: "\\citep{2024:b}", after: "\\citep{2025:c}" });
  });
});

import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import { scanMathEnvironments, scanMathExpressions } from "./math-source";

function sources(source: string, format: "latex" | "markdown", options: { from?: number; to?: number; excluded?: { from: number; to: number }[]; pandoc?: boolean } = {}) {
  return scanMathExpressions(source, { format, ...options }).map((expression) =>
    expression.status === "complete" ? expression.source : `${expression.source}…`,
  );
}

describe("scanMathExpressions", () => {
  it("keeps fenced and escaped Markdown out of math results", () => {
    const source = "Before \\$x and `$y$`\n\n```text\n$z$\n```\n\nAfter $a$.";

    expect(scanMathExpressions(source, { format: "markdown" })).toMatchObject([
      { body: "a", delimiter: "$", status: "complete" },
    ]);
  });

  it("scans a frame-sized plain streaming tail without quadratic line-prefix work", () => {
    const source = "A long prose line without math. ".repeat(800);
    scanMathExpressions(source, { format: "markdown" });
    const startedAt = performance.now();
    for (let iteration = 0; iteration < 20; iteration++) {
      scanMathExpressions(source, { format: "markdown" });
    }

    expect(performance.now() - startedAt).toBeLessThan(750);
  });
});

describe("scanMathExpressions for Markdown", () => {
  it("recognises every delimiter and marks display math", () => {
    const found = scanMathExpressions("$a$ $$b$$ \\(c\\) \\[d\\]", { format: "markdown" });
    expect(found.map((expression) => [expression.body, expression.delimiter, expression.display])).toEqual([
      ["a", "$", false],
      ["b", "$$", true],
      ["c", "\\(", false],
      ["d", "\\[", true],
    ]);
  });

  it("treats unmatched currency as text but keeps a complete number expression", () => {
    expect(sources("the $20$ case", "markdown")).toEqual(["$20$"]);
    expect(sources("pay $20 now", "markdown")).toEqual([]);
  });

  it("requires a dollar to touch its content on both sides", () => {
    expect(sources("a $ b$ and $c $ d", "markdown")).toEqual(["$c $ d…"]);
    expect(sources("$a$1 then $b$", "markdown")).toEqual(["$a$1 then $b$"]);
  });

  it("stops an unclosed expression at the end of its line", () => {
    expect(sources("start $x + y\nnext", "markdown")).toEqual(["$x + y…"]);
    expect(sources("$$ open\n$$", "markdown")).toEqual(["$$ open\n$$"]);
    expect(sources("tail $$x", "markdown")).toEqual(["$$x…"]);
  });

  it("skips tilde fences, longer closing fences and unclosed fences", () => {
    expect(sources("~~~\n$a$\n~~~~\n$b$", "markdown")).toEqual(["$b$"]);
    expect(sources("```\n$a$\n~~~\n$b$\n```\n$c$", "markdown")).toEqual(["$c$"]);
    expect(sources("```\n$a$", "markdown")).toEqual([]);
    expect(sources("```", "markdown")).toEqual([]);
    expect(sources("    ```\n$a$", "markdown")).toEqual(["$a$"]);
  });

  it("skips inline code including unterminated runs", () => {
    expect(sources("``code $a$`` then $b$", "markdown")).toEqual(["$b$"]);
    expect(sources("`open $a$\n$b$", "markdown")).toEqual(["$b$"]);
    expect(sources("`open $a$", "markdown")).toEqual([]);
  });

  it("skips link destinations, HTML tags, comments and bare URLs", () => {
    expect(sources("[x](http://a/$b$(c)\\)d) $e$", "markdown")).toEqual(["$e$"]);
    expect(sources("[x](a $b$\n$c$", "markdown")).toEqual(["$c$"]);
    expect(sources("[x](unclosed $b$", "markdown")).toEqual([]);
    expect(sources("<span title=\"$a$\"> $b$", "markdown")).toEqual(["$b$"]);
    expect(sources("a < b $c$ and <x\n$d$>", "markdown")).toEqual(["$c$", "$d$"]);
    expect(sources("<!-- $a$ --> $b$ <!-- $c$", "markdown")).toEqual(["$b$"]);
    expect(sources("see https://x.org/$a$ and www.y.org/$b$ and hello $c$", "markdown")).toEqual(["$c$"]);
  });

  it("resumes inside a URL whose prefix is excluded and keeps absolute offsets in a scan window", () => {
    const text = "ignore $x$ 😀 https://test/$hidden$ WWW.test/$seen$ \\(also\\) tail $y$";
    const found = scanMathExpressions(text, {
      format: "markdown",
      from: text.indexOf("😀"),
      to: text.indexOf(" tail"),
      excluded: [{ from: text.indexOf("WWW"), to: text.indexOf("/$seen$") }],
    });
    expect(found.map(({ source, from }) => [source, from])).toEqual([
      ["$seen$", text.indexOf("$seen$")],
      ["\\(also\\)", text.indexOf("\\(also")],
    ]);
  });

  it("respects excluded ranges and the scan window", () => {
    const source = "$a$ $b$ $c$";
    expect(sources(source, "markdown", { excluded: [{ from: 4, to: 7 }, { from: 0, to: 1 }] })).toEqual(["$c$"]);
    expect(sources(source, "markdown", { from: 4, to: 7 })).toEqual(["$b$"]);
    expect(sources(source, "markdown", { from: 3, excluded: [{ from: 50, to: 60 }, { from: 0, to: 2 }] })).toEqual([
      "$b$",
      "$c$",
    ]);
    expect(sources("$a + b$", "markdown", { excluded: [{ from: 6, to: 7 }] })).toEqual(["$a + b$…"]);
  });
});

describe("scanMathExpressions for Pandoc Markdown", () => {
  it("reads only dollar delimiters, like Pandoc's tex_math_dollars", () => {
    expect(sources("$a$ $$b$$ \\(c\\) \\[d\\] see \\[1\\] here", "markdown", { pandoc: true })).toEqual(["$a$", "$$b$$"]);
  });

  it("never reads math across a blank line", () => {
    expect(sources("see $a here\n\nmiddle\n\nand b$ end", "markdown", { pandoc: true })).toEqual(["$a here…"]);
    expect(sources("$$a\n \t\nb and $c$", "markdown", { pandoc: true })).toEqual(["$$a…", "$c$"]);
    expect(sources("$a\nb$ and $$c\nd$$", "markdown", { pandoc: true })).toEqual(["$a\nb$", "$$c\nd$$"]);
  });
});

describe("scanMathExpressions for LaTeX", () => {
  it("skips comments but not escaped percent signs", () => {
    expect(sources("% $a$\n$b$ \\% $c$", "latex")).toEqual(["$b$", "$c$"]);
    expect(sources("text % $a$", "latex")).toEqual([]);
  });

  it("does not close math inside a comment", () => {
    expect(sources("$a % $\nb$", "latex")).toEqual(["$a % $\nb$"]);
  });

  it("skips verbatim commands and environments", () => {
    expect(sources("\\verb|$a$| \\verb*+$b$+ $c$", "latex")).toEqual(["$c$"]);
    expect(sources("\\verb $a$", "latex")).toEqual(["$a$"]);
    expect(sources("\\verb", "latex")).toEqual([]);
    expect(sources("\\verb|$a$", "latex")).toEqual([]);
    expect(sources("\\\\verb|$a$|", "latex")).toEqual(["$a$"]);
    expect(sources("\\begin{lstlisting}$a$\\end{lstlisting}$b$", "latex")).toEqual(["$b$"]);
    expect(sources("\\begin{verbatim*}\n$a$", "latex")).toEqual([]);
    expect(sources("\\\\begin{verbatim}$a$", "latex")).toEqual(["$a$"]);
  });

  it("ignores escaped delimiters and doubled dollars", () => {
    expect(sources("\\$a\\$ \\\\(b\\) $$c$$ $$$d", "latex")).toEqual(["$$c$$"]);
    expect(sources("$$a$$$ b", "latex")).toEqual(["$$a$$$ b…"]);
  });
});

describe("scanMathEnvironments", () => {
  it("finds closed display math environments and skips the rest", () => {
    const text = String.raw`\begin{equation}a\end{equation} \begin{itemize}b\end{itemize} \\begin{gather}c\end{gather} \begin{align*}d\end{align*} \begin{multline}open`;
    expect(scanMathEnvironments(text).map(({ source }) => source)).toEqual([
      String.raw`\begin{equation}a\end{equation}`,
      String.raw`\begin{align*}d\end{align*}`,
    ]);
    const [first] = scanMathEnvironments(text);
    expect(text.slice(first.from, first.to)).toBe(first.source);
  });
});

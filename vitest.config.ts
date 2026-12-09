import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@simpleafy/latex": path.resolve(__dirname, "./packages/latex/src"),
      "@simpleafy/wysiwyg": path.resolve(__dirname, "./packages/wysiwyg/src"),
      "@simpleafy/ai-core": path.resolve(__dirname, "./packages/ai-core/src"),
      "@simpleafy/backend-port": path.resolve(__dirname, "./packages/backend-port/src"),
      "@simpleafy/compile-port/testing": path.resolve(__dirname, "./packages/compile-port/src/testing.ts"),
      "@simpleafy/compile-port": path.resolve(__dirname, "./packages/compile-port/src"),
      "@simpleafy/editor": path.resolve(__dirname, "./packages/editor/src"),
      "@simpleafy/ai-tools": path.resolve(__dirname, "./packages/ai-tools/src"),
      "@simpleafy/preflight": path.resolve(__dirname, "./packages/preflight/src"),
      "@simpleafy/registry": path.resolve(__dirname, "./packages/registry/src"),
      "@simpleafy/workspace": path.resolve(__dirname, "./packages/workspace/src"),
      "@simpleafy/i18n-contract": path.resolve(__dirname, "./packages/i18n-contract/src"),
      "@simpleafy/search-query": path.resolve(__dirname, "./packages/search-query/src"),
      "@simpleafy/snippets": path.resolve(__dirname, "./packages/snippets/src"),
      "@simpleafy/templates": path.resolve(__dirname, "./packages/templates/src"),
      "@simpleafy/preview": path.resolve(__dirname, "./packages/preview/src"),
      "@simpleafy/latex-intelligence": path.resolve(__dirname, "./packages/latex-intelligence/src"),
      "@simpleafy/conversion-registry": path.resolve(__dirname, "./packages/conversion-registry/src"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "packages/**/*.test.ts", "packages/**/*.test.tsx"],
    setupFiles: ["./vitest.setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["lcov"],
      reportsDirectory: "coverage/frontend",
      include: ["src/**/*.{ts,tsx}", "packages/*/src/**/*.{ts,tsx}"],
      exclude: [
        "**/*.test.{ts,tsx}",
        "**/tests/**",
        "**/*.d.ts",
        "src/main.tsx",
        "src/developer/**",
        "src/lib/e2e-probe.ts",
        "src/lib/e2e-import-registry.ts",
      ],
      ...(process.env.SIMPLEAFY_COVERAGE_SHARD === "1"
        ? {}
        : { thresholds: { lines: 98, branches: 92, functions: 96, statements: 96 } }),
    },
  },
});

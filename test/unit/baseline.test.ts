import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  computeFindingFingerprint,
  createBaselineFromPages,
  diffPagesAgainstBaseline,
  loadBaseline,
  saveBaseline,
} from "../../src/baseline.ts";
import type { PageScanResult } from "../../src/types.ts";

function makePage(selectors: string[]): PageScanResult {
  return {
    route: "/",
    url: "http://127.0.0.1:4000/",
    viewport: "desktop",
    httpStatus: 200,
    title: "Demo",
    lang: "en",
    durationMs: 120,
    passedRules: 30,
    incompleteRules: 0,
    findings: [
      {
        route: "/",
        url: "http://127.0.0.1:4000/",
        viewport: "desktop",
        engine: "axe-core",
        ruleId: "image-alt",
        impact: "critical",
        help: "Images must have alternate text",
        description: "desc",
        helpUrl: "https://dequeuniversity.com/rules/axe/4.13/image-alt",
        wcag: ["1.1.1"],
        standards: [],
        totalElements: selectors.length,
        nodes: selectors.map((selector) => ({
          fingerprint: computeFindingFingerprint("/", "desktop", "image-alt", selector),
          selector,
          html: `<img src="a.png">`,
          fix: "Add alt attribute",
          impact: "critical",
        })),
      },
    ],
  };
}

test("computeFindingFingerprint normalizes whitespace and case", () => {
  const a = computeFindingFingerprint("/", "desktop", "image-alt", "MAIN > IMG:nth-child(1)");
  const b = computeFindingFingerprint("/", "desktop", "image-alt", "  main  >  img:nth-child(1) ");
  assert.equal(a, b);
  assert.equal(a.length, 16);
});

test("baseline ratchet separates known, new, and fixed findings cleanly", () => {
  const dir = mkdtempSync(join(tmpdir(), "euroa11y-baseline-"));
  const file = join(dir, ".euroa11y-baseline.json");
  try {
    const initial = makePage(["img#hero", "img#promo"]);
    const baseline = createBaselineFromPages([initial], "2026-12-07T00:00:00.000Z");
    saveBaseline(file, baseline);

    const loaded = loadBaseline(file);
    assert.equal(loaded.entries.length, 2);

    // img#promo fixed, img#new-banner added, img#hero still present
    const next = makePage(["img#hero", "img#new-banner"]);
    const diff = diffPagesAgainstBaseline([next], loaded, file);
    assert.equal(diff.knownNodeCount, 1);
    assert.equal(diff.newNodeCount, 1);
    assert.equal(diff.fixedCount, 1);
    assert.equal(diff.newFindings[0]?.nodes[0]?.selector, "img#new-banner");
    assert.equal(diff.fixedEntries[0]?.selector, "img#promo");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

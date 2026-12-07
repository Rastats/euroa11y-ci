import assert from "node:assert/strict";
import test from "node:test";
import { PR_COMMENT_MARKER, renderMarkdownReport } from "../../src/reporters/markdown.ts";
import { buildSarifReport } from "../../src/reporters/sarif.ts";
import { validateTargetUrl } from "../../src/scanner.ts";
import type { ScanReport } from "../../src/types.ts";

const SAMPLE_REPORT: ScanReport = {
  tool: { name: "euroa11y-ci", version: "0.1.0", axeVersion: "4.13.0", browser: "/usr/bin/google-chrome" },
  scannedAt: "2026-12-07T19:00:00.000Z",
  target: { kind: "dir", value: "dist" },
  standardsEnabled: ["en-301-549", "rgaa-4.1.2"],
  failOn: "minor",
  status: "fail",
  summary: {
    pagesScanned: 1,
    totalRuleFindings: 1,
    totalViolatingNodes: 1,
    byImpact: { critical: 0, serious: 1, moderate: 0, minor: 0 },
    newViolatingNodes: null,
    knownViolatingNodes: null,
    fixedBaselineNodes: null,
  },
  pages: [
    {
      route: "/checkout/",
      url: "http://127.0.0.1:4123/checkout/",
      viewport: "desktop",
      httpStatus: 200,
      title: "Checkout",
      lang: "en",
      durationMs: 250,
      passedRules: 40,
      incompleteRules: 0,
      findings: [
        {
          route: "/checkout/",
          url: "http://127.0.0.1:4123/checkout/",
          viewport: "desktop",
          engine: "axe-core",
          ruleId: "color-contrast",
          impact: "serious",
          help: "Elements must meet minimum color contrast ratio thresholds",
          description: "Ensures contrast ratio meets WCAG 2 AA minimum thresholds",
          helpUrl: "https://dequeuniversity.com/rules/axe/4.13/color-contrast",
          wcag: ["1.4.3"],
          standards: [
            { standardId: "en-301-549", standardName: "EN 301 549", criterionId: "9.1.4.3", title: "Contrast (minimum)" },
            { standardId: "rgaa-4.1.2", standardName: "RGAA 4.1.2", criterionId: "3.2", title: "Contraste" },
          ],
          totalElements: 1,
          nodes: [
            {
              fingerprint: "abcdef0123456789",
              selector: "p.price",
              html: '<p class="price">19 EUR</p>',
              fix: "Increase contrast to at least 4.5:1",
              impact: "serious",
            },
          ],
        },
      ],
    },
  ],
};

test("buildSarifReport outputs valid SARIF 2.1.0 with rules, results, and fingerprints", () => {
  const sarif = buildSarifReport(SAMPLE_REPORT) as {
    version: string;
    $schema: string;
    runs: Array<{
      tool: { driver: { name: string; rules: Array<{ id: string }> } };
      results: Array<{ ruleId: string; level: string; partialFingerprints: { primaryLocationLineHash: string } }>;
    }>;
  };
  assert.equal(sarif.version, "2.1.0");
  assert.match(sarif.$schema, /sarif-2\.1\.0/);
  assert.equal(sarif.runs[0]?.tool.driver.name, "euroa11y-ci");
  assert.equal(sarif.runs[0]?.tool.driver.rules[0]?.id, "color-contrast");
  assert.equal(sarif.runs[0]?.results[0]?.level, "error");
  assert.equal(sarif.runs[0]?.results[0]?.partialFingerprints.primaryLocationLineHash, "abcdef0123456789");
});

test("renderMarkdownReport includes sticky PR marker, standards, and disclaimer", () => {
  const md = renderMarkdownReport(SAMPLE_REPORT);
  assert.ok(md.startsWith(PR_COMMENT_MARKER));
  assert.ok(md.includes("EN-301-549 9.1.4.3"));
  assert.ok(md.includes("RGAA-4.1.2 3.2"));
  assert.ok(md.includes("not a legal compliance claim"));
});

test("validateTargetUrl blocks SSRF private/local targets unless allowLocalhost is true", async () => {
  await assert.rejects(() => validateTargetUrl("http://127.0.0.1:8080/", false), /private|local/i);
  await assert.rejects(() => validateTargetUrl("http://localhost:3000/", false), /local/i);
  await assert.rejects(() => validateTargetUrl("http://169.254.169.254/latest/meta-data/", false), /private/i);
  await assert.rejects(() => validateTargetUrl("file:///etc/passwd", true), /protocol/i);
  const ok = await validateTargetUrl("http://127.0.0.1:3000/test", true);
  assert.equal(ok.hostname, "127.0.0.1");
});

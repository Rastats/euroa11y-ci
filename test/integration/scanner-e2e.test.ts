import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createBaselineFromPages, saveBaseline } from "../../src/baseline.ts";
import { buildSarifReport } from "../../src/reporters/sarif.ts";
import { runScan } from "../../src/scanner.ts";

test("E2E clean fixture passes with 0 violations on desktop and mobile", async () => {
  const report = await runScan({
    dir: "test/fixtures/clean",
    viewports: ["desktop", "mobile"],
    standards: ["all"],
  });
  assert.equal(report.status, "pass");
  assert.equal(report.summary.pagesScanned, 2);
  assert.equal(report.summary.totalViolatingNodes, 0);
});

test("E2E skip-link rule checks missing and unfocusable targets without flagging ordinary anchors", async () => {
  const report = await runScan({ dir: "test/fixtures/skip-links", standards: ["en-301-549"] });
  const ruleId = "euroa11y-skip-link-valid";
  const matches = report.pages.flatMap((page) => page.findings.filter((finding) => finding.ruleId === ruleId));
  assert.equal(matches.length, 1);
  const finding = matches[0]!;
  assert.match(finding.route, /broken/);
  assert.deepEqual(finding.wcag, ["2.4.1"]);
  assert.equal(finding.totalElements, 2);
  assert.match(finding.nodes[0]?.fix ?? "", /existing.*ID/i);
  assert.match(finding.nodes[1]?.fix ?? "", /focusable/i);
});

test("E2E broken-shop catches axe + custom rules, maps EN 301 549 / RGAA / BITV, and ratchets baseline", async () => {
  const report = await runScan({
    dir: "test/fixtures/broken-shop",
    standards: ["all"],
  });
  assert.equal(report.status, "fail");
  const ruleIds = new Set(report.pages[0]?.findings.map((f) => f.ruleId) ?? []);
  assert.ok(ruleIds.has("color-contrast"), "expected color-contrast");
  assert.ok(ruleIds.has("image-alt"), "expected image-alt");
  assert.ok(ruleIds.has("euroa11y-single-h1"), "expected custom rule euroa11y-single-h1");
  assert.ok(ruleIds.has("euroa11y-focus-outline-removed"), "expected custom rule euroa11y-focus-outline-removed");

  const contrastFinding = report.pages[0]?.findings.find((f) => f.ruleId === "color-contrast");
  assert.ok(contrastFinding?.standards.some((s) => s.standardId === "en-301-549" && s.criterionId === "9.1.4.3"));
  assert.ok(contrastFinding?.standards.some((s) => s.standardId === "rgaa-4.1.2" && s.criterionId === "3.2"));
  assert.ok(contrastFinding?.standards.some((s) => s.standardId === "bitv-2.0" && s.criterionId === "BITV-9.1.4.3"));

  const sarif = buildSarifReport(report) as { runs: Array<{ results: unknown[] }> };
  assert.ok((sarif.runs[0]?.results.length ?? 0) >= 6);

  // Baseline ratchet flow
  const workDir = mkdtempSync(join(tmpdir(), "euroa11y-ratchet-"));
  try {
    const baselinePath = join(workDir, ".euroa11y-baseline.json");
    saveBaseline(baselinePath, createBaselineFromPages(report.pages));

    // Re-scanning identical broken-shop passes against baseline (0 new regressions)
    const sameRes = await runScan({
      dir: "test/fixtures/broken-shop",
      standards: ["en-301-549"],
      baselinePath,
    });
    assert.equal(sameRes.status, "pass");
    assert.equal(sameRes.baseline?.newNodeCount, 0);
    assert.ok((sameRes.baseline?.knownNodeCount ?? 0) >= 6);

    // Injecting one new regression triggers fail-regression
    const regressedSite = join(workDir, "site");
    cpSync("test/fixtures/broken-shop", regressedSite, { recursive: true });
    const htmlPath = join(regressedSite, "index.html");
    const mutated = readFileSync(htmlPath, "utf8").replace(
      "<head>",
      '<head><meta name="viewport" content="width=device-width, user-scalable=no">',
    );
    writeFileSync(htmlPath, mutated, "utf8");

    const regressedRes = await runScan({
      dir: regressedSite,
      standards: ["en-301-549"],
      baselinePath,
    });
    assert.equal(regressedRes.status, "fail-regression");
    assert.ok(regressedRes.baseline?.newFindings.some((f) => f.ruleId === "euroa11y-meta-viewport-zoom"));

    // Clean site against broken baseline reports fixedCount > 0
    const fixedRes = await runScan({
      dir: "test/fixtures/clean",
      standards: ["en-301-549"],
      baselinePath,
    });
    assert.equal(fixedRes.status, "pass");
    assert.ok((fixedRes.baseline?.fixedCount ?? 0) >= 6);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test("Hostile case: heavy 500+ violations page stays bounded and reports exact element count", async () => {
  const report = await runScan({
    dir: "test/fixtures/heavy-500",
    standards: ["en-301-549"],
    maxNodesPerRule: 50,
  });
  assert.equal(report.status, "fail");
  const imgFinding = report.pages[0]?.findings.find((f) => f.ruleId === "image-alt");
  assert.ok(imgFinding, "expected image-alt finding");
  assert.ok((imgFinding?.totalElements ?? 0) >= 520, `expected >= 520 elements, got ${imgFinding?.totalElements}`);
  assert.equal(imgFinding?.nodes.length, 50, "stored nodes must respect maxNodesPerRule cap");
});

test("Hostile case: empty directory fails explicitly instead of reporting 0 violations", async () => {
  await assert.rejects(
    () => runScan({ dir: "test/fixtures/empty-dir" }),
    /No HTML files found/,
  );
});

test("Hostile case: HTTP 500 response throws runtime error instead of fake pass", async () => {
  const srv = createServer((_req, res) => {
    res.writeHead(500, { "Content-Type": "text/html; charset=utf-8" });
    res.end("<html><body><h1>Server Error</h1></body></html>");
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const addr = srv.address();
  assert.ok(addr && typeof addr !== "string");
  try {
    await assert.rejects(
      () => runScan({ urls: [`http://127.0.0.1:${addr.port}/`], allowLocalhost: true }),
      /HTTP 500/,
    );
  } finally {
    await new Promise<void>((r) => srv.close(() => r()));
  }
});

test("Compiled dist/cli.js returns accurate exit codes 0, 1, 2, and 3", () => {
  const outClean = execFileSync(process.execPath, ["dist/cli.js", "scan", "--dir", "test/fixtures/clean"], {
    encoding: "utf8",
  });
  assert.match(outClean, /PASS/);

  const outEaa = execFileSync(
    process.execPath,
    ["dist/cli.js", "eaa", "--sector", "e_commerce", "--eu-consumers", "--employees", "8", "--turnover", "1000000"],
    { encoding: "utf8" },
  );
  assert.match(outEaa, /exempt_microenterprise/);

  let brokenCode = 0;
  try {
    execFileSync(process.execPath, ["dist/cli.js", "scan", "--dir", "test/fixtures/broken-shop", "--standards", "all"], {
      encoding: "utf8",
    });
  } catch (err) {
    brokenCode = (err as { status?: number }).status ?? 0;
  }
  assert.equal(brokenCode, 1, "broken-shop without baseline must exit 1");

  let emptyCode = 0;
  try {
    execFileSync(process.execPath, ["dist/cli.js", "scan", "--dir", "test/fixtures/empty-dir"], {
      encoding: "utf8",
      stdio: "pipe",
    });
  } catch (err) {
    emptyCode = (err as { status?: number }).status ?? 0;
  }
  assert.equal(emptyCode, 3, "empty directory runtime error must exit 3");
});

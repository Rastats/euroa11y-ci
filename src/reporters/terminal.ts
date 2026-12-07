import type { ScanReport } from "../types.ts";

export function renderTerminalReport(report: ScanReport): string {
  const lines: string[] = [];
  const verdict =
    report.status === "pass"
      ? "PASS"
      : report.status === "fail-regression"
        ? "FAIL (NEW REGRESSIONS)"
        : "FAIL";

  lines.push(
    `euroa11y-ci v${report.tool.version} — ${verdict}`,
    `Target: ${report.target.kind}=${report.target.value} | Pages: ${report.summary.pagesScanned} | Standards: ${report.standardsEnabled.join(", ") || "wcag-2.2-aa"}`,
    `Violations: ${report.summary.totalViolatingNodes} total (critical=${report.summary.byImpact.critical}, serious=${report.summary.byImpact.serious}, moderate=${report.summary.byImpact.moderate}, minor=${report.summary.byImpact.minor})`,
  );

  if (report.baseline) {
    lines.push(
      `Baseline (${report.baseline.baselinePath}): new=${report.baseline.newNodeCount}, known=${report.baseline.knownNodeCount}, fixed=${report.baseline.fixedCount}`,
    );
  }

  const findingsToShow = report.baseline
    ? report.baseline.newFindings
    : report.pages.flatMap((p) => p.findings);

  if (findingsToShow.length > 0) {
    lines.push("");
    for (const f of findingsToShow.slice(0, 40)) {
      const stdTags = f.standards
        .slice(0, 4)
        .map((s) => `${s.standardId}:${s.criterionId}`)
        .join(", ");
      const wcagTag = f.wcag.length > 0 ? `WCAG ${f.wcag.join(",")}` : "a11y";
      lines.push(
        `  [${f.impact.toUpperCase()}] ${f.route} (${f.viewport}) :: ${f.ruleId} — ${f.help} (${f.totalElements} el.) [${wcagTag}${stdTags ? ` | ${stdTags}` : ""}]`,
      );
      for (const node of f.nodes.slice(0, 3)) {
        lines.push(`      -> ${node.selector}${node.fix ? ` : ${node.fix}` : ""}`);
      }
      if (f.totalElements > 3) {
        lines.push(`      -> (+${f.totalElements - 3} more element(s))`);
      }
    }
    if (findingsToShow.length > 40) {
      lines.push(`  … ${findingsToShow.length - 40} additional finding(s) omitted.`);
    }
  }

  return `${lines.join("\n")}\n`;
}

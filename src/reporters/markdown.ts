import type { Finding, ScanReport } from "../types.ts";

export const PR_COMMENT_MARKER = "<!-- euroa11y-ci-report -->";

function esc(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function formatStandards(finding: Finding): string {
  const parts: string[] = [];
  if (finding.wcag.length > 0) {
    parts.push(`WCAG ${finding.wcag.join(", ")}`);
  }
  const byStd = new Map<string, string[]>();
  for (const ref of finding.standards) {
    const list = byStd.get(ref.standardId) ?? [];
    list.push(ref.criterionId);
    byStd.set(ref.standardId, list);
  }
  for (const [stdId, ids] of byStd) {
    const shown = ids.slice(0, 3).join(", ");
    const extra = ids.length > 3 ? ` (+${ids.length - 3})` : "";
    parts.push(`${stdId.toUpperCase()} ${shown}${extra}`);
  }
  return parts.join(" · ") || "—";
}

function renderFindingsTable(findings: readonly Finding[], maxRows = 30): string[] {
  const lines: string[] = [
    "| Route | Impact | Rule & Fix | Standards |",
    "|---|---|---|---|",
  ];
  for (const f of findings.slice(0, maxRows)) {
    const sample = f.nodes[0];
    const selectorNote = sample ? ` \`${esc(sample.selector)}\`` : "";
    const countNote = f.totalElements > 1 ? ` (${f.totalElements} elements)` : "";
    lines.push(
      `| \`${esc(f.route)}\` (${f.viewport}) | **${f.impact}** | [\`${esc(f.ruleId)}\`](${f.helpUrl}) — ${esc(f.help)}${countNote}${selectorNote} | ${esc(formatStandards(f))} |`,
    );
  }
  if (findings.length > maxRows) {
    lines.push(`| … | — | ${findings.length - maxRows} additional finding(s) omitted; inspect SARIF/JSON output | — |`);
  }
  return lines;
}

/**
 * Renders a concise, sticky GitHub Pull Request comment in Markdown.
 */
export function renderMarkdownReport(report: ScanReport): string {
  const statusHeadline =
    report.status === "pass"
      ? "✅ **EuroA11y CI passed**"
      : report.status === "fail-regression"
        ? "❌ **EuroA11y CI failed — new accessibility regressions detected**"
        : "❌ **EuroA11y CI failed — accessibility violations detected**";

  const lines: string[] = [
    PR_COMMENT_MARKER,
    `### ${statusHeadline}`,
    "",
    `Scanned **${report.summary.pagesScanned}** page view(s) with WCAG 2.2 AA (\`axe-core ${report.tool.axeVersion}\`) + EuroA11y checks · Standards: \`${report.standardsEnabled.join(", ") || "wcag-2.2-aa"}\`.`,
    "",
  ];

  if (report.baseline) {
    lines.push(
      "| Metric | Count |",
      "|---|---:|",
      `| New regressions | **${report.baseline.newNodeCount}** |`,
      `| Known baseline items | ${report.baseline.knownNodeCount} |`,
      `| Fixed since baseline | ${report.baseline.fixedCount} |`,
      "",
    );

    if (report.baseline.newFindings.length > 0) {
      lines.push("#### New regressions", "", ...renderFindingsTable(report.baseline.newFindings), "");
    } else {
      lines.push("No new accessibility regressions introduced against the baseline.", "");
    }

    if (report.baseline.fixedCount > 0) {
      lines.push(
        `🎉 **${report.baseline.fixedCount}** baseline issue(s) were fixed. Run \`euroa11y-ci scan --update-baseline ${report.baseline.baselinePath}\` to ratchet the baseline tighter.`,
        "",
      );
    }

    if (report.baseline.knownFindings.length > 0) {
      lines.push(
        `<details><summary>Known baseline debt (${report.baseline.knownNodeCount} elements across ${report.baseline.knownFindings.length} rule hits)</summary>`,
        "",
        ...renderFindingsTable(report.baseline.knownFindings, 20),
        "",
        "</details>",
        "",
      );
    }
  } else {
    const allFindings = report.pages.flatMap((p) => p.findings);
    lines.push(
      "| Severity | Elements |",
      "|---|---:|",
      `| Critical | ${report.summary.byImpact.critical} |`,
      `| Serious | ${report.summary.byImpact.serious} |`,
      `| Moderate | ${report.summary.byImpact.moderate} |`,
      `| Minor | ${report.summary.byImpact.minor} |`,
      "",
    );

    if (allFindings.length > 0) {
      lines.push(...renderFindingsTable(allFindings), "");
    } else {
      lines.push("0 automated WCAG 2.2 AA violations detected.", "");
    }
  }

  lines.push(
    "<sub>Automated checks detect a subset of accessibility issues; a clean CI run is not a legal compliance claim under the EAA or RGAA without manual keyboard & screen-reader testing.</sub>",
  );

  return `${lines.join("\n")}\n`;
}

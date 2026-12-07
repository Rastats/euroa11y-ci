import type { Finding, Impact, ScanReport } from "../types.ts";

function sarifLevel(impact: Impact): "error" | "warning" | "note" {
  if (impact === "critical" || impact === "serious") return "error";
  if (impact === "moderate") return "warning";
  return "note";
}

function artifactUriForRoute(route: string): string {
  const cleaned = route.replace(/^\/+/, "");
  if (!cleaned) return "index.html";
  if (cleaned.endsWith("/")) return `${cleaned}index.html`;
  return cleaned;
}

/**
 * Generates an OASIS SARIF 2.1.0 log compatible with GitHub Code Scanning (Security tab).
 * When a baseline is active, emits new regressions only by default (or all findings if `includeKnown` is true).
 */
export function buildSarifReport(report: ScanReport, options: { includeKnown?: boolean } = {}): Record<string, unknown> {
  const findings: Finding[] =
    report.baseline && !options.includeKnown
      ? report.baseline.newFindings
      : report.pages.flatMap((p) => p.findings);

  const rulesMap = new Map<string, Record<string, unknown>>();
  const results: Array<Record<string, unknown>> = [];

  for (const f of findings) {
    if (!rulesMap.has(f.ruleId)) {
      const tags = [
        "accessibility",
        "wcag22-aa",
        ...f.wcag.map((sc) => `wcag-${sc}`),
        ...f.standards.map((s) => `${s.standardId}:${s.criterionId}`),
      ];
      rulesMap.set(f.ruleId, {
        id: f.ruleId,
        name: f.ruleId,
        shortDescription: { text: f.help },
        fullDescription: { text: f.description || f.help },
        helpUri: f.helpUrl,
        defaultConfiguration: { level: sarifLevel(f.impact) },
        properties: {
          tags: [...new Set(tags)],
          precision: "high",
          "security-severity": f.impact === "critical" ? "9.0" : f.impact === "serious" ? "7.0" : f.impact === "moderate" ? "5.0" : "3.0",
        },
      });
    }

    const stdSummary =
      f.standards.length > 0
        ? ` | Standards: ${f.standards
            .slice(0, 6)
            .map((s) => `${s.standardId.toUpperCase()} ${s.criterionId}`)
            .join(", ")}`
        : "";
    const wcagSummary = f.wcag.length > 0 ? `WCAG ${f.wcag.join(", ")}` : "Accessibility";

    for (const node of f.nodes) {
      results.push({
        ruleId: f.ruleId,
        level: sarifLevel(node.impact),
        message: {
          text: `[${f.viewport}] ${f.help} (${wcagSummary}${stdSummary}). Element: ${node.selector}${node.fix ? ` — ${node.fix}` : ""}`,
        },
        locations: [
          {
            physicalLocation: {
              artifactLocation: {
                uri: artifactUriForRoute(f.route),
              },
              region: {
                startLine: 1,
                snippet: { text: node.html || node.selector },
              },
            },
            logicalLocations: [
              {
                name: node.selector,
                fullyQualifiedName: `${f.route} [${f.viewport}] ${node.selector}`,
                kind: "element",
              },
            ],
          },
        ],
        partialFingerprints: {
          primaryLocationLineHash: node.fingerprint,
        },
        properties: {
          route: f.route,
          viewport: f.viewport,
          impact: node.impact,
          wcag: f.wcag,
          standards: f.standards.map((s) => `${s.standardId}:${s.criterionId}`),
        },
      });
    }
  }

  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "euroa11y-ci",
            version: report.tool.version,
            informationUri: "https://github.com/Rastats/euroa11y-ci",
            rules: [...rulesMap.values()],
          },
        },
        results,
      },
    ],
  };
}

export const IMPACTS = ["critical", "serious", "moderate", "minor"] as const;
export type Impact = (typeof IMPACTS)[number];

export type ViewportName = "desktop" | "mobile";

export interface StandardRef {
  standardId: string;
  standardName: string;
  criterionId: string;
  title: string;
}

export interface ViolationNode {
  fingerprint: string;
  selector: string;
  html: string;
  fix: string;
  impact: Impact;
}

export interface Finding {
  route: string;
  url: string;
  viewport: ViewportName;
  engine: "axe-core" | "euroa11y";
  ruleId: string;
  impact: Impact;
  help: string;
  description: string;
  helpUrl: string;
  wcag: string[];
  standards: StandardRef[];
  totalElements: number;
  nodes: ViolationNode[];
}

export interface PageScanResult {
  route: string;
  url: string;
  viewport: ViewportName;
  httpStatus: number | null;
  title: string;
  lang: string;
  durationMs: number;
  passedRules: number;
  incompleteRules: number;
  findings: Finding[];
}

export interface BaselineEntry {
  fingerprint: string;
  route: string;
  viewport: ViewportName;
  ruleId: string;
  selector: string;
  impact: Impact;
}

export interface BaselineFile {
  schemaVersion: 1;
  tool: "euroa11y-ci";
  generatedAt: string;
  entries: BaselineEntry[];
}

export interface BaselineDiff {
  baselinePath: string;
  newFindings: Finding[];
  knownFindings: Finding[];
  fixedEntries: BaselineEntry[];
  newNodeCount: number;
  knownNodeCount: number;
  fixedCount: number;
}

export interface ScanSummary {
  pagesScanned: number;
  totalRuleFindings: number;
  totalViolatingNodes: number;
  byImpact: Record<Impact, number>;
  newViolatingNodes: number | null;
  knownViolatingNodes: number | null;
  fixedBaselineNodes: number | null;
}

export interface ScanReport {
  tool: {
    name: "euroa11y-ci";
    version: string;
    axeVersion: string;
    browser: string;
  };
  scannedAt: string;
  target: {
    kind: "dir" | "urls";
    value: string;
  };
  standardsEnabled: string[];
  failOn: Impact;
  status: "pass" | "fail" | "fail-regression";
  summary: ScanSummary;
  baseline?: BaselineDiff;
  pages: PageScanResult[];
}

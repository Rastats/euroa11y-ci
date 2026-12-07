export { resolveBrowserExecutable, type BrowserResolution } from "./browser.ts";
export {
  computeFindingFingerprint,
  createBaselineFromPages,
  diffPagesAgainstBaseline,
  loadBaseline,
  saveBaseline,
} from "./baseline.ts";
export { CUSTOM_RULES, runCustomRules, type CustomRuleMetadata, type CustomRuleResult } from "./custom-rules.ts";
export { checkEaaScope, EAA_SECTORS, EAA_VERDICTS, type EaaInput, type EaaResult, type EaaSector, type EaaVerdict } from "./eaa.ts";
export { upsertPrComment, type PrCommentParams } from "./github-pr.ts";
export { PR_COMMENT_MARKER, renderMarkdownReport } from "./reporters/markdown.ts";
export { buildSarifReport } from "./reporters/sarif.ts";
export { renderTerminalReport } from "./reporters/terminal.ts";
export { runScan, TOOL_VERSION, validateTargetUrl, type ScanOptions } from "./scanner.ts";
export {
  defaultStandardsDir,
  loadAllStandards,
  mapStandardsForFinding,
  selectStandards,
  validateStandardPack,
  type LoadedStandard,
  type StandardCriterion,
  type StandardPack,
} from "./standards.ts";
export { discoverHtmlRoutes, startStaticServer, type StaticSiteServer } from "./static-server.ts";
export {
  IMPACTS,
  type BaselineDiff,
  type BaselineEntry,
  type BaselineFile,
  type Finding,
  type Impact,
  type PageScanResult,
  type ScanReport,
  type ScanSummary,
  type StandardRef,
  type ViewportName,
  type ViolationNode,
} from "./types.ts";
export { compareCriteria, criteriaFromAxeTags, describeWcag, WCAG_CRITERIA, WCAG22_AA_TAGS } from "./wcag.ts";

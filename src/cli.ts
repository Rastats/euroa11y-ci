#!/usr/bin/env node
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { createBaselineFromPages, saveBaseline } from "./baseline.ts";
import { checkEaaScope, EAA_SECTORS, type EaaSector } from "./eaa.ts";
import { upsertPrComment } from "./github-pr.ts";
import { renderMarkdownReport } from "./reporters/markdown.ts";
import { buildSarifReport } from "./reporters/sarif.ts";
import { renderTerminalReport } from "./reporters/terminal.ts";
import { runScan, TOOL_VERSION } from "./scanner.ts";
import { loadAllStandards } from "./standards.ts";
import { IMPACTS, type Impact, type ViewportName } from "./types.ts";

const HELP_TEXT = `euroa11y-ci v${TOOL_VERSION} — Zero-SaaS WCAG 2.2 AA & European Accessibility Act CI gate

Usage:
  euroa11y-ci scan --dir <path> [options]
  euroa11y-ci scan <url...> [options]
  euroa11y-ci eaa --sector <sector> [--eu-consumers] [--employees <n>] [--turnover <eur>] [--balance-sheet <eur>] [--public-body] [--json]
  euroa11y-ci standards [--json]

Scan options:
  --dir <path>              Serve and scan a local static build folder (e.g. dist/, _site/, out/)
  --routes <list>           Comma-separated routes to scan inside --dir (default: auto-discover HTML)
  --max-routes <n>          Max auto-discovered HTML routes (default: 50)
  --standards <list>        EU standards to map: en-301-549,rgaa-4.1.2,bitv-2.0,all,none (default: en-301-549)
  --mobile                  Also scan mobile viewport (390x844) alongside desktop (1280x800)
  --mobile-only             Scan mobile viewport (390x844) only
  --best-practices          Include axe-core best-practice rules
  --no-custom-rules         Disable EuroA11y custom WCAG 2.2 checks (headings, focus outlines, viewport zoom, skip links)
  --fail-on <impact>        Minimum severity to fail: critical | serious | moderate | minor (default: minor)
  --baseline <file>         Fail only on new regressions not present in baseline JSON
  --update-baseline <file>  Write current findings as a baseline file (exits 0)
  --sarif <file>            Write SARIF 2.1.0 report for GitHub Code Scanning
  --markdown <file>         Write PR-ready Markdown report
  --json                    Print full JSON report to stdout
  --allow-localhost         Allow scanning localhost / 127.0.0.1 URLs
  --browser <path>          Explicit Chrome / Chromium / Edge binary path
  --timeout <ms>            Per-page timeout in ms (default: 25000)
  --comment-pr              Post/update sticky PR comment (requires GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER)
  --github-output           Write GitHub Action outputs to $GITHUB_OUTPUT

Exit codes:
  0  Pass (or baseline updated)
  1  Violations found (standard mode)
  2  New accessibility regressions found (baseline mode)
  3  Runtime / configuration error
`;

function parseCsv(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function writeFileEnsureDir(filePath: string, content: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
}

function writeGithubOutputs(outputs: Record<string, string | number>): void {
  const outFile = process.env.GITHUB_OUTPUT;
  if (!outFile) return;
  const lines = Object.entries(outputs).map(([k, v]) => `${k}=${String(v)}`);
  appendFileSync(outFile, `${lines.join("\n")}\n`, "utf8");
}

async function handleScan(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      dir: { type: "string" },
      routes: { type: "string" },
      "max-routes": { type: "string" },
      standards: { type: "string" },
      mobile: { type: "boolean", default: false },
      "mobile-only": { type: "boolean", default: false },
      "best-practices": { type: "boolean", default: false },
      "no-custom-rules": { type: "boolean", default: false },
      "fail-on": { type: "string" },
      baseline: { type: "string" },
      "update-baseline": { type: "string" },
      sarif: { type: "string" },
      markdown: { type: "string" },
      json: { type: "boolean", default: false },
      "allow-localhost": { type: "boolean", default: false },
      browser: { type: "string" },
      timeout: { type: "string" },
      "comment-pr": { type: "boolean", default: false },
      "github-output": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help) {
    console.log(HELP_TEXT);
    return 0;
  }

  const failOnRaw = values["fail-on"] ?? "minor";
  if (!IMPACTS.includes(failOnRaw as Impact)) {
    throw new Error(`Invalid --fail-on value '${failOnRaw}'. Expected one of: ${IMPACTS.join(", ")}`);
  }

  const viewports: ViewportName[] = values["mobile-only"]
    ? ["mobile"]
    : values.mobile
      ? ["desktop", "mobile"]
      : ["desktop"];

  const maxRoutes = values["max-routes"] ? Number.parseInt(values["max-routes"], 10) : 50;
  const timeoutMs = values.timeout ? Number.parseInt(values.timeout, 10) : 25_000;
  if (!Number.isInteger(maxRoutes) || maxRoutes <= 0) throw new Error("--max-routes must be a positive integer.");
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000) throw new Error("--timeout must be >= 1000 ms.");

  const standards = values.standards ? parseCsv(values.standards) : ["en-301-549"];
  const routes = parseCsv(values.routes);

  const report = await runScan({
    ...(values.dir ? { dir: values.dir } : { urls: positionals }),
    ...(routes.length > 0 ? { routes } : {}),
    maxRoutes,
    viewports,
    standards,
    bestPractices: Boolean(values["best-practices"]),
    customRules: !values["no-custom-rules"],
    failOn: failOnRaw as Impact,
    ...(values.baseline && !values["update-baseline"] ? { baselinePath: values.baseline } : {}),
    allowLocalhost: Boolean(values["allow-localhost"]),
    ...(values.browser ? { browserPath: values.browser } : {}),
    timeoutMs,
  });

  if (values["update-baseline"]) {
    const baselineFile = createBaselineFromPages(report.pages);
    saveBaseline(values["update-baseline"], baselineFile);
    console.error(`Updated baseline ${values["update-baseline"]} (${baselineFile.entries.length} entries).`);
  }

  if (values.sarif) {
    const sarif = buildSarifReport(report);
    writeFileEnsureDir(values.sarif, `${JSON.stringify(sarif, null, 2)}\n`);
  }

  const markdown = renderMarkdownReport(report);
  if (values.markdown) {
    writeFileEnsureDir(values.markdown, markdown);
  }

  if (values["comment-pr"]) {
    const token = process.env.GITHUB_TOKEN;
    const repository = process.env.GITHUB_REPOSITORY;
    const prRaw = process.env.PR_NUMBER ?? process.env.GITHUB_PR_NUMBER;
    const prNumber = prRaw ? Number.parseInt(prRaw, 10) : NaN;
    if (!token || !repository || !Number.isInteger(prNumber) || prNumber <= 0) {
      throw new Error("--comment-pr requires GITHUB_TOKEN, GITHUB_REPOSITORY, and PR_NUMBER environment variables.");
    }
    const res = await upsertPrComment({ token, repository, prNumber, body: markdown });
    console.error(`PR comment ${res.action} (id=${res.id}).`);
  }

  if (values["github-output"]) {
    writeGithubOutputs({
      status: values["update-baseline"] ? "pass" : report.status,
      "pages-scanned": report.summary.pagesScanned,
      "total-violations": report.summary.totalViolatingNodes,
      "new-violations": report.baseline ? report.baseline.newNodeCount : report.summary.totalViolatingNodes,
      "fixed-violations": report.baseline ? report.baseline.fixedCount : 0,
      "sarif-file": values.sarif ?? "",
      "markdown-file": values.markdown ?? "",
    });
  }

  if (values.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    process.stdout.write(renderTerminalReport(report));
  }

  if (values["update-baseline"]) return 0;
  if (report.status === "pass") return 0;
  if (report.status === "fail-regression") return 2;
  return 1;
}

function handleEaa(argv: string[]): number {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    options: {
      sector: { type: "string" },
      "eu-consumers": { type: "boolean", default: false },
      "public-body": { type: "boolean", default: false },
      employees: { type: "string" },
      turnover: { type: "string" },
      "balance-sheet": { type: "string" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help || !values.sector) {
    console.log(`Usage: euroa11y-ci eaa --sector <${EAA_SECTORS.join("|")}> [--eu-consumers] [--employees <n>] [--turnover <eur>] [--balance-sheet <eur>] [--public-body] [--json]`);
    return values.help ? 0 : 3;
  }
  if (!EAA_SECTORS.includes(values.sector as EaaSector)) {
    throw new Error(`Unknown --sector '${values.sector}'. Expected one of: ${EAA_SECTORS.join(", ")}`);
  }

  const num = (v: string | undefined, name: string): number | undefined => {
    if (v === undefined) return undefined;
    const parsed = Number(v);
    if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${name} must be a non-negative number.`);
    return parsed;
  };

  const employees = num(values.employees, "--employees");
  const annualTurnoverEur = num(values.turnover, "--turnover");
  const balanceSheetEur = num(values["balance-sheet"], "--balance-sheet");

  const result = checkEaaScope({
    sector: values.sector as EaaSector,
    sellsToEuConsumers: Boolean(values["eu-consumers"]),
    publicBody: Boolean(values["public-body"]),
    ...(employees !== undefined ? { employees } : {}),
    ...(annualTurnoverEur !== undefined ? { annualTurnoverEur } : {}),
    ...(balanceSheetEur !== undefined ? { balanceSheetEur } : {}),
  });

  if (values.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`EAA Verdict: ${result.verdict}`);
    for (const reason of result.reasons) console.log(`- ${reason}`);
    console.log(`Note: ${result.disclaimer}`);
  }
  return 0;
}

function handleStandards(argv: string[]): number {
  const { values } = parseArgs({
    args: argv,
    allowPositionals: false,
    options: {
      json: { type: "boolean", default: false },
    },
  });
  const packs = loadAllStandards().map((s) => ({
    id: s.pack.id,
    name: s.pack.name,
    jurisdiction: s.pack.jurisdiction,
    version: s.pack.version,
    wcagBase: s.pack.wcagBase,
    criteriaCount: s.pack.criteria.length,
    sourceUrl: s.pack.sourceUrl,
  }));
  if (values.json) {
    console.log(JSON.stringify(packs, null, 2));
  } else {
    for (const p of packs) {
      console.log(`${p.id.padEnd(14)} [${p.jurisdiction}] v${p.version} (${p.criteriaCount} criteria, WCAG ${p.wcagBase}) — ${p.name}`);
    }
  }
  return 0;
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const first = argv[0];
  if (!first || first === "help" || first === "--help" || first === "-h") {
    console.log(HELP_TEXT);
    return 0;
  }
  if (first === "version" || first === "--version" || first === "-v") {
    console.log(TOOL_VERSION);
    return 0;
  }
  if (first === "eaa") return handleEaa(argv.slice(1));
  if (first === "standards") return handleStandards(argv.slice(1));
  if (first === "scan") return handleScan(argv.slice(1));
  return handleScan(argv);
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith("cli.ts") || process.argv[1].endsWith("cli.js") || process.argv[1].endsWith("euroa11y-ci"));

if (isDirectRun) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      console.error(`euroa11y-ci error: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 3;
    });
}

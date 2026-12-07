import { lookup } from "node:dns/promises";
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import { createRequire } from "node:module";
import type { AxeResults, Result as AxeResult } from "axe-core";
import { chromium, type Browser } from "playwright-core";
import { computeFindingFingerprint, diffPagesAgainstBaseline, loadBaseline } from "./baseline.ts";
import { resolveBrowserExecutable } from "./browser.ts";
import { runCustomRules } from "./custom-rules.ts";
import { mapStandardsForFinding, selectStandards } from "./standards.ts";
import { startStaticServer } from "./static-server.ts";
import {
  IMPACTS,
  type Finding,
  type Impact,
  type PageScanResult,
  type ScanReport,
  type ViolationNode,
  type ViewportName,
} from "./types.ts";
import { criteriaFromAxeTags, WCAG22_AA_TAGS } from "./wcag.ts";

export const TOOL_VERSION = "0.1.0";

const require = createRequire(import.meta.url);
const AXE_SOURCE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const AXE_VERSION = (require("axe-core/package.json") as { version: string }).version;

const VIEWPORTS: Record<ViewportName, { width: number; height: number }> = {
  desktop: { width: 1280, height: 800 },
  mobile: { width: 390, height: 844 },
};

const IMPACT_RANK: Record<Impact, number> = {
  critical: 0,
  serious: 1,
  moderate: 2,
  minor: 3,
};

export interface ScanOptions {
  /** Local static build directory to serve and scan (mutually exclusive with `urls`). */
  dir?: string;
  /** Explicit URLs to scan (mutually exclusive with `dir`). */
  urls?: string[];
  /** Optional explicit list of routes when scanning `dir` (e.g. `["/", "/pricing/"]`). */
  routes?: string[];
  /** Maximum HTML routes auto-discovered in `dir`. Default: 50. */
  maxRoutes?: number;
  /** Viewports to scan. Default: `["desktop"]`. */
  viewports?: ViewportName[];
  /** Standard pack IDs (`en-301-549`, `rgaa-4.1.2`, `bitv-2.0`, `all`, `none`). Default: `["en-301-549"]`. */
  standards?: string[];
  /** Include axe-core best-practice rules in addition to WCAG 2.2 AA. */
  bestPractices?: boolean;
  /** Run EuroA11y modular custom rules (headings, focus outlines, viewport zoom, skip links). Default: true. */
  customRules?: boolean;
  /** Minimum impact level that triggers a failing exit status. Default: `"minor"`. */
  failOn?: Impact;
  /** Optional path to `.euroa11y-baseline.json` to fail only on new regressions. */
  baselinePath?: string;
  /** Allow scanning `localhost` / `127.0.0.1` URLs when using `urls`. Default: false. */
  allowLocalhost?: boolean;
  /** Explicit Chromium/Chrome/Edge executable path. */
  browserPath?: string;
  /** Per-page navigation timeout in ms. Default: 25_000. */
  timeoutMs?: number;
  /** Maximum nodes stored per rule per page (bounded for memory safety). Default: 200. */
  maxNodesPerRule?: number;
}

function clip(value: string, max: number): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function normalizeImpact(value: string | null | undefined): Impact {
  return IMPACTS.find((i) => i === value) ?? "moderate";
}

function impactMeetsThreshold(impact: Impact, threshold: Impact): boolean {
  return IMPACT_RANK[impact] <= IMPACT_RANK[threshold];
}

function isPrivateIp(ip: string): boolean {
  if (ip === "::1" || ip === "::" || ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80:")) return true;
  const v4Match = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  const addr = v4Match?.[1] ?? ip;
  const parts = addr.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a = 0, b = 0] = parts;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export async function validateTargetUrl(rawUrl: string, allowLocalhost: boolean): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported URL protocol '${parsed.protocol}' (only http/https allowed): ${rawUrl}`);
  }
  const host = parsed.hostname.toLowerCase();
  const isLocalName = host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local");
  if (!allowLocalhost) {
    if (isLocalName) {
      throw new Error(`Refusing local host '${host}' without --allow-localhost.`);
    }
    if (isIP(host)) {
      if (isPrivateIp(host)) {
        throw new Error(`Refusing private/reserved IP '${host}' without --allow-localhost.`);
      }
    } else {
      const records = await lookup(host, { all: true }).catch(() => {
        throw new Error(`Could not resolve host '${host}'.`);
      });
      for (const rec of records) {
        if (isPrivateIp(rec.address)) {
          throw new Error(`Host '${host}' resolved to private IP '${rec.address}'; pass --allow-localhost if intentional.`);
        }
      }
    }
  }
  return parsed;
}

function formatSelector(target: unknown): string {
  if (!Array.isArray(target)) return "document";
  const joined = target
    .slice(0, 10)
    .map((part) => (Array.isArray(part) ? part.slice(0, 10).map(String).join(" >>> ") : String(part)))
    .join(" | ");
  return clip(joined.replace(/`/g, "'"), 180) || "document";
}

function formatFix(summary: string | undefined): string {
  if (!summary) return "";
  return clip(
    summary
      .slice(0, 2000)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .join(" "),
    280,
  );
}

function detectBotShell(title: string, bodySnippet: string, status: number | null): string | null {
  const hay = `${title} ${bodySnippet}`.toLowerCase();
  if (status === 403 || status === 429 || status === 503) {
    if (hay.includes("just a moment") || hay.includes("cloudflare") || hay.includes("attention required")) {
      return `Blocked by bot protection (HTTP ${status})`;
    }
  }
  if (hay.includes("just a moment...") && hay.includes("enable javascript and cookies")) {
    return "Blocked by Cloudflare anti-bot interstitial";
  }
  return null;
}

async function scanSinglePage(
  browser: Browser,
  params: {
    route: string;
    url: string;
    viewport: ViewportName;
    axeTags: string[];
    customRules: boolean;
    standards: ReturnType<typeof selectStandards>;
    timeoutMs: number;
    maxNodesPerRule: number;
  },
): Promise<PageScanResult> {
  const started = Date.now();
  const context = await browser.newContext({
    viewport: VIEWPORTS[params.viewport],
    serviceWorkers: "block",
  });
  try {
    const page = await context.newPage();
    const response = await page.goto(params.url, {
      waitUntil: "domcontentloaded",
      timeout: params.timeoutMs,
    });
    await page.waitForLoadState("load", { timeout: Math.min(8_000, params.timeoutMs) }).catch(() => undefined);

    const httpStatus = response ? response.status() : null;
    const contentType = response?.headers()["content-type"] ?? "";
    if (contentType && !contentType.toLowerCase().includes("text/html") && !contentType.toLowerCase().includes("application/xhtml")) {
      throw new Error(`Target ${params.url} returned non-HTML Content-Type: ${contentType}`);
    }

    const meta = await page.evaluate(() => ({
      title: document.title ?? "",
      lang: document.documentElement.getAttribute("lang") ?? "",
      snippet: (document.body?.innerText ?? "").slice(0, 400),
    }));

    const botError = detectBotShell(meta.title, meta.snippet, httpStatus);
    if (botError) {
      throw new Error(`${botError} at ${params.url}`);
    }
    if (httpStatus !== null && httpStatus >= 400) {
      throw new Error(`Target ${params.url} returned HTTP ${httpStatus}`);
    }

    await page.addScriptTag({ content: AXE_SOURCE });
    const axeResults = await page.evaluate(
      (tags: string[]): Promise<AxeResults> =>
        // @ts-expect-error axe injected into window
        window.axe.run(document, {
          runOnly: { type: "tag", values: tags },
          resultTypes: ["violations", "incomplete", "passes"],
        }),
      params.axeTags,
    );

    const findings: Finding[] = [];

    for (const v of axeResults.violations as AxeResult[]) {
      const ruleImpact = normalizeImpact(v.impact);
      const wcag = criteriaFromAxeTags(v.tags);
      const standards = mapStandardsForFinding(params.standards, wcag, v.tags);
      const nodes: ViolationNode[] = v.nodes.slice(0, params.maxNodesPerRule).map((node) => {
        const selector = formatSelector(node.target);
        return {
          fingerprint: computeFindingFingerprint(params.route, params.viewport, v.id, selector),
          selector,
          html: clip(node.html ?? "", 200),
          fix: formatFix(node.failureSummary),
          impact: normalizeImpact(node.impact ?? ruleImpact),
        };
      });

      findings.push({
        route: params.route,
        url: params.url,
        viewport: params.viewport,
        engine: "axe-core",
        ruleId: v.id,
        impact: ruleImpact,
        help: v.help,
        description: v.description,
        helpUrl: v.helpUrl,
        wcag,
        standards,
        totalElements: v.nodes.length,
        nodes,
      });
    }

    if (params.customRules) {
      const customResults = await runCustomRules(page, params.maxNodesPerRule);
      for (const cr of customResults) {
        const standards = mapStandardsForFinding(params.standards, cr.rule.wcag, []);
        const nodes: ViolationNode[] = cr.hits.map((hit) => ({
          fingerprint: computeFindingFingerprint(params.route, params.viewport, cr.rule.id, hit.selector),
          selector: hit.selector,
          html: hit.html,
          fix: hit.fix,
          impact: cr.rule.impact,
        }));
        findings.push({
          route: params.route,
          url: params.url,
          viewport: params.viewport,
          engine: "euroa11y",
          ruleId: cr.rule.id,
          impact: cr.rule.impact,
          help: cr.rule.help,
          description: cr.rule.description,
          helpUrl: cr.rule.helpUrl,
          wcag: cr.rule.wcag,
          standards,
          totalElements: cr.totalElements,
          nodes,
        });
      }
    }

    findings.sort(
      (a, b) => IMPACT_RANK[a.impact] - IMPACT_RANK[b.impact] || a.ruleId.localeCompare(b.ruleId),
    );

    return {
      route: params.route,
      url: params.url,
      viewport: params.viewport,
      httpStatus,
      title: meta.title,
      lang: meta.lang,
      durationMs: Date.now() - started,
      passedRules: axeResults.passes.length,
      incompleteRules: axeResults.incomplete.length,
      findings,
    };
  } finally {
    await context.close();
  }
}

export async function runScan(options: ScanOptions): Promise<ScanReport> {
  if (!options.dir && (!options.urls || options.urls.length === 0)) {
    throw new Error("Provide either a local directory (--dir) or at least one URL.");
  }
  if (options.dir && options.urls && options.urls.length > 0) {
    throw new Error("Provide either --dir or explicit URLs, not both.");
  }

  const viewports: ViewportName[] = options.viewports && options.viewports.length > 0 ? options.viewports : ["desktop"];
  const standards = selectStandards(options.standards ?? ["en-301-549"]);
  const failOn: Impact = options.failOn ?? "minor";
  const timeoutMs = options.timeoutMs ?? 25_000;
  const maxNodesPerRule = options.maxNodesPerRule ?? 200;
  const customRules = options.customRules ?? true;
  const axeTags: string[] = [...WCAG22_AA_TAGS, ...(options.bestPractices ? ["best-practice"] : [])];

  const resolvedBrowser = resolveBrowserExecutable(options.browserPath);
  const baseline = options.baselinePath ? loadBaseline(options.baselinePath) : undefined;

  let staticSrv: Awaited<ReturnType<typeof startStaticServer>> | undefined;
  const targets: Array<{ route: string; url: string }> = [];

  try {
    if (options.dir) {
      staticSrv = await startStaticServer(options.dir, { maxRoutes: options.maxRoutes ?? 50 });
      const routes = options.routes && options.routes.length > 0 ? options.routes : staticSrv.routes;
      if (routes.length === 0) {
        throw new Error(`No HTML files found in directory: ${options.dir}`);
      }
      for (const route of routes) {
        const cleanRoute = route.startsWith("/") ? route : `/${route}`;
        targets.push({ route: cleanRoute, url: `${staticSrv.origin}${cleanRoute}` });
      }
    } else {
      for (const rawUrl of options.urls!) {
        const parsed = await validateTargetUrl(rawUrl, options.allowLocalhost ?? false);
        const route = `${parsed.pathname}${parsed.search}` || "/";
        targets.push({ route, url: parsed.toString() });
      }
    }

    const browser = await chromium.launch({ executablePath: resolvedBrowser.executablePath, headless: true });
    const pages: PageScanResult[] = [];
    try {
      for (const target of targets) {
        for (const viewport of viewports) {
          pages.push(
            await scanSinglePage(browser, {
              route: target.route,
              url: target.url,
              viewport,
              axeTags,
              customRules,
              standards,
              timeoutMs,
              maxNodesPerRule,
            }),
          );
        }
      }
    } finally {
      await browser.close();
    }

    const byImpact: Record<Impact, number> = { critical: 0, serious: 0, moderate: 0, minor: 0 };
    let totalRuleFindings = 0;
    let totalViolatingNodes = 0;
    let failingRawNodes = 0;

    for (const page of pages) {
      totalRuleFindings += page.findings.length;
      for (const f of page.findings) {
        totalViolatingNodes += f.totalElements;
        byImpact[f.impact] += f.totalElements;
        if (impactMeetsThreshold(f.impact, failOn)) {
          failingRawNodes += f.totalElements;
        }
      }
    }

    const baselineDiff = baseline && options.baselinePath ? diffPagesAgainstBaseline(pages, baseline, options.baselinePath) : undefined;

    let status: ScanReport["status"] = "pass";
    if (baselineDiff) {
      const failingNew = baselineDiff.newFindings.some((f) => impactMeetsThreshold(f.impact, failOn));
      status = failingNew ? "fail-regression" : "pass";
    } else if (failingRawNodes > 0) {
      status = "fail";
    }

    const report: ScanReport = {
      tool: {
        name: "euroa11y-ci",
        version: TOOL_VERSION,
        axeVersion: AXE_VERSION,
        browser: resolvedBrowser.executablePath,
      },
      scannedAt: new Date().toISOString(),
      target: options.dir
        ? { kind: "dir", value: options.dir }
        : { kind: "urls", value: options.urls!.join(", ") },
      standardsEnabled: standards.map((s) => s.pack.id),
      failOn,
      status,
      summary: {
        pagesScanned: pages.length,
        totalRuleFindings,
        totalViolatingNodes,
        byImpact,
        newViolatingNodes: baselineDiff ? baselineDiff.newNodeCount : null,
        knownViolatingNodes: baselineDiff ? baselineDiff.knownNodeCount : null,
        fixedBaselineNodes: baselineDiff ? baselineDiff.fixedCount : null,
      },
      ...(baselineDiff ? { baseline: baselineDiff } : {}),
      pages,
    };

    return report;
  } finally {
    await staticSrv?.close();
  }
}

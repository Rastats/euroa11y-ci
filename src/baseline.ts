import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { BaselineDiff, BaselineEntry, BaselineFile, Finding, PageScanResult, ViewportName } from "./types.ts";

/**
 * Generates a stable, deterministic fingerprint for one violating element on a route/viewport.
 * Independent of volatile text changes so baseline ratchets remain low-noise across PRs.
 */
export function computeFindingFingerprint(
  route: string,
  viewport: ViewportName,
  ruleId: string,
  selector: string,
): string {
  const normalizedSelector = selector.replace(/\s+/g, " ").trim().toLowerCase();
  const payload = `${route}|${viewport}|${ruleId}|${normalizedSelector}`;
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

export function createBaselineFromPages(pages: readonly PageScanResult[], generatedAt = new Date().toISOString()): BaselineFile {
  const byFingerprint = new Map<string, BaselineEntry>();

  for (const page of pages) {
    for (const finding of page.findings) {
      for (const node of finding.nodes) {
        if (!byFingerprint.has(node.fingerprint)) {
          byFingerprint.set(node.fingerprint, {
            fingerprint: node.fingerprint,
            route: finding.route,
            viewport: finding.viewport,
            ruleId: finding.ruleId,
            selector: node.selector,
            impact: node.impact,
          });
        }
      }
    }
  }

  const entries = [...byFingerprint.values()].sort(
    (a, b) =>
      a.route.localeCompare(b.route) ||
      a.viewport.localeCompare(b.viewport) ||
      a.ruleId.localeCompare(b.ruleId) ||
      a.selector.localeCompare(b.selector) ||
      a.fingerprint.localeCompare(b.fingerprint),
  );

  return {
    schemaVersion: 1,
    tool: "euroa11y-ci",
    generatedAt,
    entries,
  };
}

export function loadBaseline(filePath: string): BaselineFile {
  if (!existsSync(filePath)) {
    throw new Error(`Baseline file not found: ${filePath}. Generate one with --update-baseline.`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`Could not parse baseline file ${filePath}: ${(error as Error).message}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid baseline file ${filePath}: root must be an object.`);
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1 || !Array.isArray(obj.entries)) {
    throw new Error(`Unsupported baseline schema in ${filePath}: expected schemaVersion: 1 and entries[].`);
  }
  return obj as unknown as BaselineFile;
}

export function saveBaseline(filePath: string, baseline: BaselineFile): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
}

export function diffPagesAgainstBaseline(
  pages: readonly PageScanResult[],
  baseline: BaselineFile,
  baselinePath: string,
): BaselineDiff {
  const knownSet = new Set(baseline.entries.map((e) => e.fingerprint));
  const seenCurrent = new Set<string>();
  const newFindings: Finding[] = [];
  const knownFindings: Finding[] = [];
  let newNodeCount = 0;
  let knownNodeCount = 0;

  for (const page of pages) {
    for (const finding of page.findings) {
      const freshNodes = [];
      const existingNodes = [];
      for (const node of finding.nodes) {
        seenCurrent.add(node.fingerprint);
        if (knownSet.has(node.fingerprint)) {
          existingNodes.push(node);
        } else {
          freshNodes.push(node);
        }
      }

      if (freshNodes.length > 0) {
        newNodeCount += freshNodes.length;
        newFindings.push({ ...finding, nodes: freshNodes, totalElements: freshNodes.length });
      }
      if (existingNodes.length > 0) {
        knownNodeCount += existingNodes.length;
        knownFindings.push({ ...finding, nodes: existingNodes, totalElements: existingNodes.length });
      }
    }
  }

  const fixedEntries = baseline.entries.filter((entry) => !seenCurrent.has(entry.fingerprint));

  return {
    baselinePath,
    newFindings,
    knownFindings,
    fixedEntries,
    newNodeCount,
    knownNodeCount,
    fixedCount: fixedEntries.length,
  };
}

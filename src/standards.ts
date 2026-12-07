import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { StandardRef } from "./types.ts";
import { WCAG_CRITERIA } from "./wcag.ts";

export interface StandardCriterion {
  id: string;
  topic: string;
  title: string;
  wcag: string[];
}

export interface StandardPack {
  $schema?: string;
  id: string;
  name: string;
  jurisdiction: string;
  version: string;
  wcagBase: "2.0" | "2.1" | "2.2";
  sourceUrl: string;
  readOn?: string;
  notes?: string;
  criteria: StandardCriterion[];
}

export interface LoadedStandard {
  pack: StandardPack;
  byWcag: Map<string, StandardCriterion[]>;
  byId: Map<string, StandardCriterion>;
}

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));

export function defaultStandardsDir(): string {
  // Works both from `src/` (dev/test) and `dist/` (published package).
  const candidate = resolve(MODULE_DIR, "..", "standards");
  if (existsSync(candidate)) return candidate;
  throw new Error(`Standards directory not found at ${candidate}`);
}

const RGAA_TOPICS_BY_AXE_CATEGORY: Record<string, string[]> = {
  "cat.text-alternatives": ["Images", "Cadres", "Multimédia"],
  "cat.color": ["Couleurs"],
  "cat.forms": ["Formulaires"],
  "cat.keyboard": ["Navigation", "Scripts"],
  "cat.name-role-value": ["Scripts", "Formulaires", "Liens", "Cadres"],
  "cat.structure": ["Structuration de l'information", "Présentation de l'information"],
  "cat.semantics": ["Structuration de l'information", "Éléments obligatoires"],
  "cat.tables": ["Tableaux"],
  "cat.aria": ["Scripts"],
  "cat.language": ["Éléments obligatoires"],
  "cat.parsing": ["Éléments obligatoires"],
  "cat.sensory-and-visual-cues": ["Présentation de l'information", "Couleurs"],
  "cat.time-and-media": ["Multimédia", "Consultation"],
};

export function validateStandardPack(raw: unknown, fileName = "<unknown>"): string[] {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return [`${fileName}: root must be a JSON object`];
  }
  const obj = raw as Record<string, unknown>;
  const reqStrings = ["id", "name", "jurisdiction", "version", "sourceUrl", "wcagBase"] as const;
  for (const key of reqStrings) {
    if (typeof obj[key] !== "string" || obj[key].trim().length === 0) {
      errors.push(`${fileName}: missing or empty string field '${key}'`);
    }
  }
  if (typeof obj.id === "string" && !/^[a-z0-9][a-z0-9.-]{1,40}$/.test(obj.id)) {
    errors.push(`${fileName}: invalid id '${obj.id}' (must be lowercase alphanumeric/dot/hyphen)`);
  }
  if (typeof obj.jurisdiction === "string" && !/^[A-Z]{2,3}$/.test(obj.jurisdiction)) {
    errors.push(`${fileName}: jurisdiction '${obj.jurisdiction}' must be 2–3 uppercase letters (e.g. EU, FR, DE)`);
  }
  if (obj.wcagBase !== "2.0" && obj.wcagBase !== "2.1" && obj.wcagBase !== "2.2") {
    errors.push(`${fileName}: wcagBase must be '2.0', '2.1', or '2.2'`);
  }
  if (typeof obj.sourceUrl === "string") {
    try {
      const parsed = new URL(obj.sourceUrl);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        errors.push(`${fileName}: sourceUrl must use http or https`);
      }
    } catch {
      errors.push(`${fileName}: sourceUrl is not a valid URL`);
    }
  }
  if (!Array.isArray(obj.criteria) || obj.criteria.length === 0) {
    errors.push(`${fileName}: criteria must be a non-empty array`);
    return errors;
  }

  const seenIds = new Set<string>();
  for (let i = 0; i < obj.criteria.length; i += 1) {
    const item = obj.criteria[i] as Record<string, unknown> | null;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push(`${fileName}: criteria[${i}] must be an object`);
      continue;
    }
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const topic = typeof item.topic === "string" ? item.topic.trim() : "";
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!id) errors.push(`${fileName}: criteria[${i}].id missing`);
    else if (seenIds.has(id)) errors.push(`${fileName}: duplicate criterion id '${id}'`);
    else seenIds.add(id);

    if (!topic) errors.push(`${fileName}: criteria[${i}].topic missing`);
    if (!title) errors.push(`${fileName}: criteria[${i}].title missing`);

    if (!Array.isArray(item.wcag) || item.wcag.length === 0) {
      errors.push(`${fileName}: criteria[${i}] (${id}) must list at least one WCAG criterion`);
    } else {
      for (const sc of item.wcag) {
        if (typeof sc !== "string" || !Object.hasOwn(WCAG_CRITERIA, sc)) {
          errors.push(`${fileName}: criteria[${i}] (${id}) references unknown WCAG A/AA criterion '${String(sc)}'`);
        }
      }
    }
  }
  return errors;
}

export function loadAllStandards(standardsDir = defaultStandardsDir()): LoadedStandard[] {
  const files = readdirSync(standardsDir)
    .filter((file) => file.endsWith(".json") && file !== "schema.json")
    .sort((a, b) => a.localeCompare(b));

  const loaded: LoadedStandard[] = [];
  for (const file of files) {
    const fullPath = join(standardsDir, file);
    const raw = JSON.parse(readFileSync(fullPath, "utf8")) as unknown;
    const errors = validateStandardPack(raw, file);
    if (errors.length > 0) {
      throw new Error(`Invalid standard pack ${file}:\n${errors.join("\n")}`);
    }
    const pack = raw as StandardPack;
    const byWcag = new Map<string, StandardCriterion[]>();
    const byId = new Map<string, StandardCriterion>();
    for (const criterion of pack.criteria) {
      byId.set(criterion.id, criterion);
      for (const sc of criterion.wcag) {
        const list = byWcag.get(sc) ?? [];
        list.push(criterion);
        byWcag.set(sc, list);
      }
    }
    loaded.push({ pack, byWcag, byId });
  }
  return loaded;
}

export function selectStandards(requested: readonly string[], standardsDir = defaultStandardsDir()): LoadedStandard[] {
  const all = loadAllStandards(standardsDir);
  if (requested.length === 0) {
    return all.filter((s) => s.pack.id === "en-301-549");
  }
  if (requested.some((id) => id === "none")) return [];
  if (requested.some((id) => id === "all")) return all;

  const byId = new Map(all.map((s) => [s.pack.id, s]));
  const selected: LoadedStandard[] = [];
  const unknown: string[] = [];
  for (const id of requested) {
    const match = byId.get(id);
    if (!match) unknown.push(id);
    else if (!selected.includes(match)) selected.push(match);
  }
  if (unknown.length > 0) {
    const available = all.map((s) => s.pack.id).join(", ");
    throw new Error(`Unknown standard(s): ${unknown.join(", ")}. Available: ${available}, all, none`);
  }
  return selected;
}

/**
 * Maps WCAG criteria + optional axe-core tags to matching criteria in every selected European standard.
 */
export function mapStandardsForFinding(
  standards: readonly LoadedStandard[],
  wcag: readonly string[],
  axeTags: readonly string[] = [],
): StandardRef[] {
  const refs: StandardRef[] = [];
  const nativeRgaaIds = [
    ...new Set(
      axeTags.flatMap((tag) => {
        const m = /^RGAA-(\d+\.\d+)\.\d+$/.exec(tag);
        return m?.[1] ? [m[1]] : [];
      }),
    ),
  ];

  const rgaaTopics = new Set(
    axeTags.flatMap((tag) =>
      Object.hasOwn(RGAA_TOPICS_BY_AXE_CATEGORY, tag) ? (RGAA_TOPICS_BY_AXE_CATEGORY[tag] ?? []) : [],
    ),
  );

  for (const std of standards) {
    const matched = new Map<string, StandardCriterion>();

    if (std.pack.id.startsWith("rgaa-") && nativeRgaaIds.length > 0) {
      for (const id of nativeRgaaIds) {
        const c = std.byId.get(id);
        if (c) matched.set(c.id, c);
      }
    }

    if (matched.size === 0) {
      for (const sc of wcag) {
        const list = std.byWcag.get(sc) ?? [];
        for (const c of list) {
          if (std.pack.id.startsWith("rgaa-") && rgaaTopics.size > 0 && !rgaaTopics.has(c.topic)) {
            continue;
          }
          matched.set(c.id, c);
        }
      }
    }

    for (const c of matched.values()) {
      refs.push({
        standardId: std.pack.id,
        standardName: std.pack.name,
        criterionId: c.id,
        title: c.title,
      });
    }
  }
  return refs;
}

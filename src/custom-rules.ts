import type { Page } from "playwright-core";
import type { Impact } from "./types.ts";

export interface CustomRuleMetadata {
  id: string;
  impact: Impact;
  wcag: string[];
  help: string;
  description: string;
  helpUrl: string;
}

export interface CustomRuleRawHit {
  selector: string;
  html: string;
  fix: string;
}

export interface CustomRuleResult {
  rule: CustomRuleMetadata;
  hits: CustomRuleRawHit[];
  totalElements: number;
}

export const CUSTOM_RULES: readonly CustomRuleMetadata[] = [
  {
    id: "euroa11y-single-h1",
    impact: "moderate",
    wcag: ["1.3.1", "2.4.6"],
    help: "Page should contain exactly one visible main <h1> heading",
    description:
      "Ensures each document exposes a single visible top-level <h1> landmark heading to establish clear document structure.",
    helpUrl: "https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html",
  },
  {
    id: "euroa11y-meta-viewport-zoom",
    impact: "critical",
    wcag: ["1.4.4"],
    help: "Viewport meta tag must not disable pinch-to-zoom",
    description:
      "Prevents user-scalable=no or maximum-scale < 2 in <meta name=\"viewport\">, which blocks low-vision users from zooming to 200%.",
    helpUrl: "https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html",
  },
  {
    id: "euroa11y-focus-outline-removed",
    impact: "serious",
    wcag: ["2.4.7"],
    help: "Focused interactive controls must keep a visible focus indicator",
    description:
      "Flags interactive controls whose CSS suppresses focus outlines (outline-style: none or outline-width: 0px) without adding a compensating box-shadow or border change.",
    helpUrl: "https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html",
  },
];

interface EvalOutput {
  singleH1: { hits: CustomRuleRawHit[]; total: number };
  viewportZoom: { hits: CustomRuleRawHit[]; total: number };
  focusOutline: { hits: CustomRuleRawHit[]; total: number };
}

/**
 * Runs EuroA11y modular custom rules inside the active page alongside axe-core.
 * Strictly bounded (<= 60 interactive controls sampled for focus checks) to keep scans sub-second.
 */
export async function runCustomRules(page: Page, maxNodesPerRule = 10): Promise<CustomRuleResult[]> {
  const raw = await page.evaluate((limit: number): EvalOutput => {
    const clip = (text: string, max: number): string => {
      const flat = text.replace(/\s+/g, " ").trim();
      return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
    };

    const selectorFor = (el: Element): string => {
      if (el.id) return `#${CSS.escape(el.id)}`;
      const parts: string[] = [];
      let cur: Element | null = el;
      let depth = 0;
      while (cur && cur.nodeType === 1 && depth < 5) {
        const tag = cur.tagName.toLowerCase();
        if (cur.id) {
          parts.unshift(`#${CSS.escape(cur.id)}`);
          break;
        }
        const parentEl: Element | null = cur.parentElement;
        if (!parentEl) {
          parts.unshift(tag);
          break;
        }
        const siblings = Array.from(parentEl.children).filter((child) => child.tagName === cur!.tagName);
        if (siblings.length > 1) {
          const idx = siblings.indexOf(cur) + 1;
          parts.unshift(`${tag}:nth-of-type(${idx})`);
        } else {
          parts.unshift(tag);
        }
        cur = parentEl;
        depth += 1;
      }
      return clip(parts.join(" > "), 160);
    };

    const isVisible = (el: Element): boolean => {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    // 1. euroa11y-single-h1
    const visibleH1s = Array.from(document.querySelectorAll("h1")).filter((el) => {
      if (el.getAttribute("aria-hidden") === "true") return false;
      const style = window.getComputedStyle(el);
      return style.display !== "none" && style.visibility !== "hidden";
    });
    const singleH1Hits: CustomRuleRawHit[] = [];
    let singleH1Total = 0;
    if (visibleH1s.length === 0) {
      singleH1Total = 1;
      singleH1Hits.push({
        selector: "body",
        html: "<body>…</body>",
        fix: "Add one top-level <h1> heading describing the primary purpose of the page.",
      });
    } else if (visibleH1s.length > 1) {
      singleH1Total = visibleH1s.length - 1;
      for (const extra of visibleH1s.slice(1, 1 + limit)) {
        singleH1Hits.push({
          selector: selectorFor(extra),
          html: clip(extra.outerHTML.slice(0, 400), 180),
          fix: `Page has ${visibleH1s.length} visible <h1> elements; demote secondary headings to <h2>.`,
        });
      }
    }

    // 2. euroa11y-meta-viewport-zoom
    const viewportHits: CustomRuleRawHit[] = [];
    let viewportTotal = 0;
    const metas = Array.from(document.querySelectorAll('meta[name="viewport" i]'));
    for (const meta of metas) {
      const content = (meta.getAttribute("content") ?? "").toLowerCase();
      const blocksZoom = /user-scalable\s*=\s*(no|0)\b/.test(content);
      const maxScaleMatch = /maximum-scale\s*=\s*([0-9.]+)/.exec(content);
      const maxScale = maxScaleMatch?.[1] ? Number.parseFloat(maxScaleMatch[1]) : null;
      const tooSmallScale = maxScale !== null && Number.isFinite(maxScale) && maxScale < 2;
      if (blocksZoom || tooSmallScale) {
        viewportTotal += 1;
        if (viewportHits.length < limit) {
          viewportHits.push({
            selector: selectorFor(meta),
            html: clip(meta.outerHTML, 180),
            fix: "Remove user-scalable=no and ensure maximum-scale is absent or >= 2.",
          });
        }
      }
    }

    // 3. euroa11y-focus-outline-removed
    const focusHits: CustomRuleRawHit[] = [];
    let focusTotal = 0;
    const interactive = Array.from(
      document.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    )
      .filter(isVisible)
      .slice(0, 60);

    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    for (const el of interactive) {
      const before = window.getComputedStyle(el);
      const beforeShadow = before.boxShadow;
      const beforeBorder = `${before.borderTopColor}|${before.borderTopWidth}|${before.backgroundColor}`;
      try {
        el.focus({ preventScroll: true });
      } catch {
        continue;
      }
      if (document.activeElement !== el) continue;
      const after = window.getComputedStyle(el);
      const outlineWidth = Number.parseFloat(after.outlineWidth) || 0;
      const outlineHidden = after.outlineStyle === "none" || outlineWidth === 0 || after.outlineColor === "rgba(0, 0, 0, 0)";
      const hasShadowChange = after.boxShadow !== beforeShadow && after.boxShadow !== "none";
      const afterBorder = `${after.borderTopColor}|${after.borderTopWidth}|${after.backgroundColor}`;
      const hasBorderOrBgChange = afterBorder !== beforeBorder;

      if (outlineHidden && !hasShadowChange && !hasBorderOrBgChange) {
        focusTotal += 1;
        if (focusHits.length < limit) {
          focusHits.push({
            selector: selectorFor(el),
            html: clip(el.outerHTML.slice(0, 400), 180),
            fix: "Remove outline: none or provide a visible :focus-visible outline (>= 2px) or box-shadow ring.",
          });
        }
      }
    }
    if (previouslyFocused) {
      try {
        previouslyFocused.focus({ preventScroll: true });
      } catch {
        // ignore restore error
      }
    } else if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    return {
      singleH1: { hits: singleH1Hits, total: singleH1Total },
      viewportZoom: { hits: viewportHits, total: viewportTotal },
      focusOutline: { hits: focusHits, total: focusTotal },
    };
  }, maxNodesPerRule);

  const mapped: Array<[CustomRuleMetadata, { hits: CustomRuleRawHit[]; total: number }]> = [
    [CUSTOM_RULES[0]!, raw.singleH1],
    [CUSTOM_RULES[1]!, raw.viewportZoom],
    [CUSTOM_RULES[2]!, raw.focusOutline],
  ];

  return mapped
    .filter(([, out]) => out.total > 0)
    .map(([rule, out]) => ({ rule, hits: out.hits, totalElements: out.total }));
}

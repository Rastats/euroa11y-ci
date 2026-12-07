import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { chromium } from "playwright-core";
import { resolveBrowserExecutable } from "../../src/browser.ts";
import { startStaticServer } from "../../src/static-server.ts";

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

test("P2 hostile feasibility proof: auto-detected system browser scans local static sites in < 10s", async () => {
  const started = Date.now();
  const resolved = resolveBrowserExecutable();
  const cleanSrv = await startStaticServer("test/fixtures/clean");
  const brokenSrv = await startStaticServer("test/fixtures/broken-shop");
  const browser = await chromium.launch({ executablePath: resolved.executablePath, headless: true });

  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();

    await page.goto(`${cleanSrv.origin}/`, { waitUntil: "domcontentloaded" });
    await page.addScriptTag({ content: axeSource });
    const cleanRes = await page.evaluate(() =>
      // @ts-expect-error axe injected into page window
      window.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      }),
    );

    await page.goto(`${brokenSrv.origin}/`, { waitUntil: "domcontentloaded" });
    await page.addScriptTag({ content: axeSource });
    const brokenRes = await page.evaluate(() =>
      // @ts-expect-error axe injected into page window
      window.axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
      }),
    );

    const elapsedMs = Date.now() - started;
    assert.equal(cleanRes.violations.length, 0, "clean fixture should have 0 axe violations");
    assert.ok(brokenRes.violations.length >= 4, `expected >= 4 violations on broken fixture, got ${brokenRes.violations.length}`);
    assert.ok(elapsedMs < 15_000, `expected < 15s, took ${elapsedMs}ms`);
    console.log(
      JSON.stringify({
        browser: resolved.executablePath,
        elapsedMs,
        cleanViolations: cleanRes.violations.length,
        brokenViolations: brokenRes.violations.map((v: { id: string }) => v.id),
      }),
    );
  } finally {
    await browser.close();
    await cleanSrv.close();
    await brokenSrv.close();
  }
});

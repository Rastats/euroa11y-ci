import assert from "node:assert/strict";
import test from "node:test";
import { loadAllStandards, mapStandardsForFinding, selectStandards, validateStandardPack } from "../../src/standards.ts";

test("all bundled EU standard packs pass strict validation", () => {
  const all = loadAllStandards();
  const ids = all.map((s) => s.pack.id);
  assert.ok(ids.includes("en-301-549"));
  assert.ok(ids.includes("rgaa-4.1.2"));
  assert.ok(ids.includes("bitv-2.0"));
  for (const std of all) {
    assert.deepEqual(validateStandardPack(std.pack, `${std.pack.id}.json`), []);
  }
});

test("validateStandardPack rejects unknown WCAG criteria and duplicate ids", () => {
  const errs = validateStandardPack(
    {
      id: "demo-1",
      name: "Demo",
      jurisdiction: "EU",
      version: "1.0",
      wcagBase: "2.2",
      sourceUrl: "https://example.org/spec",
      criteria: [
        { id: "1.1", topic: "Images", title: "Alt", wcag: ["9.9.9"] },
        { id: "1.1", topic: "Images", title: "Dup", wcag: ["1.1.1"] },
      ],
    },
    "demo.json",
  );
  assert.ok(errs.some((e) => e.includes("unknown WCAG")));
  assert.ok(errs.some((e) => e.includes("duplicate criterion id")));
});

test("mapStandardsForFinding maps WCAG 1.4.3 to EN 301 549, RGAA 3.2, and BITV 9.1.4.3", () => {
  const standards = selectStandards(["all"]);
  const refs = mapStandardsForFinding(standards, ["1.4.3"], ["wcag143", "cat.color"]);
  assert.ok(refs.some((r) => r.standardId === "en-301-549" && r.criterionId === "9.1.4.3"));
  assert.ok(refs.some((r) => r.standardId === "rgaa-4.1.2" && r.criterionId === "3.2"));
  assert.ok(refs.some((r) => r.standardId === "bitv-2.0" && r.criterionId === "BITV-9.1.4.3"));
});

test("selectStandards rejects unknown ids with helpful list", () => {
  assert.throws(() => selectStandards(["nonexistent-std"]), /Available:.*en-301-549/);
});

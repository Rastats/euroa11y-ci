#!/usr/bin/env node
import { loadAllStandards } from "./standards.ts";

const standards = loadAllStandards();
for (const s of standards) {
  console.log(`OK ${s.pack.id} (${s.pack.jurisdiction}, v${s.pack.version}) — ${s.pack.criteria.length} criteria`);
}
console.log(`Validated ${standards.length} standard pack(s).`);

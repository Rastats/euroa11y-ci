import assert from "node:assert/strict";
import test from "node:test";
import { checkEaaScope } from "../../src/eaa.ts";

test("checkEaaScope covers all 6 deterministic verdicts and microenterprise thresholds", () => {
  assert.equal(
    checkEaaScope({ sector: "e_commerce", sellsToEuConsumers: true, employees: 10, annualTurnoverEur: 500_000 }).verdict,
    "in_scope",
  );
  assert.equal(
    checkEaaScope({ sector: "e_commerce", sellsToEuConsumers: true, employees: 9, annualTurnoverEur: 2_000_000 }).verdict,
    "exempt_microenterprise",
  );
  assert.equal(
    checkEaaScope({
      sector: "e_commerce",
      sellsToEuConsumers: true,
      employees: 5,
      annualTurnoverEur: 2_500_000,
      balanceSheetEur: 2_500_000,
    }).verdict,
    "in_scope",
  );
  assert.equal(
    checkEaaScope({ sector: "e_commerce", sellsToEuConsumers: true }).verdict,
    "need_more_info",
  );
  assert.equal(
    checkEaaScope({ sector: "urban_regional_transport", sellsToEuConsumers: true }).verdict,
    "terminals_only",
  );
  assert.equal(
    checkEaaScope({ sector: "other", sellsToEuConsumers: true, publicBody: true }).verdict,
    "public_sector_other_law",
  );
  assert.equal(
    checkEaaScope({ sector: "e_commerce", sellsToEuConsumers: false }).verdict,
    "out_of_scope",
  );
});

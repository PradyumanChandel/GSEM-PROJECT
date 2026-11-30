// Browser engine tests. Run with: npm test
// Expectations match the Python tests and data/sample_ground_truth.csv.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  ELIGIBLE, NOT_ELIGIBLE, UNDETERMINED,
  evaluateScheme, evaluateProfile, checklistAnswer, validateProfile,
} from "../docs/js/engine.js";

const here = dirname(fileURLToPath(import.meta.url));
const rules = JSON.parse(readFileSync(join(here, "../docs/data/schemes.json"), "utf8"));
const scheme1 = rules.schemes.find((s) => s.id === "SCH-01");

const base = () => ({
  age: 25, annual_household_income: 250000, social_category: "SC",
  gender: "Female", state: "Punjab", enterprise_registered: true,
});

test("eligible when all conditions met", () => {
  const o = evaluateScheme(scheme1, base());
  assert.equal(o.status, ELIGIBLE);
  assert.deepEqual(o.missing_fields, []);
});

test("mandatory failure is not eligible and short-circuits", () => {
  const o = evaluateScheme(scheme1, { ...base(), age: 17 });
  assert.equal(o.status, NOT_ELIGIBLE);
  assert.equal(o.conditions[0].id, "SCH-01-C1");
  assert.equal(o.not_evaluated, 3);
});

test("missing mandatory value is undetermined", () => {
  const o = evaluateScheme(scheme1, { ...base(), annual_household_income: null });
  assert.equal(o.status, UNDETERMINED);
  assert.deepEqual(o.missing_fields, ["annual_household_income"]);
});

test("mandatory failure beats missing value", () => {
  const o = evaluateScheme(scheme1, { ...base(), age: 10, annual_household_income: null });
  assert.equal(o.status, NOT_ELIGIBLE);
});

test("conditional rule unmet makes not eligible", () => {
  const o = evaluateScheme(scheme1, { ...base(), enterprise_registered: false });
  assert.equal(o.status, NOT_ELIGIBLE);
  assert.deepEqual(o.conditions.filter((c) => c.result === "not_met").map((c) => c.id), ["SCH-01-C4"]);
});

test("in operator is case-insensitive", () => {
  assert.equal(evaluateScheme(scheme1, { ...base(), social_category: "obc" }).status, ELIGIBLE);
});

test("income exactly at threshold is met", () => {
  assert.equal(evaluateScheme(scheme1, { ...base(), annual_household_income: 300000 }).status, ELIGIBLE);
});

test("explanation includes clause and observed value", () => {
  const o = evaluateScheme(scheme1, { ...base(), annual_household_income: 325000 });
  const text = o.explanation.map((l) => l.text).join(" ");
  assert.match(text, /325000/);
  assert.match(text, /Eligibility cl\. 2\(a\)/);
});

test("evaluateProfile sorts eligible first", () => {
  const out = evaluateProfile(base(), rules);
  const order = { eligible: 0, undetermined: 1, not_eligible: 2 };
  for (let i = 1; i < out.length; i++) {
    assert.ok(order[out[i - 1].status] <= order[out[i].status]);
  }
});

test("negative income rejected", () => {
  assert.equal(validateProfile({ annual_household_income: -5 }).length, 1);
  assert.throws(() => evaluateProfile({ ...base(), annual_household_income: -5 }, rules));
});

test("baseline returns only yes/no/unknown", () => {
  const r = checklistAnswer(base(), "SCH-01", rules);
  assert.deepEqual(r, { scheme_id: "SCH-01", answer: "yes" });
});

// Parity with data/sample_profiles.csv + data/sample_ground_truth.csv
const samples = {
  P001: { age: 25, annual_household_income: 250000, social_category: "SC", gender: "Female", state: "Punjab", enterprise_registered: true },
  P002: { age: 17, annual_household_income: 250000, social_category: "General", gender: "Male", state: "Delhi", enterprise_registered: false },
  P003: { age: 30, annual_household_income: null, social_category: "OBC", gender: "Female", state: "Haryana", enterprise_registered: null },
};
const expected = [
  ["P001", "SCH-01", ELIGIBLE], ["P001", "SCH-02", ELIGIBLE], ["P001", "SCH-03", NOT_ELIGIBLE],
  ["P002", "SCH-01", NOT_ELIGIBLE], ["P002", "SCH-02", NOT_ELIGIBLE],
  ["P003", "SCH-01", UNDETERMINED], ["P003", "SCH-02", UNDETERMINED],
];
test("matches Python sample ground truth", () => {
  for (const [pid, sid, status] of expected) {
    const s = rules.schemes.find((x) => x.id === sid);
    assert.equal(evaluateScheme(s, samples[pid]).status, status, `${pid} ${sid}`);
  }
});

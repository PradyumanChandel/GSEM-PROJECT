// Rule-based eligibility engine (browser version).
// Mirrors src/engine.py so that the live site and the Python validation give the same results.

export const MET = "met";
export const NOT_MET = "not_met";
export const UNKNOWN = "unknown";

export const ELIGIBLE = "eligible";
export const NOT_ELIGIBLE = "not_eligible";
export const UNDETERMINED = "undetermined";

export const STATUS_LABELS = {
  [ELIGIBLE]: "Eligible",
  [NOT_ELIGIBLE]: "Not eligible",
  [UNDETERMINED]: "Undetermined",
};

const NUMERIC_FIELDS = ["age", "annual_household_income"];
const OP_TEXT = {
  "<=": "at most",
  ">=": "at least",
  "<": "below",
  ">": "above",
  "==": "equal to",
  in: "one of",
};
const FIELD_LABELS = {
  age: "age",
  annual_household_income: "annual household income",
  social_category: "social category",
  gender: "gender",
  state: "state / UT",
  enterprise_registered: "enterprise registration",
};

export function validateProfile(profile) {
  const errors = [];
  for (const field of NUMERIC_FIELDS) {
    const value = profile[field];
    if (value === null || value === undefined) continue;
    if (typeof value !== "number" || Number.isNaN(value)) {
      errors.push(`${FIELD_LABELS[field]} must be a number.`);
    } else if (value < 0) {
      errors.push(`${FIELD_LABELS[field]} cannot be negative.`);
    }
  }
  return errors;
}

function norm(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : value;
}

function compare(observed, op, required) {
  if (op === "in") return required.map(norm).includes(norm(observed));
  if (op === "==") return norm(observed) === norm(required);
  const a = Number(observed);
  const b = Number(required);
  switch (op) {
    case "<=": return a <= b;
    case ">=": return a >= b;
    case "<": return a < b;
    case ">": return a > b;
    default: throw new Error(`Unknown operator ${op}`);
  }
}

export function evaluateCondition(cond, profile) {
  const observed = profile[cond.field] ?? null;
  let result;
  if (observed === null) {
    result = UNKNOWN;
  } else {
    result = compare(observed, cond.op, cond.value) ? MET : NOT_MET;
  }
  return {
    id: cond.id,
    field: cond.field,
    op: cond.op,
    required: cond.value,
    observed,
    result,
    mandatory: cond.mandatory,
    clause: cond.clause ?? "",
  };
}

function outcome(scheme, status, results, missing, notEvaluated) {
  const result = {
    scheme_id: scheme.id,
    scheme_name: scheme.name ?? scheme.id,
    status,
    conditions: results,
    missing_fields: [...new Set(missing)],
    not_evaluated: notEvaluated,
  };
  result.explanation = explain(result);
  return result;
}

export function evaluateScheme(scheme, profile) {
  const results = [];
  const missing = [];
  const mandatory = scheme.conditions.filter((c) => c.mandatory);
  const conditional = scheme.conditions.filter((c) => !c.mandatory);

  // 1. Mandatory conditions: a failure ends the evaluation.
  for (const cond of mandatory) {
    const res = evaluateCondition(cond, profile);
    results.push(res);
    if (res.result === NOT_MET) {
      return outcome(scheme, NOT_ELIGIBLE, results, missing,
        scheme.conditions.length - results.length);
    }
    if (res.result === UNKNOWN) missing.push(cond.field);
  }

  // 2. Conditional rules.
  for (const cond of conditional) {
    const res = evaluateCondition(cond, profile);
    results.push(res);
    if (res.result === UNKNOWN) missing.push(cond.field);
  }

  // 3. Status.
  let status;
  if (results.some((r) => r.result === NOT_MET)) status = NOT_ELIGIBLE;
  else if (missing.length) status = UNDETERMINED;
  else status = ELIGIBLE;

  return outcome(scheme, status, results, missing, 0);
}

const STATUS_ORDER = { [ELIGIBLE]: 0, [UNDETERMINED]: 1, [NOT_ELIGIBLE]: 2 };

export function evaluateProfile(profile, rules) {
  const errors = validateProfile(profile);
  if (errors.length) throw new Error(errors.join(" "));
  return rules.schemes
    .map((s) => evaluateScheme(s, profile))
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
}

export function checklistAnswer(profile, schemeId, rules) {
  const scheme = rules.schemes.find((s) => s.id === schemeId);
  if (!scheme) throw new Error(`No scheme with id ${schemeId}`);
  const { status } = evaluateScheme(scheme, profile);
  const answer = status === ELIGIBLE ? "yes" : status === NOT_ELIGIBLE ? "no" : "unknown";
  return { scheme_id: schemeId, answer };
}

function describe(res) {
  let required = res.required;
  if (Array.isArray(required)) required = required.join(", ");
  const observed = res.observed === null ? "not provided" : String(res.observed);
  const clause = res.clause ? ` (${res.clause})` : "";
  const mark = { [MET]: "Met", [NOT_MET]: "Not met", [UNKNOWN]: "Missing" }[res.result];
  return {
    mark,
    result: res.result,
    text: `${FIELD_LABELS[res.field] ?? res.field} must be ${OP_TEXT[res.op]} ${required}; you gave ${observed}${clause}`,
  };
}

export function explain(outcome) {
  const lines = outcome.conditions.map(describe);
  if (outcome.not_evaluated) {
    lines.push({
      mark: "Skipped",
      result: "skipped",
      text: `${outcome.not_evaluated} further condition(s) were not checked because a mandatory condition already failed.`,
    });
  }
  return lines;
}

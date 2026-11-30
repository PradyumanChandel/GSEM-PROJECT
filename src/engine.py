"""Rule-based eligibility engine.

Each scheme is a list of typed conditions. Every condition is evaluated against
an applicant profile and recorded as met, not met, or unknown (value missing).
A scheme then receives one status: eligible, not_eligible or undetermined.
"""

import json
from pathlib import Path

# Condition results
MET = "met"
NOT_MET = "not_met"
UNKNOWN = "unknown"

# Scheme statuses
ELIGIBLE = "eligible"
NOT_ELIGIBLE = "not_eligible"
UNDETERMINED = "undetermined"

STATUS_LABELS = {
    ELIGIBLE: "Eligible",
    NOT_ELIGIBLE: "Not eligible",
    UNDETERMINED: "Undetermined: information missing",
}

VALID_OPS = {"<=", ">=", "<", ">", "==", "in"}
NUMERIC_OPS = {"<=", ">=", "<", ">"}
NUMERIC_FIELDS = {"age", "annual_household_income"}

DEFAULT_RULES = Path(__file__).resolve().parent.parent / "data" / "schemes.json"


# ---------------------------------------------------------------- rules

def validate_rules(data):
    """Raise ValueError if the rule file is malformed."""
    if "schemes" not in data:
        raise ValueError("Rule file has no 'schemes' list.")
    seen_schemes, seen_conditions = set(), set()
    for scheme in data["schemes"]:
        if scheme["id"] in seen_schemes:
            raise ValueError(f"Duplicate scheme id: {scheme['id']}")
        seen_schemes.add(scheme["id"])
        for cond in scheme["conditions"]:
            if cond["id"] in seen_conditions:
                raise ValueError(f"Duplicate condition id: {cond['id']}")
            seen_conditions.add(cond["id"])
            if cond["op"] not in VALID_OPS:
                raise ValueError(f"{cond['id']}: unknown operator {cond['op']!r}")
            if cond["op"] == "in" and not isinstance(cond["value"], list):
                raise ValueError(f"{cond['id']}: 'in' needs a list value")
            if not isinstance(cond["mandatory"], bool):
                raise ValueError(f"{cond['id']}: 'mandatory' must be true or false")
    return data


def load_rules(path=DEFAULT_RULES):
    with open(path, encoding="utf-8") as f:
        return validate_rules(json.load(f))


# ---------------------------------------------------------------- values

def parse_value(raw):
    """Convert a raw string (for example from CSV) to a typed value.

    Empty strings become None (missing). 'true'/'yes' and 'false'/'no' become
    booleans. Numbers become floats. Anything else stays a string.
    """
    if raw is None:
        return None
    if not isinstance(raw, str):
        return raw
    text = raw.strip()
    if text == "":
        return None
    lowered = text.lower()
    if lowered in ("true", "yes"):
        return True
    if lowered in ("false", "no"):
        return False
    try:
        return float(text)
    except ValueError:
        return text


def validate_profile(profile):
    """Return a list of human-readable problems with the profile (empty if valid)."""
    errors = []
    for field in NUMERIC_FIELDS:
        value = profile.get(field)
        if value is None:
            continue
        if not isinstance(value, (int, float)) or isinstance(value, bool):
            errors.append(f"{field} must be a number.")
        elif value < 0:
            errors.append(f"{field} cannot be negative.")
    return errors


def _norm(value):
    if isinstance(value, str):
        return value.strip().lower()
    return value


def _compare(observed, op, required):
    if op == "in":
        return _norm(observed) in [_norm(v) for v in required]
    if op == "==":
        return _norm(observed) == _norm(required)
    try:
        a, b = float(observed), float(required)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Cannot compare {observed!r} {op} {required!r}") from exc
    if op == "<=":
        return a <= b
    if op == ">=":
        return a >= b
    if op == "<":
        return a < b
    if op == ">":
        return a > b
    raise ValueError(f"Unknown operator {op!r}")


# ---------------------------------------------------------------- evaluation

def evaluate_condition(cond, profile):
    observed = profile.get(cond["field"])
    if observed is None:
        result = UNKNOWN
    else:
        result = MET if _compare(observed, cond["op"], cond["value"]) else NOT_MET
    return {
        "id": cond["id"],
        "field": cond["field"],
        "op": cond["op"],
        "required": cond["value"],
        "observed": observed,
        "result": result,
        "mandatory": cond["mandatory"],
        "clause": cond.get("clause", ""),
    }


def evaluate_scheme(scheme, profile):
    """Evaluate one scheme. Returns a dict with status, conditions, missing fields and explanation."""
    results, missing = [], []
    mandatory = [c for c in scheme["conditions"] if c["mandatory"]]
    conditional = [c for c in scheme["conditions"] if not c["mandatory"]]

    # 1. Mandatory conditions. A failure ends the evaluation: nothing else can change the outcome.
    for cond in mandatory:
        res = evaluate_condition(cond, profile)
        results.append(res)
        if res["result"] == NOT_MET:
            return _outcome(scheme, NOT_ELIGIBLE, results, missing,
                            not_evaluated=len(scheme["conditions"]) - len(results))
        if res["result"] == UNKNOWN:
            missing.append(cond["field"])

    # 2. Conditional rules, evaluated only when no mandatory condition failed.
    for cond in conditional:
        res = evaluate_condition(cond, profile)
        results.append(res)
        if res["result"] == UNKNOWN:
            missing.append(cond["field"])

    # 3. Status.
    if any(r["result"] == NOT_MET for r in results):
        status = NOT_ELIGIBLE
    elif missing:
        status = UNDETERMINED
    else:
        status = ELIGIBLE

    return _outcome(scheme, status, results, missing, not_evaluated=0)


def _outcome(scheme, status, results, missing, not_evaluated):
    outcome = {
        "scheme_id": scheme["id"],
        "scheme_name": scheme.get("name", scheme["id"]),
        "status": status,
        "conditions": results,
        "missing_fields": list(dict.fromkeys(missing)),
        "not_evaluated": not_evaluated,
    }
    outcome["explanation"] = explain(outcome)
    return outcome


def evaluate_profile(profile, rules=None):
    """Evaluate every scheme. Returns outcomes sorted: eligible, undetermined, not eligible."""
    errors = validate_profile(profile)
    if errors:
        raise ValueError("; ".join(errors))
    rules = rules or load_rules()
    outcomes = [evaluate_scheme(s, profile) for s in rules["schemes"]]
    order = {ELIGIBLE: 0, UNDETERMINED: 1, NOT_ELIGIBLE: 2}
    return sorted(outcomes, key=lambda o: order[o["status"]])


# ---------------------------------------------------------------- explanations

_OP_TEXT = {
    "<=": "at most",
    ">=": "at least",
    "<": "below",
    ">": "above",
    "==": "equal to",
    "in": "one of",
}
_MARK = {MET: "[met]", NOT_MET: "[not met]", UNKNOWN: "[missing]"}


def _describe(res):
    required = res["required"]
    if isinstance(required, list):
        required = ", ".join(str(v) for v in required)
    observed = "not provided" if res["observed"] is None else res["observed"]
    clause = f" ({res['clause']})" if res["clause"] else ""
    return (f"{_MARK[res['result']]} {res['field']} must be {_OP_TEXT[res['op']]} "
            f"{required}; you gave {observed}{clause}")


def explain(outcome):
    """Return a list of explanation lines, one per evaluated condition."""
    lines = [_describe(r) for r in outcome["conditions"]]
    if outcome["not_evaluated"]:
        lines.append(f"{outcome['not_evaluated']} further condition(s) were not checked "
                     f"because a mandatory condition already failed.")
    return lines

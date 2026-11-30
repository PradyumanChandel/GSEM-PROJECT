"""Single-scheme checklist baseline.

The applicant checks one scheme at a time and gets a bare yes or no, with no
per-condition reasons. It reuses the engine's condition logic but returns only
the overall answer, which is what the baseline is meant to represent.
"""

from src.engine import ELIGIBLE, NOT_ELIGIBLE, evaluate_scheme, load_rules


def checklist_answer(profile, scheme_id, rules=None):
    """Return {'answer': 'yes' | 'no' | 'unknown'} for one scheme, with no reasons."""
    rules = rules or load_rules()
    scheme = next((s for s in rules["schemes"] if s["id"] == scheme_id), None)
    if scheme is None:
        raise KeyError(f"No scheme with id {scheme_id!r}")
    status = evaluate_scheme(scheme, profile)["status"]
    if status == ELIGIBLE:
        answer = "yes"
    elif status == NOT_ELIGIBLE:
        answer = "no"
    else:
        answer = "unknown"
    return {"scheme_id": scheme_id, "answer": answer}

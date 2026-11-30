"""Compare engine decisions with manually determined ground truth.

Metrics (as defined in the project report, section 6.2):
- Decision accuracy: committed engine decisions that match ground truth.
  Undetermined outputs are counted separately and excluded from the denominator.
- Undetermined count and rate.
- Explanation completeness: share of decisions whose explanation includes every
  condition the ground truth marks as decisive.

Usage:
    python -m src.validate --profiles data/sample_profiles.csv --truth data/sample_ground_truth.csv
"""

import argparse
import csv
import os
from collections import defaultdict

from src.engine import UNDETERMINED, evaluate_scheme, load_rules, parse_value


def _read_csv(path):
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def load_profiles(path):
    profiles = {}
    for row in _read_csv(path):
        pid = row.pop("profile_id").strip()
        profiles[pid] = {k.strip(): parse_value(v) for k, v in row.items()}
    return profiles


def run_validation(profiles_path, truth_path, rules_path=None, out_dir="results"):
    rules = load_rules(rules_path) if rules_path else load_rules()
    schemes = {s["id"]: s for s in rules["schemes"]}
    profiles = load_profiles(profiles_path)
    truth = _read_csv(truth_path)

    total = len(truth)
    committed = correct = undetermined = 0
    with_decisive = complete = 0
    mismatches = []
    per_scheme = defaultdict(lambda: {"committed": 0, "correct": 0, "undetermined": 0})

    for row in truth:
        pid, sid = row["profile_id"].strip(), row["scheme_id"].strip()
        expected = row["expected_status"].strip().lower()
        outcome = evaluate_scheme(schemes[sid], profiles[pid])
        status = outcome["status"]

        if status == UNDETERMINED:
            undetermined += 1
            per_scheme[sid]["undetermined"] += 1
        else:
            committed += 1
            per_scheme[sid]["committed"] += 1
            if status == expected:
                correct += 1
                per_scheme[sid]["correct"] += 1
            else:
                mismatches.append({
                    "profile_id": pid,
                    "scheme_id": sid,
                    "expected": expected,
                    "engine": status,
                    "explanation": " | ".join(outcome["explanation"]),
                })

        decisive = [c.strip() for c in row.get("decisive_conditions", "").split("|") if c.strip()]
        if decisive:
            with_decisive += 1
            evaluated = {c["id"] for c in outcome["conditions"]}
            if set(decisive) <= evaluated:
                complete += 1

    metrics = {
        "total_decisions": total,
        "committed": committed,
        "correct": correct,
        "accuracy": correct / committed if committed else 0.0,
        "undetermined": undetermined,
        "undetermined_rate": undetermined / total if total else 0.0,
        "mismatches": len(mismatches),
        "explanation_completeness": complete / with_decisive if with_decisive else None,
        "per_scheme": dict(per_scheme),
    }

    if mismatches:
        os.makedirs(out_dir, exist_ok=True)
        path = os.path.join(out_dir, "mismatches.csv")
        with open(path, "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=list(mismatches[0].keys()))
            writer.writeheader()
            writer.writerows(mismatches)
        metrics["mismatch_file"] = path

    return metrics


def print_report(m):
    print("=" * 50)
    print("VALIDATION REPORT")
    print("=" * 50)
    print(f"Total decisions:          {m['total_decisions']}")
    print(f"Committed decisions:      {m['committed']}")
    print(f"Correct (vs ground truth): {m['correct']}")
    print(f"Decision accuracy:        {m['accuracy']:.1%}")
    print(f"Undetermined:             {m['undetermined']} ({m['undetermined_rate']:.1%})")
    print(f"Mismatches:               {m['mismatches']}")
    if m["explanation_completeness"] is None:
        print("Explanation completeness: n/a (no decisive_conditions in ground truth)")
    else:
        print(f"Explanation completeness: {m['explanation_completeness']:.1%}")
    print("-" * 50)
    for sid, s in sorted(m["per_scheme"].items()):
        acc = f"{s['correct'] / s['committed']:.1%}" if s["committed"] else "n/a"
        print(f"{sid}: accuracy {acc}, undetermined {s['undetermined']}")
    if m.get("mismatch_file"):
        print(f"\nMismatches written to {m['mismatch_file']}")


def main():
    parser = argparse.ArgumentParser(description="Validate the eligibility engine against ground truth.")
    parser.add_argument("--profiles", required=True, help="CSV with profile_id and profile fields")
    parser.add_argument("--truth", required=True, help="CSV with profile_id, scheme_id, expected_status")
    parser.add_argument("--rules", default=None, help="Path to schemes.json (default: data/schemes.json)")
    parser.add_argument("--out", default="results", help="Output folder for mismatches.csv")
    args = parser.parse_args()
    print_report(run_validation(args.profiles, args.truth, args.rules, args.out))


if __name__ == "__main__":
    main()

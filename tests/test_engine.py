import pytest

from src.baseline import checklist_answer
from src.engine import (
    ELIGIBLE,
    NOT_ELIGIBLE,
    UNDETERMINED,
    evaluate_profile,
    evaluate_scheme,
    load_rules,
    parse_value,
    validate_profile,
    validate_rules,
)

RULES = load_rules()
SCHEME_1 = next(s for s in RULES["schemes"] if s["id"] == "SCH-01")


def full_profile(**overrides):
    profile = {
        "age": 25,
        "annual_household_income": 250000,
        "social_category": "SC",
        "gender": "Female",
        "state": "Punjab",
        "enterprise_registered": True,
    }
    profile.update(overrides)
    return profile


def test_eligible_when_all_conditions_met():
    outcome = evaluate_scheme(SCHEME_1, full_profile())
    assert outcome["status"] == ELIGIBLE
    assert outcome["missing_fields"] == []
    assert outcome["not_evaluated"] == 0


def test_mandatory_failure_is_not_eligible_and_short_circuits():
    outcome = evaluate_scheme(SCHEME_1, full_profile(age=17))
    assert outcome["status"] == NOT_ELIGIBLE
    assert outcome["conditions"][0]["id"] == "SCH-01-C1"
    assert outcome["not_evaluated"] == 3
    assert any("not checked" in line for line in outcome["explanation"])


def test_missing_mandatory_value_is_undetermined():
    outcome = evaluate_scheme(SCHEME_1, full_profile(annual_household_income=None))
    assert outcome["status"] == UNDETERMINED
    assert outcome["missing_fields"] == ["annual_household_income"]


def test_mandatory_failure_beats_missing_value():
    # Income is missing, but the age failure alone decides the outcome.
    outcome = evaluate_scheme(SCHEME_1, full_profile(age=10, annual_household_income=None))
    assert outcome["status"] == NOT_ELIGIBLE


def test_conditional_rule_unmet_makes_not_eligible():
    outcome = evaluate_scheme(SCHEME_1, full_profile(enterprise_registered=False))
    assert outcome["status"] == NOT_ELIGIBLE
    failed = [c for c in outcome["conditions"] if c["result"] == "not_met"]
    assert [c["id"] for c in failed] == ["SCH-01-C4"]


def test_in_operator_is_case_insensitive():
    outcome = evaluate_scheme(SCHEME_1, full_profile(social_category="obc"))
    assert outcome["status"] == ELIGIBLE


def test_income_at_threshold_is_met():
    outcome = evaluate_scheme(SCHEME_1, full_profile(annual_household_income=300000))
    assert outcome["status"] == ELIGIBLE


def test_explanation_names_clause_and_values():
    outcome = evaluate_scheme(SCHEME_1, full_profile(annual_household_income=325000))
    text = " ".join(outcome["explanation"])
    assert "325000" in text
    assert "Eligibility cl. 2(a)" in text


def test_evaluate_profile_sorts_eligible_first():
    outcomes = evaluate_profile(full_profile(), RULES)
    statuses = [o["status"] for o in outcomes]
    assert statuses == sorted(statuses, key=lambda s: {ELIGIBLE: 0, UNDETERMINED: 1, NOT_ELIGIBLE: 2}[s])


def test_negative_income_is_rejected():
    assert validate_profile({"annual_household_income": -5}) == ["annual_household_income cannot be negative."]
    with pytest.raises(ValueError):
        evaluate_profile(full_profile(annual_household_income=-5), RULES)


def test_same_input_gives_same_output():
    first = evaluate_profile(full_profile(), RULES)
    second = evaluate_profile(full_profile(), RULES)
    assert first == second


def test_parse_value_types():
    assert parse_value("") is None
    assert parse_value("  ") is None
    assert parse_value("true") is True
    assert parse_value("No") is False
    assert parse_value("250000") == 250000.0
    assert parse_value("SC") == "SC"


def test_baseline_returns_only_yes_no_unknown():
    result = checklist_answer(full_profile(), "SCH-01", RULES)
    assert result == {"scheme_id": "SCH-01", "answer": "yes"}
    assert set(result) == {"scheme_id", "answer"}  # no reasons leak through


def test_rule_validation_catches_bad_operator():
    bad = {"schemes": [{"id": "X", "conditions": [
        {"id": "X-1", "field": "age", "op": "≈", "value": 1, "mandatory": True}]}]}
    with pytest.raises(ValueError):
        validate_rules(bad)

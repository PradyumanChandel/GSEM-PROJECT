"""Streamlit eligibility advisor.

Run with:  streamlit run app.py
"""

import streamlit as st

from src.baseline import checklist_answer
from src.engine import (
    ELIGIBLE,
    NOT_ELIGIBLE,
    STATUS_LABELS,
    UNDETERMINED,
    evaluate_profile,
    load_rules,
    validate_profile,
)

# Values offered in the form. Extend these when you add states or categories to the rules.
STATES = ["Punjab", "Haryana", "Delhi", "Uttar Pradesh", "Other"]
CATEGORIES = ["General", "SC", "ST", "OBC"]
GENDERS = ["Female", "Male", "Other"]
REGISTRATION = {"Not answered": None, "Yes": True, "No": False}

st.set_page_config(page_title="Scheme Eligibility Advisor", page_icon="🧭", layout="centered")
rules = load_rules()

st.title("Government Scheme Eligibility Advisor")
st.caption(
    "Shows which schemes you may qualify for and the condition behind each result. "
    "The rules in this demo are examples, not official criteria. "
    "This tool does not replace the decision of the administering authority."
)

with st.form("profile"):
    st.subheader("Your details")
    st.caption("Leave a field blank if you do not know it. The advisor will ask for it instead of guessing.")
    age = st.number_input("Age", min_value=0, max_value=120, value=None, step=1)
    income = st.number_input("Annual household income (₹)", min_value=0.0, value=None, step=1000.0)
    category = st.selectbox("Social category", CATEGORIES, index=None)
    gender = st.selectbox("Gender", GENDERS, index=None)
    state = st.selectbox("State / UT", STATES, index=None)
    registered = st.radio("Is your enterprise registered?", list(REGISTRATION), index=0, horizontal=True)

    st.subheader("Baseline comparison (optional)")
    baseline_scheme = st.selectbox(
        "Check one scheme with the single-scheme checklist",
        [None] + [s["id"] for s in rules["schemes"]],
        format_func=lambda sid: "Skip" if sid is None else f"{sid}: {next(s['name'] for s in rules['schemes'] if s['id'] == sid)}",
    )
    submitted = st.form_submit_button("Check eligibility", type="primary")

if submitted:
    profile = {
        "age": age,
        "annual_household_income": income,
        "social_category": category,
        "gender": gender,
        "state": state,
        "enterprise_registered": REGISTRATION[registered],
    }

    errors = validate_profile(profile)
    if errors:
        for err in errors:
            st.error(err)
    else:
        outcomes = evaluate_profile(profile, rules)

        st.header("Results")
        counts = {s: sum(o["status"] == s for o in outcomes) for s in (ELIGIBLE, UNDETERMINED, NOT_ELIGIBLE)}
        c1, c2, c3 = st.columns(3)
        c1.metric("Eligible", counts[ELIGIBLE])
        c2.metric("Undetermined", counts[UNDETERMINED])
        c3.metric("Not eligible", counts[NOT_ELIGIBLE])

        for outcome in outcomes:
            label = f"{outcome['scheme_name']} ({outcome['scheme_id']}): {STATUS_LABELS[outcome['status']]}"
            if outcome["status"] == ELIGIBLE:
                st.success(label)
            elif outcome["status"] == UNDETERMINED:
                st.warning(label)
            else:
                st.error(label)

            with st.expander("Why?"):
                for line in outcome["explanation"]:
                    st.write(line)
                if outcome["missing_fields"]:
                    st.info("To settle this scheme, please provide: " + ", ".join(outcome["missing_fields"]))

        if baseline_scheme:
            st.header("Baseline: single-scheme checklist")
            answer = checklist_answer(profile, baseline_scheme, rules)["answer"]
            st.write(f"**{baseline_scheme}** → answer: **{answer}**")
            st.caption("The checklist gives only a yes/no answer, with no reasons.")

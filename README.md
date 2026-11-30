# Government Scheme Eligibility Matching with Justified Decisions

A rule-based eligibility advisor for marginalized entrepreneurs. It takes an applicant profile, checks it against encoded scheme conditions, and returns for every scheme one of three statuses (**eligible**, **not eligible**, **undetermined**) together with the condition that decided it.

Built for CA-1, Group G8, LPU (SIH 2026, problem statement SIH26092).

> **Important:** the schemes in `data/schemes.json` are **illustrative examples**. Replace them with conditions transcribed from the official guideline of each scheme, and record the clause for every condition. Do not present the example rules as real eligibility criteria.

## Features

- Typed conditions (numeric, categorical, boolean) with source-clause references
- Mandatory and conditional rules, short-circuit on a failed mandatory condition
- Missing values are never imputed; they make a decision *undetermined* and name the missing fields
- Per-condition explanations generated from the evaluation itself
- Single-scheme checklist baseline for comparison
- Validation script that reports accuracy, undetermined count, and explanation completeness against a ground-truth file
- Streamlit web app

## Project structure

```
scheme-eligibility-advisor/
├── app.py                    Streamlit advisor
├── src/
│   ├── engine.py             Rule loading, condition evaluation, status logic, explanations
│   ├── baseline.py           Single-scheme yes/no checklist (baseline)
│   └── validate.py           Accuracy and explanation-completeness metrics
├── data/
│   ├── schemes.json          Scheme rules (EXAMPLE)
│   ├── sample_profiles.csv   Sample applicant profiles (EXAMPLE)
│   └── sample_ground_truth.csv  Sample expected outcomes (EXAMPLE, replace with manual labels)
├── tests/
│   └── test_engine.py
├── requirements.txt
└── .gitignore
```

## Setup

Requires Python 3.9 or newer.

```bash
python -m venv .venv
# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
```

## Live website (GitHub Pages)

The main frontend is the static site in `docs/`. It runs the rule engine in the browser, so it needs no server and is free to host.

**Publish it:**

1. Push this repository to GitHub (see "Git: first upload" below).
2. On GitHub, open the repository and go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to *Deploy from a branch*.
4. Set **Branch** to `main` and the folder to `/docs`, then click **Save**.
5. After about a minute the site is live at `https://<your-username>.github.io/scheme-eligibility-advisor/`.

Every later `git push` updates the live site automatically.

To preview locally:

```bash
cd docs
python -m http.server 8000
```

Then open http://localhost:8000.

**Keeping the rules in sync:** the browser reads `docs/data/schemes.json`, and the Python code reads `data/schemes.json`. After editing the rules, copy the file:

```bash
cp data/schemes.json docs/data/schemes.json
```

`npm test` checks that the browser engine agrees with the Python sample results.

## Streamlit version (optional)

The original Python app is still included:

```bash
streamlit run app.py
```

Open the URL shown in the terminal (usually http://localhost:8501). It needs a server, so the GitHub Pages site is the one to share publicly.

## Browser tests

```bash
npm test
```

Requires Node.js 18 or newer.

## Run the tests

```bash
python -m pytest -v
```

## Run the validation

```bash
python -m src.validate \
    --profiles data/sample_profiles.csv \
    --truth data/sample_ground_truth.csv
```

The script prints the metrics and writes any mismatches to `results/mismatches.csv`.

### Ground-truth file format

`expected_status` must be one of `eligible`, `not_eligible`, `undetermined`.
`decisive_conditions` is an optional pipe-separated list of condition IDs (for example `SCH-01-C1|SCH-01-C2`) used for the explanation-completeness metric.

| profile_id | scheme_id | expected_status | decisive_conditions |
|------------|-----------|-----------------|---------------------|
| P001 | SCH-01 | eligible | SCH-01-C1\|SCH-01-C2 |

## Adding or changing a scheme

Edit `data/schemes.json`. Each condition has:

| Field | Meaning |
|-------|---------|
| `id` | Unique condition ID |
| `field` | Profile attribute the condition reads |
| `op` | One of `<=`, `>=`, `<`, `>`, `==`, `in` |
| `value` | Required value (a list for `in`) |
| `mandatory` | `true` if failure alone makes the scheme not eligible *and* must be met for eligibility; `false` for a conditional rule |
| `clause` | Source clause in the official guideline (shown in explanations) |

No code change is needed to revise a scheme. Run the tests afterwards.

## Status logic

1. Mandatory conditions are evaluated in order. The first one that fails makes the scheme **not eligible** and the remaining conditions are not checked (the explanation says so).
2. If no mandatory condition failed, the conditional conditions are evaluated.
3. Any failed condition makes the scheme **not eligible**.
4. Otherwise, if any evaluated condition has a missing value, the scheme is **undetermined** and the missing fields are listed.
5. Otherwise the scheme is **eligible**.

The engine never reports eligibility on incomplete information.

## Profile fields used by the example rules

| Field | Type | Example values |
|-------|------|----------------|
| `age` | number | 25 |
| `annual_household_income` | number (rupees) | 250000 |
| `social_category` | text | `General`, `SC`, `ST`, `OBC` |
| `gender` | text | `Female`, `Male`, `Other` |
| `state` | text | `Punjab` |
| `enterprise_registered` | yes / no | true / false |

Text comparisons are case-insensitive and ignore surrounding spaces.

## Git: first upload

```bash
cd scheme-eligibility-advisor
git init
git add .
git commit -m "Initial commit: eligibility advisor"
git branch -M main
git remote add origin https://github.com/<your-username>/scheme-eligibility-advisor.git
git push -u origin main
```

Create the empty repository on GitHub first (without a README, to avoid a merge conflict).

**Do not commit real applicant data.** The `.gitignore` excludes `results/` and common data-file patterns, but check `git status` before every commit.

## Limitations

- The example scheme rules are not official criteria.
- The baseline here reuses the same condition logic with the reasons hidden. A stronger baseline would be an independent implementation.
- Date-period conditions are not implemented yet; add an `op` such as `between_dates` if needed.
- The Streamlit form covers only the fields in the example rules. Extend `app.py` when you add fields.
- The advisor supports applicants and does not replace the administering authority.

import {
  ELIGIBLE,
  NOT_ELIGIBLE,
  UNDETERMINED,
  STATUS_LABELS,
  evaluateProfile,
  checklistAnswer,
  validateProfile,
} from "./engine.js";

const FIELD_IDS = {
  age: "age",
  annual_household_income: "income",
  social_category: "category",
  gender: "gender",
  state: "state",
  enterprise_registered: "registered",
};

const SAMPLE_PROFILE = {
  age: "25",
  income: "250000",
  category: "SC",
  gender: "Female",
  state: "Punjab",
  registered: "yes",
};

const TRACKED = ["age", "income", "category", "gender", "state", "registered"];

const $ = (id) => document.getElementById(id);
const form = $("profile-form");
const errorBox = $("form-error");
const emptyState = $("empty-state");
const resultsBox = $("results");
const summaryBox = $("summary");
const listBox = $("scheme-list");
const baselineBox = $("baseline-result");
const baselineSelect = $("baseline-scheme");
const printBtn = $("print-btn");
const copyBtn = $("copy-btn");
const toggleAllBtn = $("toggle-all");
const noMatch = $("no-match");
const tabs = [...document.querySelectorAll("#filter-tabs [data-filter]")];
const toast = $("toast");

let rules = null;
let lastOutcomes = [];
let lastProfile = null;
let activeFilter = "all";
let toastTimer = null;

// ---------- helpers

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(child));
  }
  return node;
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2400);
}

function readProfile() {
  const value = (id) => $(id).value.trim();
  const number = (id) => {
    const raw = value(id);
    return raw === "" ? null : Number(raw);
  };
  const registeredRaw = form.elements.registered.value;
  return {
    age: number("age"),
    annual_household_income: number("income"),
    social_category: value("category") || null,
    gender: value("gender") || null,
    state: value("state") || null,
    enterprise_registered: registeredRaw === "" ? null : registeredRaw === "yes",
  };
}

function showError(message) {
  errorBox.textContent = message;
  errorBox.hidden = !message;
}

function updateProgress() {
  let filled = 0;
  for (const id of TRACKED) {
    const field = id === "registered"
      ? form.elements.registered.value !== ""
      : $(id).value.trim() !== "";
    if (field) filled++;
    const control = id === "registered" ? form.querySelector("fieldset.field") : $(id);
    const wrapper = id === "registered" ? control : control.closest(".field");
    wrapper?.classList.toggle("is-filled", field);
  }
  $("progress-bar").style.width = `${(filled / TRACKED.length) * 100}%`;
  $("progress-text").textContent = `${filled} of ${TRACKED.length} details added`;
}

// ---------- rendering

function renderSummary(outcomes) {
  const counts = { [ELIGIBLE]: 0, [UNDETERMINED]: 0, [NOT_ELIGIBLE]: 0 };
  outcomes.forEach((o) => counts[o.status]++);
  summaryBox.replaceChildren(
    el("div", { class: "stat stat-eligible" },
      el("span", { class: "stat-num", text: counts[ELIGIBLE] }),
      el("span", { class: "stat-label", text: "Eligible" })),
    el("div", { class: "stat stat-undetermined" },
      el("span", { class: "stat-num", text: counts[UNDETERMINED] }),
      el("span", { class: "stat-label", text: "Needs more information" })),
    el("div", { class: "stat stat-not" },
      el("span", { class: "stat-num", text: counts[NOT_ELIGIBLE] }),
      el("span", { class: "stat-label", text: "Not eligible" })),
  );
}

function renderCondition(line) {
  const icon = { met: "✓", not_met: "✕", unknown: "?", skipped: "–" }[line.result] ?? "•";
  return el("li", { class: `cond cond-${line.result}` },
    el("span", { class: "cond-icon", "aria-hidden": "true", text: icon }),
    el("span", { class: "sr-only", text: `${line.mark}: ` }),
    el("span", { text: line.text }),
  );
}

function renderScheme(outcome) {
  const status = outcome.status;
  const card = el("article", { class: `scheme scheme-${status}`, "data-status": status },
    el("header", { class: "scheme-head" },
      el("div", {},
        el("h3", { class: "scheme-name", text: outcome.scheme_name }),
        el("p", { class: "scheme-id muted small", text: outcome.scheme_id }),
      ),
      el("span", { class: `pill pill-${status}`, text: STATUS_LABELS[status] }),
    ),
  );

  if (outcome.missing_fields.length) {
    const labels = outcome.missing_fields.map((f) => f.replace(/_/g, " "));
    const firstField = FIELD_IDS[outcome.missing_fields[0]];
    card.append(el("div", { class: "missing" },
      el("p", {}, "To settle this result, please provide: ", el("strong", { text: labels.join(", ") }), "."),
      el("button", {
        class: "btn btn-ghost btn-sm",
        type: "button",
        onclick: () => {
          const target = document.getElementById(firstField);
          target?.scrollIntoView({ behavior: "smooth", block: "center" });
          setTimeout(() => target?.focus({ preventScroll: true }), 350);
        },
      }, "Go to field"),
    ));
  }

  card.append(el("details", { class: "why" },
    el("summary", { text: "Why this result?" }),
    el("ul", { class: "conds" }, outcome.explanation.map(renderCondition)),
  ));
  return card;
}

function applyFilter() {
  const cards = [...listBox.querySelectorAll(".scheme")];
  const statusMap = { eligible: ELIGIBLE, undetermined: UNDETERMINED, not_eligible: NOT_ELIGIBLE };
  let shown = 0;
  for (const card of cards) {
    const match = activeFilter === "all" || card.dataset.status === statusMap[activeFilter];
    card.hidden = !match;
    if (match) shown++;
  }
  noMatch.hidden = shown !== 0;
  tabs.forEach((tab) => tab.setAttribute("aria-selected", String(tab.dataset.filter === activeFilter)));
}

function setFilter(filter) {
  activeFilter = filter;
  applyFilter();
}

function renderBaseline(profile) {
  const id = baselineSelect.value;
  if (!id) {
    baselineBox.hidden = true;
    return;
  }
  const { answer } = checklistAnswer(profile, id, rules);
  const name = rules.schemes.find((s) => s.id === id)?.name ?? id;
  const text = { yes: "Yes", no: "No", unknown: "Cannot tell" }[answer];
  baselineBox.hidden = false;
  baselineBox.replaceChildren(
    el("p", { class: "eyebrow", text: "Single-scheme checklist" }),
    el("p", {}, el("strong", { text: name }), ` → ${text}`),
    el("p", { class: "muted small", text: "The checklist gives an answer only, with no reasons." }),
  );
}

function buildSummaryText(outcomes) {
  const lines = ["Scheme Eligibility Advisor: summary", ""];
  for (const o of outcomes) {
    lines.push(`${o.scheme_name} (${o.scheme_id}): ${STATUS_LABELS[o.status]}`);
    if (o.missing_fields.length) {
      lines.push(`  Missing: ${o.missing_fields.map((f) => f.replace(/_/g, " ")).join(", ")}`);
    }
  }
  lines.push("", "Indicative only. The administering authority makes the final decision.");
  return lines.join("\n");
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = el("textarea", { style: "position:fixed;opacity:0" });
    area.value = text;
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

// ---------- events

function onSubmit(event) {
  event.preventDefault();
  const profile = readProfile();
  const errors = validateProfile(profile);
  if (errors.length) {
    showError(errors.join(" "));
    return;
  }
  showError("");

  const outcomes = evaluateProfile(profile, rules);
  lastOutcomes = outcomes;
  lastProfile = profile;

  renderSummary(outcomes);
  listBox.replaceChildren(...outcomes.map(renderScheme));
  renderBaseline(profile);

  emptyState.hidden = true;
  resultsBox.hidden = false;
  printBtn.hidden = false;
  activeFilter = "all";
  applyFilter();
  toggleAllBtn.textContent = "Expand all";

  resultsBox.scrollIntoView({ behavior: "smooth", block: "start" });
  showToast(`Checked ${outcomes.length} schemes`);
}

function onReset() {
  setTimeout(() => {
    showError("");
    resultsBox.hidden = true;
    emptyState.hidden = false;
    printBtn.hidden = true;
    baselineBox.hidden = true;
    lastOutcomes = [];
    updateProgress();
  }, 0);
}

function loadSample() {
  for (const [id, value] of Object.entries(SAMPLE_PROFILE)) {
    if (id === "registered") {
      form.elements.registered.value = value;
    } else {
      $(id).value = value;
    }
  }
  updateProgress();
  showToast("Sample profile loaded");
}

function toggleAll() {
  const items = [...listBox.querySelectorAll("details.why")];
  const anyClosed = items.some((d) => !d.open);
  items.forEach((d) => (d.open = anyClosed));
  toggleAllBtn.textContent = anyClosed ? "Collapse all" : "Expand all";
}

// Open every explanation before printing so the PDF includes the reasons.
let wasOpen = [];
function beforePrint() {
  wasOpen = [...listBox.querySelectorAll("details.why")].map((d) => d.open);
  listBox.querySelectorAll("details.why").forEach((d) => (d.open = true));
}
function afterPrint() {
  listBox.querySelectorAll("details.why").forEach((d, i) => (d.open = wasOpen[i]));
}

async function onCopy() {
  if (!lastOutcomes.length) return;
  const ok = await copyText(buildSummaryText(lastOutcomes));
  showToast(ok ? "Summary copied to clipboard" : "Copy was blocked by the browser");
}

function setupReveal() {
  const items = document.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in window)) {
    items.forEach((n) => n.classList.add("in"));
    return;
  }
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add("in");
        io.unobserve(entry.target);
      }
    }
  }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
  items.forEach((n) => io.observe(n));
}

function setupScrollUI() {
  const toTop = $("to-top");
  const onScroll = () => {
    toTop.hidden = window.scrollY < 600;
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  toTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
  onScroll();
}

async function init() {
  setupReveal();
  setupScrollUI();

  try {
    const response = await fetch("data/schemes.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    rules = await response.json();
  } catch (err) {
    showError("The scheme rules could not be loaded. Please refresh the page.");
    console.error(err);
    return;
  }

  for (const scheme of rules.schemes) {
    baselineSelect.append(el("option", { value: scheme.id, text: `${scheme.id}: ${scheme.name}` }));
  }

  form.addEventListener("submit", onSubmit);
  form.addEventListener("reset", onReset);
  form.addEventListener("input", updateProgress);
  form.addEventListener("change", updateProgress);
  $("reset-btn").addEventListener("click", () => showToast("Form cleared"));
  $("sample-btn").addEventListener("click", loadSample);
  $("hero-sample").addEventListener("click", () => {
    loadSample();
    document.getElementById("check").scrollIntoView({ behavior: "smooth" });
  });

  tabs.forEach((tab) => tab.addEventListener("click", () => setFilter(tab.dataset.filter)));
  toggleAllBtn.addEventListener("click", toggleAll);
  copyBtn.addEventListener("click", onCopy);
  printBtn.addEventListener("click", () => window.print());
  window.addEventListener("beforeprint", beforePrint);
  window.addEventListener("afterprint", afterPrint);

  updateProgress();
}

init();

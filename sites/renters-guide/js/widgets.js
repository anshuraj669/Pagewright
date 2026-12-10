// The guide's three page features. Each one has methods that both its own form and the
// WebMCP tools call: refusals come back as {ok: false, reason, field} with nothing
// changed; operations never move focus (the form handlers do).

import { NOTICE_TYPES, calculateDeadline, todayIso } from "./deadlines.js";

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== null && value !== false) node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.filter(Boolean));
  return node;
}

function field(label, control, hint) {
  const id = control.id;
  return el("div", { class: "w-field" }, el("label", { for: id, text: label }), control, hint ? el("p", { class: "w-hint", text: hint }) : null);
}

function select(id, options, placeholder) {
  const s = el("select", { id, name: id });
  if (placeholder) s.append(el("option", { value: "", text: placeholder }));
  for (const [value, label] of options) s.append(el("option", { value, text: label }));
  return s;
}

// ------------------------------------------------------------------ deadlines

export class DeadlineCalculator {
  constructor(mount) {
    this.mount = mount;
    this.result = null;
  }

  render() {
    if (!this.mount) return;
    this.type = select("dl-type", Object.entries(NOTICE_TYPES).map(([id, t]) => [id, t.label]), "Choose the paper you got");
    this.date = el("input", { id: "dl-date", name: "dl-date", type: "date", max: todayIso() });
    this.years = el("input", { id: "dl-years", name: "dl-years", type: "number", min: "0", max: "99", value: "0", inputmode: "numeric" });
    this.out = el("div", { class: "w-result", "aria-live": "polite" });
    const form = el("form", { class: "w-form", onsubmit: (event) => {
      event.preventDefault();
      const result = this.fill({ noticeType: this.type.value, receivedOn: this.date.value, yearsInHome: Number(this.years.value || 0) });
      if (!result.ok) {
        const target = { noticeType: this.type, receivedOn: this.date, yearsInHome: this.years }[result.field];
        target?.focus();
      }
    } },
    el("h3", { text: "Deadline calculator" }),
    el("div", { class: "w-row" }, field("Paper you received", this.type), field("Date you received it", this.date), field("Years in the home", this.years, "Matters for end-of-tenancy notices.")),
    el("button", { type: "submit", class: "w-primary", text: "Work out my deadline" }),
    this.out);
    this.mount.append(form);
  }

  /** Fill the form and show the result on the page. */
  fill(args) {
    const result = calculateDeadline(args);
    if (this.type) {
      if (args.noticeType) this.type.value = args.noticeType;
      if (args.receivedOn) this.date.value = args.receivedOn;
      if (args.yearsInHome !== undefined) this.years.value = String(args.yearsInHome);
      this.paint(result);
    }
    this.result = result;
    return result;
  }

  paint(result) {
    this.out.textContent = "";
    if (!result.ok) {
      this.out.append(el("p", { class: "w-error", role: "alert", text: result.reason }));
      return;
    }
    this.out.className = `w-result is-${result.status}`;
    this.out.append(
      el("p", { class: "w-big" }, el("strong", { text: result.deadline.label }), document.createTextNode(` — ${result.status === "passed" ? `${-result.daysLeft} days ago` : `${result.daysLeft} days left`}`)),
      el("p", { text: `By then: ${result.todo}. ${result.label}, counted as ${result.counting} (${result.rule}).` }),
      el("p", { class: "w-hint", text: result.note }),
    );
  }

  getState() {
    return this.result;
  }
}

// ------------------------------------------------------------------ repair letter

export const REPAIR_ISSUES = {
  heating: { label: "No heating", emergency: true },
  water: { label: "No running water", emergency: true },
  gas: { label: "Gas smell", emergency: true },
  sewage: { label: "Sewage leak", emergency: true },
  lock: { label: "Front door will not lock", emergency: true },
  leak: { label: "Water leak or damp", emergency: false },
  mould: { label: "Mould", emergency: false },
  electrics: { label: "Electrical fault", emergency: false },
  appliance: { label: "Broken appliance the landlord provided", emergency: false },
  pests: { label: "Pests", emergency: false },
  other: { label: "Something else", emergency: false },
};

export class RepairLetter {
  constructor(mount) {
    this.mount = mount;
    this.values = { issue: "", details: "", noticedOn: "", tenantName: "", address: "", landlordName: "" };
  }

  render() {
    if (!this.mount) return;
    this.inputs = {
      issue: select("rl-issue", Object.entries(REPAIR_ISSUES).map(([id, i]) => [id, `${i.label}${i.emergency ? " (emergency)" : ""}`]), "Choose the problem"),
      details: el("textarea", { id: "rl-details", name: "rl-details", rows: "3", maxlength: "600", placeholder: "Where it is, since when, what you have tried" }),
      noticedOn: el("input", { id: "rl-noticed", name: "rl-noticed", type: "date", max: todayIso() }),
      tenantName: el("input", { id: "rl-name", name: "rl-name", maxlength: "80", autocomplete: "name" }),
      address: el("input", { id: "rl-address", name: "rl-address", maxlength: "160", autocomplete: "street-address" }),
      landlordName: el("input", { id: "rl-landlord", name: "rl-landlord", maxlength: "80" }),
    };
    for (const [key, input] of Object.entries(this.inputs)) {
      input.addEventListener("input", () => {
        this.values[key] = input.value;
        this.paintLetter();
      });
    }
    this.preview = el("pre", { class: "w-letter", "aria-live": "polite" });
    this.copyButton = el("button", { type: "button", class: "w-secondary", text: "Copy letter", onclick: () => this.copy() });
    this.downloadButton = el("button", { type: "button", class: "w-primary", text: "Download letter", onclick: () => this.download() });
    this.mount.append(el("div", { class: "w-form" },
      el("h3", { text: "Repair request letter" }),
      el("p", { class: "w-hint", text: "Stays on this device. Nothing is sent: print it or email it to your landlord yourself." }),
      el("div", { class: "w-row" }, field("Problem", this.inputs.issue), field("First noticed", this.inputs.noticedOn)),
      field("Details", this.inputs.details),
      el("div", { class: "w-row" }, field("Your name", this.inputs.tenantName), field("Landlord's name", this.inputs.landlordName)),
      field("Address of the home", this.inputs.address),
      this.preview,
      el("div", { class: "w-actions" }, this.downloadButton, this.copyButton)));
    this.paintLetter();
  }

  /** Fill some fields. Fields left out keep what the visitor typed. */
  fill(args) {
    if (args.issue !== undefined && !REPAIR_ISSUES[args.issue]) return { ok: false, field: "issue", reason: `Unknown problem. Use one of: ${Object.keys(REPAIR_ISSUES).join(", ")}.` };
    if (args.noticedOn && args.noticedOn > todayIso()) return { ok: false, field: "noticedOn", reason: "That date is in the future." };
    for (const [key, value] of Object.entries(args)) {
      if (!Object.hasOwn(this.values, key)) continue;
      this.values[key] = String(value).slice(0, key === "details" ? 600 : key === "address" ? 160 : 80);
      if (this.inputs) this.inputs[key].value = this.values[key];
    }
    this.paintLetter();
    return { ok: true, letter_preview: this.letterText(), deadline_rule: this.deadlineRule(), note: "The letter is filled in on the page. The visitor downloads or copies it; nothing is sent." };
  }

  deadlineRule() {
    const issue = REPAIR_ISSUES[this.values.issue];
    if (!issue) return "";
    return issue.emergency ? "an emergency: the landlord must fix it within 24 hours (Housing Code §5.3)" : "the landlord must fix it within 14 days of this written request (Housing Code §5.3)";
  }

  letterText() {
    const v = this.values;
    const issue = REPAIR_ISSUES[v.issue];
    const today = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
    return [
      today,
      "",
      `Dear ${v.landlordName.trim() || "[landlord's name]"},`,
      "",
      `I am writing to ask for a repair at ${v.address.trim() || "[address]"}.`,
      `The problem: ${issue ? issue.label.toLowerCase() : "[problem]"}${v.noticedOn ? `, first noticed on ${v.noticedOn}` : ""}.`,
      v.details.trim() ? `Details: ${v.details.trim()}` : "",
      "",
      issue ? `Under the Wrenford Housing Code §5.3 this is ${this.deadlineRule().replace(/ \(Housing Code §5\.3\)$/, "")}.` : "Under the Wrenford Housing Code §5.3, please make this repair within the time the Code allows.",
      "Please tell me in writing when the repair will be made and give 24 hours' notice before entering.",
      "",
      "Yours sincerely,",
      v.tenantName.trim() || "[your name]",
    ].filter((line, i, all) => !(line === "" && all[i - 1] === "")).join("\n");
  }

  paintLetter() {
    if (this.preview) this.preview.textContent = this.letterText();
  }

  async copy() {
    try {
      await navigator.clipboard.writeText(this.letterText());
      this.copyButton.textContent = "Copied";
    } catch {
      this.copyButton.textContent = "Select the letter to copy";
    }
    setTimeout(() => { this.copyButton.textContent = "Copy letter"; }, 2000);
  }

  download() {
    const blob = new Blob([this.letterText()], { type: "text/plain" });
    const a = el("a", { href: URL.createObjectURL(blob), download: "repair-request.txt" });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  getState() {
    const filled = Object.fromEntries(Object.entries(this.values).map(([k, v]) => [k, v ? (k === "tenantName" || k === "address" ? "(filled in)" : v) : ""]));
    return { fields: filled, deadline_rule: this.deadlineRule() };
  }
}

// ------------------------------------------------------------------ callback

export const CALLBACK_TOPICS = {
  eviction: "Eviction notice or court papers",
  repairs: "Repairs",
  deposit: "Security deposit",
  "rent-increase": "Rent increase",
  discrimination: "Unfair treatment",
  other: "Something else",
};
export const CALLBACK_TIMES = { morning: "Weekday morning (9–12)", afternoon: "Weekday afternoon (12–5)" };
const STORE_KEY = "wrenford-callbacks";

/**
 * Demo callback requests to the (made-up) Tenant Help Desk. They are kept in this
 * browser's storage; no one will call. The flow is real: checked input, a
 * confirmation the visitor sees before anything is saved, and a reference number.
 */
export class HelpCallback {
  constructor(mount, storage = globalThis.localStorage) {
    this.mount = mount;
    this.storage = storage;
    this.last = null;
  }

  render(onSubmit) {
    if (!this.mount) return;
    this.inputs = {
      topic: select("cb-topic", Object.entries(CALLBACK_TOPICS), "Choose a topic"),
      preferredTime: select("cb-time", Object.entries(CALLBACK_TIMES), "Choose a time"),
      name: el("input", { id: "cb-name", name: "cb-name", maxlength: "80", autocomplete: "name" }),
      phone: el("input", { id: "cb-phone", name: "cb-phone", type: "tel", maxlength: "24", autocomplete: "tel" }),
    };
    this.out = el("div", { class: "w-result", "aria-live": "polite" });
    const form = el("form", { class: "w-form", onsubmit: async (event) => {
      event.preventDefault();
      const args = Object.fromEntries(Object.entries(this.inputs).map(([k, input]) => [k, input.value]));
      const check = this.check(args);
      if (!check.ok) {
        this.paintError(check.reason);
        this.inputs[check.field]?.focus();
        return;
      }
      await onSubmit(args);
    } },
    el("h3", { text: "Ask the Tenant Help Desk to call you" }),
    el("p", { class: "w-hint", text: "Demo: requests are kept in this browser only, and no one will call." }),
    el("div", { class: "w-row" }, field("Topic", this.inputs.topic), field("When", this.inputs.preferredTime)),
    el("div", { class: "w-row" }, field("Your name", this.inputs.name), field("Phone", this.inputs.phone)),
    el("button", { type: "submit", class: "w-primary", text: "Request a callback" }),
    this.out);
    this.mount.append(form);
  }

  /** Read-only check: what the request would be, or why it would be refused. */
  check({ topic, preferredTime, name, phone } = {}) {
    if (!CALLBACK_TOPICS[topic]) return { ok: false, field: "topic", reason: "Choose a topic." };
    if (!CALLBACK_TIMES[preferredTime]) return { ok: false, field: "preferredTime", reason: "Choose a morning or afternoon callback." };
    const cleanName = String(name || "").trim();
    if (cleanName.length < 2 || cleanName.length > 80) return { ok: false, field: "name", reason: "Give a name of 2 to 80 characters." };
    const digits = String(phone || "").replace(/[\s()+.-]/g, "");
    if (!/^\d{7,15}$/.test(digits)) return { ok: false, field: "phone", reason: "Give a phone number of 7 to 15 digits." };
    const duplicate = this.list().find((r) => r.phoneDigits === digits && r.topic === topic && r.status === "requested");
    if (duplicate) return { ok: false, field: "phone", reason: `A callback about this topic is already requested for this number (reference ${duplicate.reference}).` };
    return { ok: true, topic: CALLBACK_TOPICS[topic], time: CALLBACK_TIMES[preferredTime], name: cleanName, phone: String(phone).trim(), phoneDigits: digits };
  }

  /** Save the request. The caller has already shown the visitor the confirmation. */
  submit(args) {
    const check = this.check(args);
    if (!check.ok) return check;
    const reference = `WHD-${Math.random().toString(36).slice(2, 6).toUpperCase()}${String(Date.now()).slice(-3)}`;
    const record = { reference, topic: args.topic, preferredTime: args.preferredTime, name: check.name, phoneDigits: check.phoneDigits, status: "requested", at: new Date().toISOString() };
    this.storage.setItem(STORE_KEY, JSON.stringify([...this.list(), record]));
    this.last = record;
    this.paintDone(record);
    return { ok: true, reference, topic: check.topic, when: check.time, status: "Requested (demo: kept in this browser; no one will call)." };
  }

  list() {
    try {
      return JSON.parse(this.storage.getItem(STORE_KEY) || "[]");
    } catch {
      return [];
    }
  }

  paintError(message) {
    if (!this.out) return;
    this.out.textContent = "";
    this.out.append(el("p", { class: "w-error", role: "alert", text: message }));
  }

  paintDone(record) {
    if (!this.out) return;
    this.out.textContent = "";
    this.out.className = "w-result is-open";
    this.out.append(el("p", { class: "w-big" }, el("strong", { text: `Requested: ${record.reference}` })), el("p", { text: `${CALLBACK_TOPICS[record.topic]}, ${CALLBACK_TIMES[record.preferredTime].toLowerCase()}. Demo only: no one will call.` }));
  }

  getState() {
    return this.last ? { last_request: { reference: this.last.reference, topic: this.last.topic, status: this.last.status } } : { last_request: null };
  }
}

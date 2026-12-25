// Notice deadlines under the (made-up) Wrenford Housing Code, worked out by code, never
// by the model. The page's calculator, the agent's tool and the bridge all call this.

export const NOTICE_TYPES = {
  "pay-or-quit": { label: "Pay or quit (unpaid rent)", days: 14, business: false, rule: "§7.1(a)", what: "pay all the rent owed" },
  "fix-or-quit": { label: "Fix or quit (other lease breach)", days: 10, business: false, rule: "§7.1(b)", what: "fix the problem named in the notice" },
  "no-fault": { label: "End of tenancy (no fault)", days: 60, business: false, rule: "§7.2", what: "move out, unless the notice is invalid" },
  "court-summons": { label: "Housing Court summons", days: 10, business: true, rule: "§9.3", what: "file a written answer with the Housing Court" },
};

const DAY = 86400000;

/** Today as YYYY-MM-DD in the visitor's time zone; tests pass their own. */
export function todayIso(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function parseIso(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? date : null;
}

function fmt(date) {
  const iso = date.toISOString().slice(0, 10);
  const label = date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return { iso, label };
}

/**
 * Work out a notice's deadline.
 *
 * :param args: {noticeType, receivedOn: "YYYY-MM-DD", yearsInHome?: number}
 * :param today: "YYYY-MM-DD" (defaults to the visitor's today).
 * :return: {ok, noticeType, label, received, deadline, daysLeft, counting, rule, todo,
 *   status} or {ok: false, reason, field}
 */
export function calculateDeadline({ noticeType, receivedOn, yearsInHome = 0 } = {}, today = todayIso()) {
  const type = NOTICE_TYPES[noticeType];
  if (!type) return { ok: false, field: "noticeType", reason: `Choose a notice type: ${Object.keys(NOTICE_TYPES).join(", ")}.` };
  const received = parseIso(receivedOn);
  if (!received) return { ok: false, field: "receivedOn", reason: "Give the date you received the paper as YYYY-MM-DD." };
  const now = parseIso(today);
  if (received > now) return { ok: false, field: "receivedOn", reason: "That date is in the future. Give the day you actually received the paper." };
  if (!Number.isFinite(yearsInHome) || yearsInHome < 0 || yearsInHome > 99) return { ok: false, field: "yearsInHome", reason: "Years in the home must be between 0 and 99." };
  let days = type.days;
  let rule = type.rule;
  if (noticeType === "no-fault" && yearsInHome > 2) {
    days = 90;
    rule = "§7.2 (more than two years in the home)";
  }
  let deadline;
  if (type.business) {
    deadline = new Date(received);
    let counted = 0;
    while (counted < days) {
      deadline = new Date(deadline.getTime() + DAY);
      const weekday = deadline.getUTCDay();
      if (weekday !== 0 && weekday !== 6) counted++;
    }
  } else {
    deadline = new Date(received.getTime() + days * DAY);
  }
  const daysLeft = Math.round((deadline - now) / DAY);
  const status = daysLeft < 0 ? "passed" : daysLeft <= 3 ? "urgent" : "open";
  return {
    ok: true,
    noticeType,
    label: type.label,
    received: fmt(received),
    deadline: fmt(deadline),
    today: fmt(now),
    daysLeft,
    counting: `${days} ${type.business ? "business days (Mon–Fri)" : "calendar days"} from the day after you received it`,
    rule: `Wrenford Housing Code ${rule}`,
    todo: type.what,
    status,
    note: status === "passed"
      ? "This deadline has passed. Contact the Tenant Help Desk or the library's legal clinic today: you may still have options."
      : "Public holidays are not counted out in this demo calculator. Check your notice and get advice if unsure.",
  };
}

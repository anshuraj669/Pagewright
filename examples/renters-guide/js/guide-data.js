// The Wrenford Renters' Guide: every section of the page, in two authored versions.
// Wrenford is a made-up city and these are made-up rules, written for this demo.
// Nothing here is legal advice for any real place.
//
// Each section has:
//   id, title, audience ("renter" | "landlord" | "both"), situations it helps with,
//   summary (one line), body (the standard text) and plain (the same rules in plain
//   words, written by a person, not generated). Paragraphs are strings; a list is
//   {list: [...]}. The page, the agent tools and the bridge all read this one file.

export const GUIDE = {
  city: "Wrenford",
  title: "Wrenford Renters' Guide",
  updated: "2026-11-30",
  disclaimer: "Wrenford is a made-up city. This guide and its rules are a demonstration, not legal advice.",
};

export const PERSONAS = {
  renter: { label: "Renter", description: "You rent a home in Wrenford." },
  landlord: { label: "Landlord", description: "You rent out a home in Wrenford." },
  everyone: { label: "Everyone", description: "Show every section in the usual order." },
};

export const SITUATIONS = {
  eviction: "An eviction notice or a court paper",
  repairs: "Repairs that are not getting done",
  deposit: "A security deposit",
  "rent-increase": "A rent increase",
  discrimination: "Unfair treatment or discrimination",
  "moving-out": "Moving out",
  "moving-in": "Moving in or signing a lease",
  "first-rental": "Renting out a home for the first time",
};

export const SECTIONS = [
  {
    id: "start-here",
    title: "How this guide works",
    audience: "both",
    situations: [],
    summary: "Who the guide is for and where to get help fast.",
    body: [
      "This guide explains the main rules of the Wrenford Housing Code for people who rent homes and the people who rent them out. Each section says who it is for. Deadlines are counted in calendar days unless a section says otherwise.",
      "If a deadline in this guide has already passed, or you have received court papers, contact the Wrenford Tenant Help Desk or the free legal clinic at the Wrenford Public Library as soon as you can.",
    ],
    plain: [
      "This guide explains Wrenford's renting rules for renters and landlords. Each part says who it is for.",
      "Got court papers, or think you missed a deadline? Get free help today: the Tenant Help Desk or the library's legal clinic.",
    ],
  },
  {
    id: "eviction-notice",
    title: "You got an eviction notice",
    audience: "renter",
    situations: ["eviction"],
    summary: "What each notice means and how many days you have.",
    body: [
      "A notice from your landlord is not an eviction. Only the Wrenford Housing Court can order you to leave, and only after a hearing you are told about in writing. Your landlord may not change the locks, remove your belongings or shut off utilities to make you leave (Housing Code §7.4).",
      "There are three kinds of notice:",
      { list: [
        "Pay or quit: you owe rent. You have 14 days from the day you received it to pay in full. If you pay within that time, the tenancy continues.",
        "Fix or quit: you broke a lease term other than rent. You have 10 days to fix the problem.",
        "End of tenancy (no fault): the landlord wants the home back for a reason the Code allows. You get 60 days' notice, or 90 days if you have lived there more than two years.",
      ] },
      "If you receive a court summons, you must file a written answer with the Housing Court within 10 business days. If you do not answer, the court can decide without hearing you.",
      "Use the deadline calculator below to work out your dates from the day you received the paper.",
    ],
    plain: [
      "A letter from your landlord does not mean you must leave now. Only a judge can order that, after a hearing. Your landlord is not allowed to change the locks or cut off water or power.",
      "Check which notice you got:",
      { list: [
        "\"Pay or quit\": you owe rent. Pay all of it within 14 days and you can stay.",
        "\"Fix or quit\": the landlord says you broke a rule in your lease. You have 10 days to fix it.",
        "\"End of tenancy\": the landlord wants the home back. You get 60 days, or 90 days if you have lived there over two years.",
      ] },
      "Got papers from the court? You must answer in writing within 10 working days. If you don't, you can lose without being heard.",
      "Put in the date you got the paper and the calculator below shows your deadlines.",
    ],
    widget: "deadlines",
  },
  {
    id: "ending-tenancy",
    title: "Ending a tenancy lawfully",
    audience: "landlord",
    situations: ["eviction"],
    summary: "The notices a landlord must give, and what is never allowed.",
    body: [
      "To end a tenancy you must give the right written notice, delivered in person or by tracked mail, and then, if the renter stays, apply to the Wrenford Housing Court. Notice periods are 14 days for unpaid rent, 10 days for another lease breach, and 60 days (90 days after two years) to end a tenancy without fault.",
      "A no-fault notice must state one of the reasons in Housing Code §7.2: you or a close relative will live in the home, major renovation that needs the home empty, or withdrawal of the home from the rental market.",
      "Self-help eviction is never allowed: changing locks, removing belongings or cutting utilities can lead to fines and damages (Housing Code §7.4).",
    ],
    plain: [
      "To end a tenancy, give the renter the right written notice: 14 days for unpaid rent, 10 days for another broken rule, or 60 days (90 after two years) when it is no one's fault.",
      "A no-fault notice must say why: you or close family will move in, big renovation, or you stop renting the home out.",
      "Never change the locks, remove things or cut utilities to make someone leave. Only the court can order it.",
    ],
  },
  {
    id: "repairs",
    title: "Getting repairs done",
    audience: "renter",
    situations: ["repairs"],
    summary: "How to ask in writing, the landlord's deadlines, and what to do next.",
    body: [
      "Ask for repairs in writing and keep a copy. Your landlord must fix an emergency within 24 hours: no heat in winter, no running water, a gas smell, sewage, or a door that will not lock. Other repairs must be made within 14 days of your written request (Housing Code §5.3).",
      "If the deadline passes, you may report the problem to Wrenford Housing Inspection, which can order the repair. For repairs that cost no more than one month's rent, you may also hire a licensed tradesperson and deduct the cost from your next rent, after giving your landlord 7 days' written warning and keeping every receipt.",
      "Your landlord may not raise your rent or give you a no-fault notice for six months after you ask for repairs in good faith (Housing Code §5.8).",
      "Use the repair request letter below to write your request.",
    ],
    plain: [
      "Ask for repairs in writing, and keep a copy. Emergencies (no heat, no water, gas smell, sewage, a door that won't lock) must be fixed within 24 hours. Other repairs within 14 days.",
      "Still not fixed? Call Housing Inspection. For small repairs (up to one month's rent), you can pay for it yourself and take it off your rent, but only after a 7-day written warning, and keep the receipts.",
      "Your landlord can't punish you for asking: no rent rise or no-fault notice for six months.",
      "The letter builder below writes the request for you.",
    ],
    widget: "repair-letter",
  },
  {
    id: "repair-duties",
    title: "Your repair duties as a landlord",
    audience: "landlord",
    situations: ["repairs", "first-rental"],
    summary: "Response times, access notice and keeping records.",
    body: [
      "You must keep the home safe and in good repair. Respond to emergencies within 24 hours and other written repair requests within 14 days. If parts are delayed, tell the renter in writing and give a new date.",
      "To enter for repairs, give at least 24 hours' written notice unless it is an emergency. Keep a log of each request, your reply and the date of the repair.",
    ],
    plain: [
      "Keep the home safe. Fix emergencies within 24 hours and other repairs within 14 days. If a part is late, tell the renter in writing.",
      "Give 24 hours' written notice before you go in to repair, unless it's an emergency. Write down every request and when you fixed it.",
    ],
  },
  {
    id: "deposits",
    title: "Security deposits",
    audience: "both",
    situations: ["deposit", "moving-out", "moving-in", "first-rental"],
    summary: "How much, how it is kept, and when it comes back.",
    body: [
      "A security deposit can be no more than one and a half months' rent. The landlord must give a receipt and a written list of the home's condition at move-in.",
      "Within 21 days after the renter moves out, the landlord must return the deposit, or return part of it with an itemised list of deductions and receipts. Normal wear and tear, such as faded paint or light carpet wear, cannot be deducted.",
      "If the deposit is not returned on time, the renter may claim up to twice the amount withheld in Wrenford Small Claims Court.",
    ],
    plain: [
      "A deposit can be at most one and a half months' rent. You should get a receipt and a list of the home's condition when you move in.",
      "The landlord has 21 days after move-out to give it back, or explain in writing, with receipts, what was kept and why. Normal wear, like faded paint, can't be charged.",
      "Late? The renter can ask small claims court for up to double what was kept.",
    ],
  },
  {
    id: "rent-increases",
    title: "Rent increases",
    audience: "both",
    situations: ["rent-increase"],
    summary: "Notice periods and the cap on older buildings.",
    body: [
      "Rent can rise at most once every 12 months, and only with 60 days' written notice. In buildings first occupied before 1990, an increase cannot be more than 5% in any 12 months (Housing Code §6.1).",
      "An increase that does not follow these rules has no effect: the renter keeps paying the old rent. A renter who is unsure may ask the Tenant Help Desk to check the notice.",
    ],
    plain: [
      "Rent can go up once a year at most, with 60 days' written notice. In buildings from before 1990, by no more than 5%.",
      "If those rules weren't followed, the old rent still applies. The Tenant Help Desk can check a notice for you.",
    ],
  },
  {
    id: "fair-housing",
    title: "Fair housing",
    audience: "both",
    situations: ["discrimination", "first-rental", "moving-in"],
    summary: "Who is protected and how to report unfair treatment.",
    body: [
      "It is unlawful to refuse to rent, set different terms or harass someone because of race, colour, religion, sex, disability, family status, age, national origin or source of income, including housing vouchers (Housing Code §3.1).",
      "Landlords must allow reasonable changes for disabled renters, such as an assistance animal or a grab bar. Reports can be made to the Wrenford Fair Housing Office within one year of what happened.",
    ],
    plain: [
      "A landlord can't treat you differently because of who you are: your race, religion, sex, disability, family, age, where you are from, or that you pay with a housing voucher.",
      "Disabled renters can ask for reasonable changes, like an assistance animal. You have one year to report unfair treatment.",
    ],
  },
  {
    id: "moving-out",
    title: "Moving out",
    audience: "renter",
    situations: ["moving-out", "deposit"],
    summary: "Your notice, the final inspection and getting your deposit back.",
    body: [
      "On a month-to-month tenancy, give 30 days' written notice. On a fixed-term lease, you may leave early only if the lease allows it or the landlord agrees in writing.",
      "Ask for a joint inspection before you hand back the keys, take dated photos of every room, and give your new address in writing so the deposit can reach you.",
    ],
    plain: [
      "Month-to-month? Give 30 days' notice in writing. On a fixed lease you can only leave early if the lease or the landlord says so in writing.",
      "Before you hand back the keys, walk through the home with the landlord, take dated photos, and give your new address for the deposit.",
    ],
  },
  {
    id: "first-rental",
    title: "Renting out a home for the first time",
    audience: "landlord",
    situations: ["first-rental", "moving-in"],
    summary: "Registration, safety checks and the lease.",
    body: [
      "Every rental home in Wrenford must be registered with Housing Inspection before a renter moves in. Registration needs a working smoke and carbon monoxide alarm in each sleeping area and a gas safety check from the last 12 months.",
      "Use a written lease that states the rent, the deposit, who pays which utilities and how to ask for repairs. Give the renter a copy of this guide's summary at move-in.",
    ],
    plain: [
      "Register the home with Housing Inspection before anyone moves in. You need smoke and carbon monoxide alarms and a gas safety check from the past year.",
      "Write a lease that says the rent, the deposit, who pays which bills, and how to ask for repairs.",
    ],
  },
  {
    id: "free-help",
    title: "Free help in Wrenford",
    audience: "both",
    situations: ["eviction", "repairs", "deposit", "rent-increase", "discrimination", "moving-out", "moving-in", "first-rental"],
    summary: "Who to call, and the library's free legal clinic.",
    body: [
      "The Wrenford Tenant Help Desk answers questions from renters and landlords on weekdays and can call you back. Ask for a callback below.",
      "The Wrenford Public Library runs a free legal clinic with volunteer lawyers. Its own assistant can tell you the next session and how to book.",
      "The Wrenford Mediation Service helps renters and landlords agree without going to court. Both sides must agree to take part.",
    ],
    plain: [
      "The Tenant Help Desk answers renters and landlords on weekdays. Ask it to call you back below.",
      "The library has a free legal clinic with volunteer lawyers. The library's assistant knows the next date.",
      "The Mediation Service helps both sides agree without court, if both want to.",
    ],
    widget: "callback",
  },
];

export const SECTION_IDS = SECTIONS.map((s) => s.id);

/** Find a section by id. */
export function sectionById(id) {
  return SECTIONS.find((s) => s.id === id) || null;
}

/** A section's text as plain strings, in the standard or plain version. */
export function sectionText(section, version = "standard") {
  const parts = version === "plain" ? section.plain : section.body;
  return parts.map((p) => (typeof p === "string" ? p : p.list.map((item) => `- ${item}`).join("\n"))).join("\n\n");
}

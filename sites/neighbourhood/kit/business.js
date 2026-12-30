// The shape of business.json: everything a shop owner typed, and the only source of facts
// about the shop on the neighbourhood page and for its assistant. checkBusiness() is shared
// by the page, the form, the build and the tests, so an owner sees the same messages everywhere.

export const KINDS = {
  cafe: "Café",
  restaurant: "Restaurant",
  shop: "Shop",
  repair: "Repairs",
  health: "Health and pharmacy",
  beauty: "Hair and beauty",
  services: "Services",
  other: "Other",
};

/** Each kind as a noun for sentences, such as "a repair shop". */
export const KIND_NOUNS = {
  cafe: "café",
  restaurant: "restaurant",
  shop: "shop",
  repair: "repair shop",
  health: "pharmacy or health service",
  beauty: "hair and beauty salon",
  services: "local service",
  other: "local business",
};

/**
 * The website templates. Each kind of shop has its own, with its own layout, type, colours
 * and order of sections; an owner can pick any of them and then change every part of it.
 * business.theme.style picks one; the other theme fields override its defaults.
 */
export const THEMES = {
  market: {
    label: "Market", kind: "cafe", note: "Warm and friendly, with a striped awning and menu cards.",
    defaults: { primary: "#8a4b2a", accent: "#ffc857", font: "classic", hero: "left", offers: "cards", corners: "round", sections: ["about", "offerings", "hours", "booking", "faqs", "assistant"] },
  },
  bistro: {
    label: "Bistro", kind: "restaurant", note: "Candle-lit and dark, a centred welcome and a printed-menu look.",
    defaults: { primary: "#9b2c3a", accent: "#d8b36a", font: "elegant", hero: "center", offers: "menu", corners: "square", sections: ["about", "offerings", "booking", "hours", "faqs", "assistant"] },
  },
  boutique: {
    label: "Boutique", kind: "shop", note: "Calm and editorial, with big type and a product gallery.",
    defaults: { primary: "#141414", accent: "#b08d57", font: "elegant", hero: "left", offers: "tiles", corners: "square", sections: ["offerings", "about", "hours", "faqs", "booking", "assistant"] },
  },
  workshop: {
    label: "Workshop", kind: "repair", note: "Bold and dark, with hazard tape and a clear price list.",
    defaults: { primary: "#2d5b8a", accent: "#fbbf24", font: "bold", hero: "left", offers: "table", corners: "soft", sections: ["offerings", "hours", "booking", "faqs", "about", "assistant"] },
  },
  clinic: {
    label: "Clinic", kind: "health", note: "Clean and reassuring, with today's hours up front.",
    defaults: { primary: "#1f6e64", accent: "#7fd3c4", font: "modern", hero: "split", offers: "cards", corners: "round", sections: ["hours", "offerings", "faqs", "booking", "about", "assistant"] },
  },
  salon: {
    label: "Salon", kind: "beauty", note: "Soft and pretty, with flowing shapes and a treatment gallery.",
    defaults: { primary: "#c2527a", accent: "#f6b8cb", font: "friendly", hero: "center", offers: "tiles", corners: "round", sections: ["offerings", "booking", "about", "hours", "faqs", "assistant"] },
  },
  studio: {
    label: "Studio", kind: "services", note: "Sharp and professional, with numbered services and a details card.",
    defaults: { primary: "#3346d3", accent: "#12b5a5", font: "modern", hero: "split", offers: "menu", corners: "soft", sections: ["offerings", "about", "booking", "faqs", "hours", "assistant"] },
  },
  classic: {
    label: "Classic", kind: "other", note: "Simple and timeless, with a bold colour banner.",
    defaults: { primary: "#2f6b4f", accent: "#e0a33b", font: "classic", hero: "banner", offers: "cards", corners: "soft", sections: ["about", "offerings", "hours", "booking", "faqs", "assistant"] },
  },
};
export const DEFAULT_THEME = "market";

/** The template made for each kind of shop. */
export const TEMPLATE_FOR_KIND = Object.fromEntries(Object.entries(THEMES).map(([style, t]) => [t.kind, style]));

/** The choices an owner has for each part of a template. */
export const FONTS = {
  classic: "Classic serif",
  elegant: "Elegant display",
  modern: "Modern sans",
  friendly: "Friendly rounded",
  bold: "Bold and loud",
  mono: "Typewriter",
};
export const HERO_LAYOUTS = {
  left: "Text on the left",
  center: "Centred",
  split: "Text and a details card",
  banner: "Colour banner",
};
export const OFFER_LAYOUTS = {
  cards: "Cards",
  menu: "Menu list",
  table: "Price table",
  tiles: "Picture tiles",
};
export const CORNERS = { round: "Round", soft: "Soft", square: "Square" };
/** The sections of a shop's website, in the order an owner can rearrange. */
export const SECTIONS = {
  about: "About us",
  offerings: "What you offer",
  hours: "Hours and visit",
  booking: "Booking",
  faqs: "Questions",
  assistant: "Assistant",
};
/** Sections an owner can hide; the others carry the facts every visitor needs. */
export const HIDEABLE = ["about", "offerings", "faqs"];

/**
 * The template a business uses and every design choice, with the template's defaults
 * filled in for anything the owner left out.
 *
 * :param business: A business.json object (theme optional).
 * :return: {style, primary, accent, font, hero, offers, corners, sections, hide}
 */
export function designOf(business) {
  const theme = business?.theme ?? {};
  const style = Object.hasOwn(THEMES, theme.style ?? "") ? theme.style : TEMPLATE_FOR_KIND[business?.kind] ?? DEFAULT_THEME;
  const d = THEMES[style].defaults;
  const hex = (v, fallback) => (/^#[0-9a-f]{6}$/i.test(v ?? "") ? v.toLowerCase() : fallback);
  const pick = (v, options, fallback) => (Object.hasOwn(options, v ?? "") ? v : fallback);
  const order = Array.isArray(theme.sections) ? theme.sections.filter((s) => Object.hasOwn(SECTIONS, s)) : [];
  const sections = [...new Set([...order, ...d.sections])];
  const hide = Array.isArray(theme.hide) ? [...new Set(theme.hide.filter((s) => HIDEABLE.includes(s)))] : [];
  return {
    style,
    primary: hex(theme.primary, d.primary),
    accent: hex(theme.accent, d.accent),
    font: pick(theme.font, FONTS, d.font),
    hero: pick(theme.hero, HERO_LAYOUTS, d.hero),
    offers: pick(theme.offers, OFFER_LAYOUTS, d.offers),
    corners: pick(theme.corners, CORNERS, d.corners),
    sections,
    hide,
  };
}

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
export const DAY_NAMES = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
export const BOOKING_CHANNELS = ["email", "whatsapp", "phone"];

export const LIMITS = { offerings: 60, faqs: 10, tags: 6, closures: 30, bookingOptions: 8 };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TAG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Minutes since midnight for "HH:MM" ("24:00" is 1440).
 *
 * :param time: A time checked by TIME.
 * :return: The minutes.
 */
export function minutesOf(time) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Whether a YYYY-MM-DD string is a real calendar date.
 *
 * :param value: The string.
 * :return: True for a real date.
 */
export function isRealDate(value) {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Whether a value is a map position: {lat, lng} in degrees. */
export function isPosition(value) {
  const within = (n, max) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= max;
  return Boolean(value) && typeof value === "object" && within(value.lat, 90) && within(value.lng, 180);
}

/** A map of where a business is: its position when the owner set one, else its address. */
export function mapLink(business) {
  const at = business.location;
  return isPosition(at)
    ? `https://www.openstreetmap.org/?mlat=${at.lat}&mlon=${at.lng}#map=17/${at.lat}/${at.lng}`
    : `https://www.openstreetmap.org/search?query=${encodeURIComponent(business.address)}`;
}

function isZone(zone) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function isCurrency(code) {
  try {
    new Intl.NumberFormat("en", { style: "currency", currency: code });
    return /^[A-Z]{3}$/.test(code);
  } catch {
    return false;
  }
}

function text(errors, value, field, label, { min = 1, max = 200, required = true } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) errors.push({ field, message: `${label} is missing.` });
    return;
  }
  if (typeof value !== "string") {
    errors.push({ field, message: `${label} must be text.` });
  } else if (value.trim().length < min) {
    errors.push({ field, message: `${label} is too short.` });
  } else if (value.length > max) {
    errors.push({ field, message: `${label} must be at most ${max} characters.` });
  }
}

function checkHours(errors, hours) {
  if (!hours || typeof hours !== "object" || Array.isArray(hours)) {
    errors.push({ field: "hours", message: "Opening hours are missing." });
    return;
  }
  for (const key of Object.keys(hours)) {
    if (!DAYS.includes(key)) errors.push({ field: `hours.${key}`, message: `"${key}" is not a day. Use mon, tue, wed, thu, fri, sat or sun.` });
  }
  for (const day of DAYS) {
    const ranges = hours[day] ?? [];
    if (!Array.isArray(ranges)) {
      errors.push({ field: `hours.${day}`, message: `${DAY_NAMES[day]} must be a list of opening times.` });
      continue;
    }
    let lastClose = -1;
    ranges.forEach((range, i) => {
      const field = `hours.${day}[${i}]`;
      if (!Array.isArray(range) || range.length !== 2 || !range.every((t) => typeof t === "string" && TIME.test(t))) {
        errors.push({ field, message: `${DAY_NAMES[day]}: each opening time needs an opening and a closing time, like 09:00 and 17:30.` });
        return;
      }
      const open = minutesOf(range[0]);
      const close = minutesOf(range[1]);
      if (close <= open) {
        errors.push({ field, message: `${DAY_NAMES[day]}: closing time ${range[1]} must be after opening time ${range[0]}. For hours past midnight, end at 24:00 and start the next day at 00:00.` });
      } else if (open < lastClose) {
        errors.push({ field, message: `${DAY_NAMES[day]}: opening times overlap or are out of order.` });
      }
      lastClose = Math.max(lastClose, close);
    });
  }
}

function checkOffering(errors, item, i) {
  const field = `offerings[${i}]`;
  if (!item || typeof item !== "object") {
    errors.push({ field, message: `Item ${i + 1} is not filled in.` });
    return;
  }
  text(errors, item.name, `${field}.name`, `Item ${i + 1}'s name`, { max: 80 });
  text(errors, item.description, `${field}.description`, `Item ${i + 1}'s description`, { max: 300, required: false });
  if (item.price !== undefined && (typeof item.price !== "number" || !Number.isFinite(item.price) || item.price < 0)) {
    errors.push({ field: `${field}.price`, message: `Item ${i + 1}'s price must be a number of 0 or more.` });
  }
  if (item.priceFrom !== undefined && typeof item.priceFrom !== "boolean") {
    errors.push({ field: `${field}.priceFrom`, message: `Item ${i + 1}'s "from" price must be yes or no.` });
  }
  const tags = item.tags ?? [];
  if (!Array.isArray(tags) || tags.length > LIMITS.tags) {
    errors.push({ field: `${field}.tags`, message: `Item ${i + 1} can have at most ${LIMITS.tags} tags.` });
  } else {
    for (const tag of tags) {
      if (typeof tag !== "string" || !TAG.test(tag)) errors.push({ field: `${field}.tags`, message: `Item ${i + 1}: tag "${tag}" must be lower-case words joined by hyphens, like vegan or while-you-wait.` });
    }
  }
}

/**
 * Check a business.json object.
 *
 * :param data: The parsed business.json.
 * :return: {ok: true} or {ok: false, errors: [{field, message}]}, messages written for
 *   the owner.
 */
export function checkBusiness(data) {
  const errors = [];
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, errors: [{ field: "", message: "business.json must be an object." }] };
  }
  if (data.version !== 1) errors.push({ field: "version", message: "version must be 1." });
  if (typeof data.id !== "string" || !ID.test(data.id) || data.id.length > 40) {
    errors.push({ field: "id", message: "The web name must be lower-case letters, numbers and hyphens, like corner-cafe (at most 40)." });
  }
  text(errors, data.name, "name", "The shop's name", { min: 2, max: 80 });
  if (!Object.hasOwn(KINDS, data.kind)) errors.push({ field: "kind", message: `The kind of shop must be one of: ${Object.keys(KINDS).join(", ")}.` });
  text(errors, data.tagline, "tagline", "The one-line description", { max: 140, required: false });
  text(errors, data.about, "about", "About the shop", { max: 1200, required: false });
  text(errors, data.address, "address", "The address", { min: 3, max: 200 });
  text(errors, data.area, "area", "The area or neighbourhood", { min: 2, max: 60 });
  if (data.location !== undefined && !isPosition(data.location)) errors.push({ field: "location", message: "The map position needs a latitude from -90 to 90 and a longitude from -180 to 180, like 51.5072 and -0.1276. Leave both empty if you don't want to show one." });
  if (typeof data.timezone !== "string" || !isZone(data.timezone)) errors.push({ field: "timezone", message: "The time zone must be a place name such as Europe/London or Asia/Kolkata." });
  if (data.currency !== undefined && !isCurrency(data.currency)) errors.push({ field: "currency", message: "The currency must be a 3-letter code such as GBP, EUR or INR." });
  if (data.locale !== undefined && typeof data.locale !== "string") errors.push({ field: "locale", message: "The language must be a code such as en-GB." });

  if (data.theme !== undefined) {
    const theme = data.theme;
    if (!theme || typeof theme !== "object" || Array.isArray(theme)) errors.push({ field: "theme", message: "The theme must be an object." });
    else {
      if (theme.primary !== undefined && !/^#[0-9a-f]{6}$/i.test(theme.primary)) errors.push({ field: "theme.primary", message: "The colour must be a hex colour such as #2f6b4f." });
      if (theme.style !== undefined && !Object.hasOwn(THEMES, theme.style)) errors.push({ field: "theme.style", message: `The website design must be one of: ${Object.keys(THEMES).join(", ")}.` });
      if (theme.accent !== undefined && !/^#[0-9a-f]{6}$/i.test(theme.accent)) errors.push({ field: "theme.accent", message: "The second colour must be a hex colour such as #ffc857." });
      const choice = (key, options, what) => {
        if (theme[key] !== undefined && !Object.hasOwn(options, theme[key])) errors.push({ field: `theme.${key}`, message: `${what} must be one of: ${Object.keys(options).join(", ")}.` });
      };
      choice("font", FONTS, "The fonts");
      choice("hero", HERO_LAYOUTS, "The top of the page");
      choice("offers", OFFER_LAYOUTS, "The layout of what you offer");
      choice("corners", CORNERS, "The corners");
      const list = (key, allowed, what) => {
        const value = theme[key];
        if (value === undefined) return;
        if (!Array.isArray(value) || value.some((s) => !allowed.includes(s)) || new Set(value).size !== value.length) {
          errors.push({ field: `theme.${key}`, message: `${what} must be a list of different sections from: ${allowed.join(", ")}.` });
        }
      };
      list("sections", Object.keys(SECTIONS), "The order of sections");
      list("hide", HIDEABLE, "Hidden sections");
    }
  }

  checkHours(errors, data.hours);

  const closures = data.closures ?? [];
  if (!Array.isArray(closures) || closures.length > LIMITS.closures) {
    errors.push({ field: "closures", message: `Closures must be a list of at most ${LIMITS.closures}.` });
  } else {
    closures.forEach((c, i) => {
      const field = `closures[${i}]`;
      if (!c || !isRealDate(c.from)) {
        errors.push({ field: `${field}.from`, message: `Closure ${i + 1} needs a first day, as YYYY-MM-DD.` });
        return;
      }
      if (c.to !== undefined && (!isRealDate(c.to) || c.to < c.from)) errors.push({ field: `${field}.to`, message: `Closure ${i + 1}'s last day must be a date on or after its first day.` });
      text(errors, c.note, `${field}.note`, `Closure ${i + 1}'s note`, { max: 80, required: false });
    });
  }

  const offerings = data.offerings ?? [];
  if (!Array.isArray(offerings) || offerings.length > LIMITS.offerings) {
    errors.push({ field: "offerings", message: `"What we offer" can have at most ${LIMITS.offerings} items.` });
  } else {
    offerings.forEach((item, i) => checkOffering(errors, item, i));
    if (offerings.some((o) => o?.price !== undefined) && data.currency === undefined) {
      errors.push({ field: "currency", message: "Add a currency, such as GBP, because some items have prices." });
    }
  }

  const faqs = data.faqs ?? [];
  if (!Array.isArray(faqs) || faqs.length > LIMITS.faqs) {
    errors.push({ field: "faqs", message: `"Questions people ask" can have at most ${LIMITS.faqs} questions.` });
  } else {
    faqs.forEach((f, i) => {
      text(errors, f?.q, `faqs[${i}].q`, `Question ${i + 1}`, { min: 3, max: 160 });
      text(errors, f?.a, `faqs[${i}].a`, `The answer to question ${i + 1}`, { max: 600 });
    });
  }

  const contact = data.contact ?? {};
  if (contact.email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) errors.push({ field: "contact.email", message: "The email address does not look right." });
  for (const key of ["phone", "whatsapp"]) {
    if (contact[key] !== undefined && !/^\+?[\d\s()-]{6,20}$/.test(contact[key])) errors.push({ field: `contact.${key}`, message: `The ${key === "phone" ? "phone" : "WhatsApp"} number may use only digits, spaces, brackets, hyphens and a leading +.` });
  }
  if (contact.whatsapp !== undefined && !String(contact.whatsapp).trim().startsWith("+")) {
    errors.push({ field: "contact.whatsapp", message: "Start the WhatsApp number with + and the country code, like +44." });
  }
  if (!contact.email && !contact.phone && !contact.whatsapp) errors.push({ field: "contact", message: "Add at least one way to reach the shop: email, phone or WhatsApp." });

  const booking = data.booking;
  if (booking !== undefined && (!booking || typeof booking !== "object" || Array.isArray(booking))) {
    errors.push({ field: "booking", message: "Fill in how bookings work, or leave booking out." });
  } else if (booking !== undefined) {
    if (!BOOKING_CHANNELS.includes(booking.via)) {
      errors.push({ field: "booking.via", message: "Bookings must come by email, whatsapp or phone." });
    } else if (!contact[booking.via]) {
      errors.push({ field: "booking.via", message: `Bookings come by ${booking.via}, so add the shop's ${booking.via === "whatsapp" ? "WhatsApp number" : booking.via}.` });
    }
    const options = booking.options ?? [];
    if (!Array.isArray(options) || options.length > LIMITS.bookingOptions || !options.every((o) => typeof o === "string" && o.trim() && o.length <= 60)) {
      errors.push({ field: "booking.options", message: `What people can book must be a list of at most ${LIMITS.bookingOptions} short names, like "Table" or "Key cutting".` });
    }
    if (booking.maxPeople !== undefined && !(Number.isInteger(booking.maxPeople) && booking.maxPeople >= 1 && booking.maxPeople <= 50)) {
      errors.push({ field: "booking.maxPeople", message: "The largest booking must be a whole number from 1 to 50." });
    }
    text(errors, booking.note, "booking.note", "The booking note", { max: 200, required: false });
  }

  return errors.length ? { ok: false, errors } : { ok: true };
}

/**
 * Format a price in the shop's currency.
 *
 * :param business: A checked business.
 * :param item: An offering.
 * :return: Text such as "£3.20" or "from £12.00", or "" when the item has no price.
 */
export function priceText(business, item) {
  if (item.price === undefined) return "";
  const money = new Intl.NumberFormat(business.locale || "en-GB", { style: "currency", currency: business.currency }).format(item.price);
  return item.priceFrom ? `from ${money}` : money;
}

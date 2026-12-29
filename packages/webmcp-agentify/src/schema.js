// Converts a WebMCP tool's JSON Schema into the bounded subset the open agentic web
// runtime accepts for site actions (runtime/actions.js, checkSchema):
//   type, properties, required, additionalProperties (false only), items, enum,
//   minimum, maximum, minLength, maxLength, minItems, maxItems, format (date|email),
//   title, description, default, x-*. Every schema needs a type. Depth up to 8.
//
// WebMCP pages use full JSON Schema, so this keeps what the runtime can check, rewrites
// what has an exact equivalent (const, oneOf of consts, nullable types), and reports
// everything it changes or drops. A dropped validation keyword is not lost on the page:
// the tool's own execute still sees the arguments and can refuse them.

const KEEP = new Set(["type", "properties", "required", "additionalProperties", "items", "enum", "minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems", "format", "title", "description", "default"]);
const TYPES = new Set(["object", "array", "string", "integer", "number", "boolean"]);
const FORMATS = new Set(["date", "email"]);
const MAX_DEPTH = 8;

/**
 * Convert one tool's input schema.
 *
 * :param schema: The WebMCP inputSchema, or null/undefined for a tool with no input.
 * :return: {schema, notes, errors}. notes say what changed; errors mean the tool cannot
 *   be offered (the schema has no safe equivalent).
 */
export function toActionSchema(schema) {
  const notes = [];
  const errors = [];
  if (schema === null || schema === undefined) {
    return { schema: { type: "object", properties: {}, additionalProperties: false }, notes: ["no inputSchema: the tool takes no arguments"], errors };
  }
  const out = convert(schema, "input", 0, notes, errors);
  if (out && out.type !== "object") errors.push("input: a tool's input must be an object schema");
  return { schema: out, notes, errors };
}

function convert(schema, path, depth, notes, errors) {
  if (depth > MAX_DEPTH) {
    errors.push(`${path}: nested deeper than ${MAX_DEPTH} levels`);
    return null;
  }
  if (schema === true || schema === undefined) {
    errors.push(`${path}: accepts any value; give it a type`);
    return null;
  }
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    errors.push(`${path}: not a schema object`);
    return null;
  }
  const s = { ...schema };

  // const -> one-value enum.
  if (Object.hasOwn(s, "const")) {
    s.enum = [s.const];
    delete s.const;
    notes.push(`${path}: const became a one-value enum`);
  }
  // oneOf/anyOf of consts (Chrome's documented way to label choices) -> enum + labels.
  for (const key of ["oneOf", "anyOf"]) {
    if (!Array.isArray(s[key])) continue;
    const consts = s[key].every((o) => o && typeof o === "object" && Object.hasOwn(o, "const"));
    if (consts) {
      const values = s[key].map((o) => o.const);
      if (!s.enum) s.enum = values;
      const labels = s[key].map((o) => (typeof o.title === "string" ? o.title : String(o.const)));
      if (labels.some((label, i) => label !== String(values[i]))) s["x-ui"] = { ...(s["x-ui"] || {}), enumLabels: labels };
      if (!s.type) s.type = typeof values[0] === "number" ? (values.every(Number.isInteger) ? "integer" : "number") : typeof values[0];
      notes.push(`${path}: ${key} of constants became an enum`);
    } else {
      errors.push(`${path}: ${key} with mixed schemas has no equivalent`);
    }
    delete s[key];
  }
  // ["string", "null"] -> "string". The runtime never sends null for a missing value.
  if (Array.isArray(s.type)) {
    const real = s.type.filter((t) => t !== "null");
    if (real.length === 1) {
      notes.push(`${path}: type ${JSON.stringify(s.type)} became "${real[0]}" (leave it out instead of null)`);
      s.type = real[0];
    } else {
      errors.push(`${path}: a value of several types has no equivalent`);
      return null;
    }
  }
  // Infer a missing type where the schema leaves no doubt.
  if (!s.type) {
    if (s.properties) s.type = "object";
    else if (s.items) s.type = "array";
    else if (Array.isArray(s.enum) && s.enum.length && s.enum.every((v) => typeof v === "string")) s.type = "string";
    if (s.type) notes.push(`${path}: type "${s.type}" inferred`);
  }
  if (!TYPES.has(s.type)) {
    errors.push(`${path}: unsupported or missing type ${JSON.stringify(s.type)}`);
    return null;
  }
  // exclusiveMinimum/Maximum (numeric form) -> inclusive bound on integers.
  for (const [ex, inc, inclusive] of [["exclusiveMinimum", "minimum", (n) => Math.floor(n) + 1], ["exclusiveMaximum", "maximum", (n) => Math.ceil(n) - 1]]) {
    if (typeof s[ex] === "number") {
      if (s.type === "integer" && s[inc] === undefined) {
        s[inc] = inclusive(s[ex]);
        notes.push(`${path}: ${ex} became ${inc} ${s[inc]}`);
      } else {
        notes.push(`${path}: ${ex} dropped (the tool must check it)`);
      }
      delete s[ex];
    }
  }
  if (s.format !== undefined && !FORMATS.has(s.format)) {
    const hint = `Format: ${s.format}.`;
    s.description = s.description ? `${s.description} ${hint}` : hint;
    notes.push(`${path}: format "${s.format}" moved into the description (the tool must check it)`);
    delete s.format;
  }

  const out = {};
  for (const [key, value] of Object.entries(s)) {
    if (KEEP.has(key) || key.startsWith("x-")) out[key] = value;
    else if (key !== "$schema" && key !== "$id" && key !== "examples") notes.push(`${path}: "${key}" dropped (the tool must check it)`);
  }
  if (out.enum !== undefined && (!Array.isArray(out.enum) || !out.enum.length)) {
    errors.push(`${path}: empty enum`);
    return null;
  }

  if (out.type === "object") {
    const props = out.properties && typeof out.properties === "object" ? out.properties : {};
    if (!out.properties) notes.push(`${path}: object with no properties takes no fields`);
    out.properties = {};
    for (const [key, child] of Object.entries(props)) {
      const converted = convert(child, `${path}.${key}`, depth + 1, notes, errors);
      if (converted) out.properties[key] = converted;
    }
    if (out.additionalProperties !== undefined && out.additionalProperties !== false) {
      notes.push(`${path}: additionalProperties closed (the runtime rejects unknown fields)`);
    }
    out.additionalProperties = false;
    if (Array.isArray(out.required)) {
      const kept = out.required.filter((k) => Object.hasOwn(out.properties, k));
      if (kept.length !== out.required.length) notes.push(`${path}: required names without a property dropped`);
      out.required = kept;
      if (!kept.length) delete out.required;
    } else if (out.required !== undefined) {
      delete out.required;
    }
  }
  if (out.type === "array") {
    if (!out.items) {
      errors.push(`${path}: array needs an items schema`);
      return null;
    }
    const items = convert(out.items, `${path}[]`, depth + 1, notes, errors);
    if (!items) return null;
    out.items = items;
  } else {
    delete out.items;
  }
  for (const key of ["minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems"]) {
    if (out[key] !== undefined && !Number.isFinite(out[key])) {
      notes.push(`${path}: invalid ${key} dropped`);
      delete out[key];
    }
  }
  return out;
}

// Tests for the Wrenford Public Library site: programme dates, bookings, the bridge and
// the published network. Run after `npm run build`.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork, validateNetwork } from "../runtime/kernel.js";
import { upcoming } from "../js/library-data.js";
import { ClinicBookings } from "../js/bookings.js";
import { registerActions as registerBridge } from "../bridge/bridge-actions.js";

const BASE = "http://localhost:8181";
const read = async (file) => JSON.parse(await readFile(new URL(`../${file}`, import.meta.url), "utf8"));

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
}

test("programme: clinic sessions fall on Thursdays from today, filtered by topic", () => {
  const sessions = upcoming({ topic: "housing", weeks: 3, today: "2026-12-08" });
  const clinics = sessions.filter((s) => s.event === "legal-clinic");
  assert.deepEqual(clinics.map((s) => s.date), ["2026-12-10", "2026-12-17", "2026-12-24"]);
  assert.ok(sessions.every((s) => ["legal-clinic", "renters-rights-talk"].includes(s.event)));
  assert.ok(upcoming({ weeks: 1, today: "2026-12-08" }).some((s) => s.event === "story-time"));
});

test("bookings: refuses drop-in events, bad names, duplicates and full sessions", () => {
  const bookings = new ClinicBookings(new MemoryStorage());
  const session = upcoming({ topic: "housing", weeks: 2 }).find((s) => s.bookable).session;
  const dropIn = upcoming({ weeks: 2 }).find((s) => !s.bookable).session;
  assert.equal(bookings.check({ session: dropIn, name: "Ana" }).field, "session");
  assert.equal(bookings.check({ session: "legal-clinic@1999-01-01", name: "Ana" }).field, "session");
  assert.equal(bookings.check({ session, name: " " }).field, "name");
  const receipt = bookings.book({ session, name: "Ana Silva" });
  assert.match(receipt.reference, /^LIB-/);
  assert.equal(bookings.book({ session, name: "ana silva" }).field, "name");
  for (let i = 0; i < 5; i++) assert.equal(bookings.book({ session, name: `Guest ${i}` }).ok, true);
  assert.match(bookings.check({ session, name: "One More" }).reason, /full/);
});

test("bridge: shares only the two public reads, with every site", async () => {
  const registry = new ActionRegistry();
  await registerBridge({ register: (d) => registry.register({ base: BASE, network: "wrenford_library" }, d) });
  const entries = [...registry.entries.values()];
  assert.deepEqual(entries.map((e) => e.name).sort(), ["find_events", "get_library_info"]);
  assert.ok(entries.every((e) => e.effect === "read" && e.availability === "bridge" && e.callerOrigins[0] === "*"));
  const info = await entries.find((e) => e.name === "get_library_info").execute({}, {});
  assert.ok(info.hours.length === 7 && info.partner_sites);
});

test("published network: valid, the guide is the allowed partner", async () => {
  const manifest = await read("agent-manifest.json");
  const config = await read("wrenford_library.network.json");
  const { errors, externals } = validateNetwork(new AgentNetwork(config, "wrenford_library"));
  assert.deepEqual(errors, []);
  assert.equal(externals.length, 1);
  assert.ok(manifest.allowed_peers.includes(new URL(externals[0]).origin));
  assert.deepEqual([...manifest.actions.agentTools].sort(), ["book_clinic_place", "find_events", "get_library_info", "show_events"]);
});

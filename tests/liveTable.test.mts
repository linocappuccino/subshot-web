// 2026-12-01, Lino («Ja, mit Jetzt-Linie»): the shot-list table's live marker. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { liveTableState } from "../lib/liveTable.ts";

const at = (hhmm: string) => new Date(`2026-12-01T${hhmm}:00+01:00`).toISOString();
const scenes = [
  { id: "a", scheduled_at: at("09:00"), duration_minutes: 30, completed: true },
  { id: "b", scheduled_at: at("09:30"), duration_minutes: 30 },
  { id: "c", scheduled_at: at("10:15"), duration_minutes: 20 },
  { id: "x", scheduled_at: "2026-12-02T08:00:00+01:00", duration_minutes: 30 },
];
const now = (hhmm: string) => new Date(`2026-12-01T${hhmm}:00+01:00`).getTime();

test("the planned scene is running", () => {
  assert.deepEqual(liveTableState(scenes, now("09:40")), { activeId: "b", leftMin: 20, lineBeforeId: null, nextInMin: 0 });
});
test("a ticked-off scene never runs; between scenes the line sits above the next one", () => {
  assert.equal(liveTableState(scenes, now("09:10")).activeId, null);
  assert.deepEqual(liveTableState(scenes, now("10:05")), { activeId: null, leftMin: 0, lineBeforeId: "c", nextInMin: 10 });
});
test("nothing on other days / after the last scene", () => {
  assert.deepEqual(liveTableState(scenes, now("12:00")), { activeId: null, leftMin: 0, lineBeforeId: null, nextInMin: 0 });
  assert.deepEqual(liveTableState(scenes.slice(3), now("09:40")), { activeId: null, leftMin: 0, lineBeforeId: null, nextInMin: 0 });
});

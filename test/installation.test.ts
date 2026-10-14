// This installation's id (src/main/api/deviceService.ts): a random UUID made once in userData,
// the same on every later ask and across restarts, made again only where its file is damaged.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { DeviceService } from "../src/main/api/deviceService";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let dirs: string[] = [];
const userData = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-installation-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

test("the installation id is made once, a random UUID, and the same from then on", () => {
  const dir = userData();
  const device = new DeviceService(dir);
  const id = device.installationId();
  assert.match(id, UUID_V4);
  assert.equal(device.installationId(), id);
  // As the app finds it after a restart, and as a spool runner sharing userData does.
  assert.equal(new DeviceService(dir).installationId(), id);
  const saved = JSON.parse(readFileSync(path.join(dir, "installation.json"), "utf8")) as { id: string; createdAt: string };
  assert.equal(saved.id, id);
  assert.ok(!Number.isNaN(Date.parse(saved.createdAt)));
  if (process.platform !== "win32") assert.equal(statSync(path.join(dir, "installation.json")).mode & 0o777, 0o600);
});

test("each installation has its own id", () => {
  assert.notEqual(new DeviceService(userData()).installationId(), new DeviceService(userData()).installationId());
});

test("an id that can't be read is made again", () => {
  for (const damaged of ["{", JSON.stringify({ id: "not-a-uuid" }), JSON.stringify({ id: 42 }), ""]) {
    const dir = userData();
    writeFileSync(path.join(dir, "installation.json"), damaged);
    const id = new DeviceService(dir).installationId();
    assert.match(id, UUID_V4);
    assert.equal(new DeviceService(dir).installationId(), id);
  }
});

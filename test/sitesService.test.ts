// A customer build's sites (src/main/api/sitesService.ts): the backend's signed catalog, checked
// against the build's public key before a line of it runs, kept encrypted for a day of offline use
// by the server's clock, and gone once the backend refuses the account.
import assert from "node:assert/strict";
import { generateKeyPairSync, type KeyObject, sign } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { ApiClient } from "../src/main/api/apiClient";
import type { BackendConfig } from "../src/main/api/config";
import { type SitesState, SitesService, UNAVAILABLE } from "../src/main/api/sitesService";
import { CATALOG_FORMAT, CATALOG_VERSION, catalogManifest, catalogVersion, checkScript, parseManifest, registryOf, verifiedManifest } from "../src/main/catalog";

const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const PUBLIC_KEY = keys.publicKey.export({ format: "der", type: "spki" }).toString("base64");
const other = generateKeyPairSync("ec", { namedCurve: "prime256v1" });

const signed = (text: string, key: KeyObject = keys.privateKey) => sign("sha256", Buffer.from(text), { key, dsaEncoding: "der" }).toString("base64");

/** A catalog script as scripts/catalog.mjs bundles one: a CommonJS registry, here of `ids`. */
const script = (ids: string[]) =>
  Buffer.from(`module.exports = { siteFiles: ${JSON.stringify(ids)}.map((id) => [id + ".ts", { id, name: id, startUrl: "https://" + id + ".example.com/", allowedDomains: [id + ".example.com"] }]), siteFamilies: {} };`);

/** A published catalog of `ids`, built at `builtAt`: its manifest, signature and script. */
function catalog(ids: string[], builtAt = "2026-10-14T11:00:00Z", options: { environment?: string; key?: KeyObject; format?: number } = {}) {
  const code = script(ids);
  let manifest = catalogManifest(code, { builtAt: new Date(builtAt), environment: options.environment ?? "dev", sites: ids.length });
  if (options.format !== undefined) manifest = manifest.replace(`"format":${CATALOG_FORMAT}`, `"format":${options.format}`);
  return { code, manifest, version: parseManifest(manifest).version, signature: signed(manifest, options.key) };
}

/** The backend as GET /sites answers, and the catalog's download links, on `fetch`. */
function fakeBackend() {
  const requests: Array<{ url: string; ifNoneMatch: string | null }> = [];
  const state = {
    published: catalog(["alpha-signup", "beta-signup"]),
    /** What GET /sites answers instead of the catalog: a refusal's status and code, or "offline". */
    refuse: null as null | "offline" | { status: number; error: string },
    downloads: 0,
    /** The download's bytes in place of the published script's. */
    tamper: null as Buffer | null,
    clock: Date.parse("2026-10-14T12:00:00Z"),
  };
  const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    requests.push({ url, ifNoneMatch: headers.get("if-none-match") });
    if (url.startsWith("https://catalog.example.com/")) {
      state.downloads++;
      return new Response(new Uint8Array(state.tamper ?? state.published.code), { status: 200 });
    }
    if (state.refuse === "offline") throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
    if (state.refuse) return new Response(JSON.stringify({ error: state.refuse.error }), { status: state.refuse.status });
    const access = { authorizedAt: iso(state.clock), offlineUntil: iso(state.clock + 24 * 3_600_000) };
    const etag = `"${state.published.version}"`;
    const accessHeaders = { etag, "x-authorized-at": access.authorizedAt, "x-offline-until": access.offlineUntil };
    if (headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: accessHeaders });
    const { version, manifest, signature, code } = state.published;
    const m = parseManifest(manifest);
    const body = { catalog: { version, format: m.format, builtAt: m.builtAt, sha256: m.sha256, size: code.length, manifest, signature, url: `https://catalog.example.com/catalog/${version}/sites.js?X-Amz-Signature=x`, expiresAt: iso(state.clock + 300_000) }, access };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...accessHeaders } });
  }) as typeof globalThis.fetch;
  return { fetch, requests, state };
}

const config = (change: Partial<Extract<BackendConfig, { state: "configured" }>> = {}): BackendConfig => ({
  state: "configured",
  environment: "dev",
  apiUrl: "https://api.example.com",
  region: "us-east-1",
  userPoolId: "us-east-1_Example1",
  userPoolClientId: "abcdefghijklmnopqrstuvwxyz",
  catalogPublicKey: PUBLIC_KEY,
  ...change,
});

/** Stands in for the OS key: what it encrypts can't be read as it was. */
const vault = { encrypt: (text: string) => Buffer.from(`sealed:${Buffer.from(text).toString("base64")}`), decrypt: (data: Buffer) => Buffer.from(data.toString().replace(/^sealed:/, ""), "base64").toString() };

/** A SitesService on `backend`, its copy in `dir`, `user` signed in, its clocks the test's. */
function service(backend: ReturnType<typeof fakeBackend>, dir: string, options: { user?: () => string | null; config?: BackendConfig; wall?: () => number; mono?: () => number } = {}) {
  const loaded: string[] = [];
  const api = new ApiClient({ baseUrl: "https://api.example.com", token: async () => "token", fetch: backend.fetch, retries: 0 });
  const sites = new SitesService({
    api,
    config: options.config ?? config(),
    dir,
    vault,
    account: options.user ?? (() => "user-123"),
    load: (code) => (loaded.push(code), registryOf(code, "The site catalog")),
    fetch: backend.fetch,
    now: options.wall ?? (() => backend.state.clock),
    monotonic: options.mono ?? (() => 0),
  });
  after(() => sites.stop());
  return { sites, loaded };
}

const folder = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-catalog-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "catalog");
};
const ids = (sites: SitesService) => sites.current().registry?.siteFiles.map(([, adapter]) => adapter.id) ?? null;
const reason = (state: SitesState) => (state.state === "unavailable" ? state.reason : state.state);

test("a catalog's manifest names its build time and content, and is checked against the key that signed it", () => {
  const { code, manifest, signature } = catalog(["alpha-signup"]);
  const m = verifiedManifest(manifest, signature, PUBLIC_KEY, "dev");
  assert.match(m.version, CATALOG_VERSION);
  assert.equal(m.version, catalogVersion(new Date("2026-10-14T11:00:00Z"), m.sha256));
  assert.equal(m.version.slice(0, 16), "20261014T110000Z");
  assert.deepEqual([m.format, m.environment, m.size, m.sites], [CATALOG_FORMAT, "dev", code.length, 1]);
  checkScript(m, code);
  // Another key's signature, a changed manifest, a signature of something else: refused.
  assert.throws(() => verifiedManifest(manifest, signed(manifest, other.privateKey), PUBLIC_KEY, "dev"), /signature doesn't verify/);
  assert.throws(() => verifiedManifest(manifest.replace('"sites":1', '"sites":2'), signature, PUBLIC_KEY, "dev"), /signature doesn't verify/);
  assert.throws(() => verifiedManifest(manifest, "not base64 at all", PUBLIC_KEY, "dev"), /signature doesn't verify/);
  assert.throws(() => verifiedManifest(manifest, signature, "", "dev"), /signature doesn't verify/);
  // Signed, but another environment's, or a format this app doesn't run.
  const staging = catalog(["alpha-signup"], undefined, { environment: "staging" });
  assert.throws(() => verifiedManifest(staging.manifest, staging.signature, PUBLIC_KEY, "dev"), /staging's, not dev's/);
  const future = catalog(["alpha-signup"], undefined, { format: CATALOG_FORMAT + 1 });
  assert.throws(() => verifiedManifest(future.manifest, future.signature, PUBLIC_KEY, "dev"), /update the app/);
  // A script that isn't the one signed.
  assert.throws(() => checkScript(m, Buffer.concat([code, Buffer.from(" ")])), /bytes, not the/);
  assert.throws(() => checkScript(m, Buffer.from(code.toString().replace("alpha", "gamma"))), /isn't the one its manifest signs/);
});

test("signed in and allowed, the app takes the catalog: checked, run, and kept encrypted", async () => {
  const backend = fakeBackend();
  const dir = folder();
  const { sites, loaded } = service(backend, dir);
  const changes: SitesState[] = [];
  sites.onChange((state) => changes.push(state));
  const state = await sites.start();
  assert.equal(state.state, "ready");
  assert.deepEqual(ids(sites), ["alpha-signup", "beta-signup"]);
  assert.deepEqual(loaded, [backend.state.published.code.toString()]);
  assert.equal(state.state === "ready" && state.usableUntil, "2026-10-15T12:00:00.000Z");
  // Loading from the start, and told once the catalog is ready.
  assert.deepEqual(changes.map((c) => c.state), ["ready"]);
  // The first ask has no copy to compare; the copy kept is the OS key's, never the script as it is.
  assert.equal(backend.requests[0]?.ifNoneMatch, null);
  for (const file of ["catalog.bin", "access.bin"]) {
    const kept = readFileSync(path.join(dir, file), "utf8");
    assert.ok(kept.startsWith("sealed:"), file);
    assert.ok(!kept.includes("alpha-signup"), file);
  }
});

test("an unchanged catalog isn't downloaded again: the backend answers 304 and renews the day", async () => {
  const backend = fakeBackend();
  const { sites, loaded } = service(backend, folder());
  await sites.start();
  backend.state.clock += 3 * 3_600_000;
  const state = await sites.refresh();
  assert.equal(backend.requests.at(-1)?.ifNoneMatch, `"${backend.state.published.version}"`);
  assert.equal(backend.state.downloads, 1);
  assert.equal(loaded.length, 1);
  assert.equal(state.state === "ready" && state.usableUntil, "2026-10-15T15:00:00.000Z");
});

test("a new catalog replaces the one before; an older one, a tampered one, or one of another key never does", async () => {
  const backend = fakeBackend();
  const { sites } = service(backend, folder());
  await sites.start();
  backend.state.published = catalog(["alpha-signup", "beta-signup", "gamma-signup"], "2026-10-14T12:30:00Z");
  await sites.refresh();
  assert.deepEqual(ids(sites), ["alpha-signup", "beta-signup", "gamma-signup"]);

  const kept = ["alpha-signup", "beta-signup", "gamma-signup"];
  for (const [what, published, tamper] of [
    ["older", catalog(["alpha-signup"], "2026-10-14T09:00:00Z"), null],
    ["of another key", catalog(["evil-signup"], "2026-10-14T13:00:00Z", { key: other.privateKey }), null],
    ["with a changed script", catalog(["delta-signup"], "2026-10-14T13:00:00Z"), script(["evil-signup"])],
    ["of another environment", catalog(["delta-signup"], "2026-10-14T13:00:00Z", { environment: "prod" }), null],
  ] as const) {
    backend.state.published = published;
    backend.state.tamper = tamper;
    const state = await sites.refresh();
    assert.equal(state.state, "ready", what);
    assert.deepEqual(ids(sites), kept, what);
  }
});

test("with no copy yet, a catalog that doesn't check out leaves no sites, and its code never runs", async () => {
  const backend = fakeBackend();
  backend.state.published = catalog(["evil-signup"], undefined, { key: other.privateKey });
  const { sites, loaded } = service(backend, folder());
  const state = await sites.start();
  assert.equal(reason(state), "invalid");
  assert.equal(state.state === "unavailable" && state.message, UNAVAILABLE.invalid);
  assert.equal(sites.current().registry, null);
  assert.deepEqual(loaded, []);
  assert.equal(backend.state.downloads, 0, "a manifest that doesn't verify isn't even downloaded");
  backend.state.published = catalog(["delta-signup"]);
  backend.state.tamper = script(["evil-signup"]);
  assert.equal(reason(await sites.refresh()), "invalid");
  assert.deepEqual(loaded, []);
  backend.state.published = catalog(["delta-signup"], undefined, { format: CATALOG_FORMAT + 1 });
  backend.state.tamper = null;
  assert.equal(reason(await sites.refresh()), "outdated");
});

test("the backend refusing the account ends the sites at once, offline or not, until it lets the account have them again", async () => {
  const backend = fakeBackend();
  const dir = folder();
  const { sites } = service(backend, dir);
  await sites.start();
  for (const [status, error, why] of [
    [403, "account_disabled", "disabled"],
    [403, "account_expired", "expired"],
    [403, "terms_required", "terms"],
    [403, "device_pending", "device-code"],
    [403, "device_unregistered", "device"],
    [403, "device_removed", "device"],
    // Another computer has the account's session (the request was made again once it was asked for).
    [403, "session_required", "session"],
    [409, "session_taken_over", "session"],
    [401, "access_token_required", "signed-out"],
  ] as const) {
    backend.state.refuse = { status, error };
    const state = await sites.refresh();
    assert.equal(reason(state), why, error);
    assert.equal(sites.current().registry, null, error);
    // Gone from the disk too: a restart offline doesn't bring it back.
    assert.equal(existsSync(path.join(dir, "access.bin")), false, error);
    backend.state.refuse = "offline";
    const restarted = service(backend, dir).sites;
    assert.equal(reason(await restarted.start()), "offline", error);
    assert.equal(restarted.current().registry, null, error);
    backend.state.refuse = null;
    assert.equal((await sites.refresh()).state, "ready", error);
  }
  // The copy itself was kept: let again, it isn't downloaded again.
  assert.equal(backend.state.downloads, 1);
});

test("offline, the copy kept is used for a day from the backend's last answer, on a clock that may not go back", async () => {
  const backend = fakeBackend();
  const dir = folder();
  await service(backend, dir).sites.start();
  backend.state.refuse = "offline";
  const answeredAt = backend.state.clock;

  // A restart offline 23 hours later: the copy, checked again, runs.
  backend.state.clock = answeredAt + 23 * 3_600_000;
  const { sites, loaded } = service(backend, dir);
  const state = await sites.start();
  assert.equal(state.state, "ready");
  assert.equal(state.state === "ready" && state.offline, true);
  assert.deepEqual(ids(sites), ["alpha-signup", "beta-signup"]);
  assert.equal(loaded.length, 1);

  // Past the day: none, saying why.
  backend.state.clock = answeredAt + 24 * 3_600_000 + 1;
  const late = service(backend, dir).sites;
  assert.equal(reason(await late.start()), "offline");
  assert.equal(late.current().registry, null);

  // The clock set back, to before the app last saw it: not trusted at all.
  backend.state.clock = answeredAt - 3_600_000;
  assert.equal(reason(await service(backend, dir).sites.start()), "offline");
});

test("the clock set back while the app runs doesn't stretch the day: the app's own clock goes on", async () => {
  const backend = fakeBackend();
  const dir = folder();
  let wall = backend.state.clock;
  let mono = 0;
  const { sites } = service(backend, dir, { wall: () => wall, mono: () => mono });
  await sites.start();
  backend.state.refuse = "offline";
  // 25 hours pass, and the computer's clock is set back 2 days.
  mono += 25 * 3_600_000;
  wall -= 48 * 3_600_000;
  assert.equal(reason(await sites.refresh()), "offline");
  assert.equal(sites.current().registry, null);
});

test("signed out, or another account signed in, the copy isn't used", async () => {
  const backend = fakeBackend();
  const dir = folder();
  let user: string | null = "user-123";
  const { sites } = service(backend, dir, { user: () => user });
  await sites.start();
  sites.signedOut();
  assert.equal(reason(sites.current().state), "signed-out");
  assert.equal(sites.current().registry, null);
  user = null;
  assert.equal(reason(await sites.refresh()), "signed-out");
  assert.equal(backend.requests.filter((r) => r.url.startsWith("https://api.example.com/")).length, 1, "nothing asked while no one is signed in");
  // Another account, offline: the first's day isn't its own.
  await service(backend, dir).sites.start();
  backend.state.refuse = "offline";
  assert.equal(reason(await service(backend, dir, { user: () => "user-456" }).sites.start()), "offline");
});

test("a build with no backend or no catalog key asks nothing, and says so", async () => {
  const backend = fakeBackend();
  for (const built of [config({ catalogPublicKey: undefined as unknown as string }), { state: "unconfigured", environment: "dev", reason: "none" } as BackendConfig]) {
    const { sites } = service(backend, folder(), { config: built });
    const state = await sites.start();
    assert.equal(reason(state), "unconfigured");
    assert.equal(state.state === "unavailable" && state.message, UNAVAILABLE.unconfigured);
  }
  assert.equal(backend.requests.length, 0);
});

test("a copy changed on the disk is checked again as the app starts, and dropped", async () => {
  const backend = fakeBackend();
  const dir = folder();
  await service(backend, dir).sites.start();
  const file = path.join(dir, "catalog.bin");
  const kept = JSON.parse(vault.decrypt(readFileSync(file)));
  const { writeFileSync } = await import("node:fs");
  writeFileSync(file, vault.encrypt(JSON.stringify({ ...kept, code: kept.code.replace("alpha", "evil1") })));
  backend.state.refuse = "offline";
  const { sites, loaded } = service(backend, dir);
  assert.equal(reason(await sites.start()), "offline");
  assert.deepEqual(loaded, []);
  assert.equal(existsSync(file), false);
});

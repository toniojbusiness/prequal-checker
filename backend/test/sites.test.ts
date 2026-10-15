import assert from "node:assert/strict";
import { test } from "node:test";
import { matches, sitesHandler } from "../src/handlers/sites.ts";
import { CURRENT_KEY, publishedCatalog, scriptKey, type Store, storeCatalogs } from "../src/lib/catalog.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const DEVICE_KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const claims = { sub: "user-123", token_use: "access", username: "user-123", device_key: DEVICE_KEY };
/** GET /sites from the account's device, with `headers`. */
const fromDevice = (headers: Record<string, string> = {}) => signedIn("GET /sites", claims, { headers: { "x-installation-id": INSTALLATION, ...headers } });
const NOW = () => new Date("2026-10-14T12:00:00.400Z");
const VERSION = "20261014T110000Z-3fa9c2b41d07";
const MANIFEST = JSON.stringify({ format: 1, version: VERSION, environment: "dev", builtAt: "2026-10-14T11:00:00Z", sha256: `3fa9c2b41d07${"0".repeat(52)}`, size: 812345, sites: 952 });
const SIGNED = JSON.stringify({ manifest: MANIFEST, signature: "MEUCIQDr0dwL4bS3+Q==" });

/** The catalog's bucket in memory: its objects, and the links it signs. */
function memoryStore(objects: Record<string, string> = { [CURRENT_KEY]: SIGNED }) {
  const reads: string[] = [];
  const store: Store = {
    async read(key) {
      reads.push(key);
      return objects[key] ?? null;
    },
    presign: async (key, seconds) => `https://catalog.s3.amazonaws.com/${key}?X-Amz-Expires=${seconds}&X-Amz-Signature=abc`,
  };
  return { store, objects, reads };
}

/** An account that may use the app: the current terms accepted, a trial running, and the asking computer one of its active devices, holding the account's session. */
async function allowedAccount() {
  const memory = memoryAccounts();
  await memory.accounts.acceptTerms("user-123", { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  memory.put("USER#user-123", "TRIAL", { plan: "pro", startedAt: "2026-10-14T00:00:00Z", endsAt: "2026-10-15T00:00:00Z" });
  memory.put("USER#user-123", `DEVICE#${INSTALLATION}`, { installationId: INSTALLATION, status: "ACTIVE", cognitoDeviceKey: DEVICE_KEY, platform: "darwin", registeredAt: "2026-10-14T00:00:00Z", verifiedAt: "2026-10-14T00:00:00Z" });
  memory.put("USER#user-123", "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T11:58:00Z", renewedAt: "2026-10-14T11:58:00Z", leaseUntil: "2026-10-14T12:03:00Z", expiresAt: 0 });
  return memory;
}

test("GET /sites hands an allowed account, on one of its active devices, the current catalog: its signed manifest, a link to its script for 5 minutes, and a day of offline use from the server's time", async () => {
  const { accounts } = await allowedAccount();
  const { store } = memoryStore();
  const response = await sitesHandler(() => accounts, () => storeCatalogs(store), NOW)(fromDevice());
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(body(response), {
    catalog: {
      version: VERSION,
      format: 1,
      builtAt: "2026-10-14T11:00:00Z",
      sha256: `3fa9c2b41d07${"0".repeat(52)}`,
      size: 812345,
      manifest: MANIFEST,
      signature: "MEUCIQDr0dwL4bS3+Q==",
      url: `https://catalog.s3.amazonaws.com/${scriptKey(VERSION)}?X-Amz-Expires=300&X-Amz-Signature=abc`,
      expiresAt: "2026-10-14T12:05:00Z",
    },
    access: { authorizedAt: "2026-10-14T12:00:00Z", offlineUntil: "2026-10-15T12:00:00Z" },
  });
  assert.equal(response.headers?.etag, `"${VERSION}"`);
  assert.equal(response.headers?.["x-authorized-at"], "2026-10-14T12:00:00Z");
  assert.equal(response.headers?.["x-offline-until"], "2026-10-15T12:00:00Z");
  assert.equal(response.headers?.["cache-control"], "no-store");
});

test("GET /sites with the version published as If-None-Match answers 304: nothing to download, the authorization in its headers", async () => {
  const { accounts } = await allowedAccount();
  const { store } = memoryStore();
  const handler = sitesHandler(() => accounts, () => storeCatalogs(store), NOW);
  for (const tag of [`"${VERSION}"`, `W/"${VERSION}"`, `"20261013T000000Z-000000000000", "${VERSION}"`, "*"]) {
    const response = await handler(fromDevice({ "if-none-match": tag }));
    assert.equal(response.statusCode, 304, tag);
    assert.equal(response.body, undefined);
    assert.equal(response.headers?.etag, `"${VERSION}"`);
    assert.equal(response.headers?.["x-offline-until"], "2026-10-15T12:00:00Z");
  }
  const older = await handler(fromDevice({ "if-none-match": '"20261013T000000Z-000000000000"' }));
  assert.equal(older.statusCode, 200);
});

test("GET /sites refuses an account that may not use the app, or a computer that isn't one of its active devices, before reading the catalog", async () => {
  const { store, reads } = memoryStore();
  const cases: Array<[string, (memory: Awaited<ReturnType<typeof allowedAccount>>) => void, Record<string, unknown>]> = [
    ["terms not accepted", ({ put }) => put("USER#user-123", "ACCOUNT", { termsVersion: "2025-01" }), { error: "terms_required", current: CURRENT_TERMS }],
    ["disabled", ({ put }) => put("USER#user-123", "ACCOUNT", { disabledAt: "2026-10-14T06:00:00Z" }), { error: "account_disabled" }],
    ["trial's sign-ups used, its last over an hour ago", ({ put }) => put("USER#user-123", "TRIAL", { signups: 30, signupsUsed: 30, usedUpAt: "2026-10-14T10:59:59Z" }), { error: "account_expired", reason: "trial_ended" }],
    ["neither trial nor subscription", ({ remove }) => remove("USER#user-123", "TRIAL"), { error: "account_expired", reason: "no_trial_or_subscription" }],
    ["no device", ({ remove }) => remove("USER#user-123", `DEVICE#${INSTALLATION}`), { error: "device_unregistered" }],
    ["a device left waiting on a code from before codes were dropped", ({ put }) => put("USER#user-123", `DEVICE#${INSTALLATION}`, { status: "PENDING" }), { error: "device_unregistered" }],
    ["a device removed", ({ put }) => put("USER#user-123", `DEVICE#${INSTALLATION}`, { status: "REMOVED", removedAt: "2026-10-14T06:00:00Z" }), { error: "device_removed" }],
  ];
  for (const [what, change, refusal] of cases) {
    const memory = await allowedAccount();
    change(memory);
    const response = await sitesHandler(() => memory.accounts, () => storeCatalogs(store), NOW)(fromDevice());
    assert.equal(response.statusCode, 403, what);
    assert.deepEqual({ error: body(response).error, ...(body(response).reason ? { reason: body(response).reason } : {}), ...(body(response).current ? { current: body(response).current } : {}) }, refusal, what);
  }
  // Without its installation id, or from another sign-in's device, the computer isn't the account's.
  const { accounts: allowed } = await allowedAccount();
  assert.equal(body(await sitesHandler(() => allowed, () => storeCatalogs(store), NOW)(signedIn("GET /sites", claims))).error, "device_unregistered");
  assert.equal(body(await sitesHandler(() => allowed, () => storeCatalogs(store), NOW)(signedIn("GET /sites", { ...claims, device_key: "us-east-1_bbbbbbbb-0000-4000-8000-000000000002" }, { headers: { "x-installation-id": INSTALLATION } }))).error, "device_unregistered");
  assert.deepEqual(reads, []);
  const { accounts } = await allowedAccount();
  assert.equal((await sitesHandler(() => accounts, () => storeCatalogs(store), NOW)(signedIn("GET /sites", { ...claims, token_use: "id" }, { headers: { "x-installation-id": INSTALLATION } }))).statusCode, 401);
});

test("GET /sites before any catalog is published answers 503 catalog_unavailable", async () => {
  const { accounts } = await allowedAccount();
  const { store } = memoryStore({});
  const response = await sitesHandler(() => accounts, () => storeCatalogs(store), NOW)(fromDevice());
  assert.equal(response.statusCode, 503);
  assert.equal(body(response).error, "catalog_unavailable");
});

test("a container reads the current catalog again after 30 seconds, so a new one is handed out within that", async () => {
  const { store, objects, reads } = memoryStore();
  let clock = 0;
  const catalogs = storeCatalogs(store, () => clock);
  assert.equal((await catalogs.current())?.version, VERSION);
  clock = 29_000;
  await catalogs.current();
  assert.equal(reads.length, 1);
  objects[CURRENT_KEY] = JSON.stringify({ manifest: MANIFEST.replace(VERSION, "20261014T120000Z-aaaaaaaaaaaa"), signature: "AA==" });
  clock = 30_000;
  assert.equal((await catalogs.current())?.version, "20261014T120000Z-aaaaaaaaaaaa");
  assert.equal(reads.length, 2);
});

test("a published catalog must be a signed manifest naming a version of the right shape, and only such a version's script is linked", async () => {
  assert.equal(publishedCatalog(SIGNED).version, VERSION);
  for (const bad of ["{}", JSON.stringify({ manifest: MANIFEST }), JSON.stringify({ manifest: MANIFEST, signature: "not base64!" }), JSON.stringify({ manifest: MANIFEST.replace(VERSION, "../../x"), signature: "AA==" })]) {
    assert.throws(() => publishedCatalog(bad), /current\.json/, bad);
  }
  const { store } = memoryStore();
  await assert.rejects(storeCatalogs(store).downloadUrl("../secret", NOW()), /isn't a catalog version/);
});

test("If-None-Match matches a version's ETag, strong or weak, in a list, or any", () => {
  assert.equal(matches(undefined, VERSION), false);
  assert.equal(matches("", VERSION), false);
  assert.equal(matches(VERSION, VERSION), false, "an ETag is quoted");
  assert.equal(matches(`"${VERSION}"`, VERSION), true);
  assert.equal(matches(` W/"${VERSION}" `, VERSION), true);
  assert.equal(matches(`"a", "${VERSION}"`, VERSION), true);
  assert.equal(matches("*", VERSION), true);
});

test("GET /sites needs the account's session: without it, or with another computer holding it, nothing of the catalog is read", async () => {
  const memory = await allowedAccount();
  const { store, reads } = memoryStore();
  const handler = sitesHandler(() => memory.accounts, () => storeCatalogs(store), NOW);
  memory.remove("USER#user-123", "LEASE");
  const none = await handler(fromDevice());
  assert.deepEqual([none.statusCode, body(none).error], [403, "session_required"]);
  // Taken over from this computer by another: it is told so.
  const other = "1c6b5f8e-4d2e-4f3a-8b9c-8d7e6f5a4b3c";
  memory.put("USER#user-123", `DEVICE#${other}`, { installationId: other, status: "ACTIVE", label: "SAMS-WORK-PC", platform: "win32" });
  memory.put("USER#user-123", "LEASE", { installationId: other, sessionId: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d", acquiredAt: "2026-10-14T11:59:00Z", renewedAt: "2026-10-14T11:59:00Z", leaseUntil: "2026-10-14T12:04:00Z", expiresAt: 0, takenOverFrom: INSTALLATION, takenOverAt: "2026-10-14T11:59:00Z" });
  const taken = await handler(fromDevice());
  assert.deepEqual([taken.statusCode, body(taken).error, body(taken).takenBy.label], [409, "session_taken_over", "SAMS-WORK-PC"]);
  assert.deepEqual(reads, []);
});

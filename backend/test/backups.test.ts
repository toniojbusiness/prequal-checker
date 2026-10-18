import { S3Client } from "@aws-sdk/client-s3";
import assert from "node:assert/strict";
import { test } from "node:test";
import { deleteHandler } from "../src/handlers/backupDelete.ts";
import { getHandler } from "../src/handlers/backupGet.ts";
import { uploadHandler } from "../src/handlers/backupUpload.ts";
import { versionHandler } from "../src/handlers/backupVersion.ts";
import { versionsHandler } from "../src/handlers/backupVersions.ts";
import { backupKey, type Backups, type BackupVersion, MAX_BACKUP_BYTES, s3Backups, uploadOf } from "../src/lib/backups.ts";
import { logger } from "../src/lib/log.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

// The accounts' backups (docs/api-contract.md, the /backup routes): one object an account, sealed on
// the computer, which the backend hands out links to and never reads; an upload's link holds it to
// its size, its bytes and the version it replaces; the plan's computers, and any account's own
// deletion.

const A = "0c000000-0000-4000-8000-00000000000c";
const B = "0d000000-0000-4000-8000-00000000000d";
const EXPIRED = "0e000000-0000-4000-8000-00000000000e";
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const OTHER_INSTALLATION = "1b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const SHA = "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=";
const ETAG = '"0123456789abcdef0123456789abcdef"';
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });

/** The bucket in memory: each account's versions, newest last, and the links it signed. */
function memoryBackups() {
  const kept = new Map<string, BackupVersion[]>();
  const links: string[] = [];
  let next = 1;
  const backups: Backups = {
    async latest(userId) {
      const all = kept.get(userId) ?? [];
      return all.length ? { ...all.at(-1)!, latest: true } : null;
    },
    async version(userId, versionId) {
      const all = kept.get(userId) ?? [];
      const found = all.find((v) => v.versionId === versionId);
      return found ? { ...found, latest: found === all.at(-1) } : null;
    },
    async versions(userId) {
      const all = kept.get(userId) ?? [];
      return all.map((v, i) => ({ ...v, latest: i === all.length - 1 })).reverse();
    },
    async downloadUrl(userId, versionId) {
      const url = `https://bucket.example/${backupKey(userId)}?versionId=${versionId}`;
      links.push(url);
      return url;
    },
    async uploadUrl(userId, { size, ifMatch }) {
      return { url: `https://bucket.example/${backupKey(userId)}?signed`, headers: { "content-length": String(size), ...(ifMatch ? { "if-match": ifMatch } : { "if-none-match": "*" }) } };
    },
    async deleteAll(userId) {
      const count = kept.get(userId)?.length ?? 0;
      kept.delete(userId);
      return count;
    },
  };
  const put = (userId: string, size: number, updatedAt: string) => {
    const version = { versionId: `v${next}`, etag: `"${String(next++).padStart(32, "0")}"`, size, updatedAt, latest: true };
    kept.set(userId, [...(kept.get(userId) ?? []), version]);
    return version;
  };
  return { backups, put, links, kept };
}

async function setUp() {
  const memory = memoryAccounts();
  for (const userId of [A, B, EXPIRED]) {
    await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
    memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { installationId: INSTALLATION, status: "ACTIVE", cognitoDeviceKey: KEY });
  }
  for (const userId of [A, B]) memory.put(`USER#${userId}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "pro" });
  const store = memoryBackups();
  const options = { now: () => new Date("2026-10-17T12:00:00Z"), backups: () => store.backups, log: quiet };
  const get = getHandler(() => memory.accounts, options);
  const versions = versionsHandler(() => memory.accounts, options);
  const version = versionHandler(() => memory.accounts, options);
  const upload = uploadHandler(() => memory.accounts, options);
  const remove = deleteHandler(() => memory.accounts, options);
  const as = (userId: string, installation = INSTALLATION) => {
    const claims = { sub: userId, token_use: "access", username: userId, device_key: KEY };
    const headers = { "x-installation-id": installation };
    return {
      get: () => get(signedIn("GET /backup", claims, { headers })),
      versions: () => versions(signedIn("GET /backup/versions", claims, { headers })),
      version: (versionId: string) => version({ ...signedIn("GET /backup/versions/{versionId}", claims, { headers }), pathParameters: { versionId } }),
      upload: (payload: unknown) => upload(signedIn("POST /backup/upload", claims, { headers, body: JSON.stringify(payload) })),
      remove: () => remove(signedIn("DELETE /backup", claims, { headers })),
    };
  };
  return { ...memory, store, as };
}

test("an upload asks for its size, its SHA-256 and the version it replaces (or none, for the first)", () => {
  assert.deepEqual(uploadOf({ size: 1200, sha256: SHA, ifMatch: ETAG }), { size: 1200, sha256: SHA, ifMatch: ETAG });
  assert.deepEqual(uploadOf({ size: 1, sha256: SHA, ifMatch: null }), { size: 1, sha256: SHA, ifMatch: null });
  assert.deepEqual(uploadOf({ size: 5, sha256: SHA, ifMatch: '"0123456789abcdef0123456789abcdef-12"' })?.ifMatch, '"0123456789abcdef0123456789abcdef-12"');
  for (const bad of [
    undefined,
    {},
    { size: 0, sha256: SHA, ifMatch: null },
    { size: 1.5, sha256: SHA, ifMatch: null },
    { size: "12", sha256: SHA, ifMatch: null },
    { size: 12, sha256: "abc", ifMatch: null },
    { size: 12, sha256: SHA },
    { size: 12, sha256: SHA, ifMatch: "0123456789abcdef0123456789abcdef" },
    { size: 12, sha256: SHA, ifMatch: '"*"' },
    { size: 12, sha256: SHA, ifMatch: '"zz23456789abcdef0123456789abcdef"' },
  ]) {
    assert.equal(uploadOf(bad as Record<string, unknown> | undefined), null, JSON.stringify(bad));
  }
});

test("GET /backup is null before the first backup, then the newest version with a link to download it", async () => {
  const t = await setUp();
  const none = await t.as(A).get();
  assert.equal(none.statusCode, 200);
  assert.deepEqual(body(none), { backup: null, maxBytes: MAX_BACKUP_BYTES });
  t.store.put(A, 100, "2026-10-17T10:00:00.000Z");
  const newest = t.store.put(A, 120, "2026-10-17T11:00:00.123Z");
  const answer = body(await t.as(A).get());
  assert.deepEqual(answer, {
    backup: { versionId: newest.versionId, etag: newest.etag, size: 120, updatedAt: "2026-10-17T11:00:00Z", latest: true, url: `https://bucket.example/backups/${A}/profiles.bin?versionId=${newest.versionId}`, expiresAt: "2026-10-17T12:10:00Z" },
    maxBytes: MAX_BACKUP_BYTES,
  });
  // Another account's is its own: B has none.
  assert.equal(body(await t.as(B).get()).backup, null);
});

test("the versions are listed newest first, and an earlier one downloads by its id; another account's id is not found", async () => {
  const t = await setUp();
  const first = t.store.put(A, 100, "2026-10-17T10:00:00.000Z");
  const second = t.store.put(A, 110, "2026-10-17T11:00:00.000Z");
  const theirs = t.store.put(B, 90, "2026-10-17T11:30:00.000Z");
  const listed = body(await t.as(A).versions());
  assert.deepEqual(listed.versions.map((v: BackupVersion) => [v.versionId, v.latest]), [[second.versionId, true], [first.versionId, false]]);
  const earlier = await t.as(A).version(first.versionId);
  assert.equal(earlier.statusCode, 200);
  assert.equal(body(earlier).backup.latest, false);
  assert.match(body(earlier).backup.url, new RegExp(`versionId=${first.versionId}$`));
  for (const id of [theirs.versionId, "v999", "../x", ""]) {
    const missing = await t.as(A).version(id);
    assert.equal(missing.statusCode, 404, id);
    assert.equal(body(missing).error, "backup_version_not_found");
  }
});

test("an upload's link is for its size, its bytes and the version it replaces; past the biggest backup it is refused", async () => {
  const t = await setUp();
  const first = await t.as(A).upload({ size: 2048, sha256: SHA, ifMatch: null });
  assert.equal(first.statusCode, 200);
  assert.deepEqual(body(first), { upload: { url: `https://bucket.example/backups/${A}/profiles.bin?signed`, headers: { "content-length": "2048", "if-none-match": "*" }, method: "PUT", expiresAt: "2026-10-17T12:10:00Z" } });
  assert.deepEqual(body(await t.as(A).upload({ size: 10, sha256: SHA, ifMatch: ETAG })).upload.headers, { "content-length": "10", "if-match": ETAG });
  const big = await t.as(A).upload({ size: MAX_BACKUP_BYTES + 1, sha256: SHA, ifMatch: null });
  assert.equal(big.statusCode, 413);
  assert.deepEqual(body(big).maxBytes, MAX_BACKUP_BYTES);
  assert.equal(body(big).error, "backup_too_large");
  assert.equal((await t.as(A).upload({ size: 10 })).statusCode, 400);
});

test("only the account's computers sync: another installation is refused; an expired account can't read or upload, but deletes its backup", async () => {
  const t = await setUp();
  t.store.put(A, 100, "2026-10-17T10:00:00.000Z");
  for (const call of [() => t.as(A, OTHER_INSTALLATION).get(), () => t.as(A, OTHER_INSTALLATION).upload({ size: 10, sha256: SHA, ifMatch: null }), () => t.as(A, OTHER_INSTALLATION).versions()]) {
    const refused = await call();
    assert.equal(refused.statusCode, 403);
    assert.equal(body(refused).error, "device_unregistered");
  }
  // The session isn't needed: a computer that doesn't hold it still syncs what it changed.
  assert.equal((await t.as(A).get()).statusCode, 200);
  t.store.put(EXPIRED, 100, "2026-10-17T10:00:00.000Z");
  for (const call of [() => t.as(EXPIRED).get(), () => t.as(EXPIRED).upload({ size: 10, sha256: SHA, ifMatch: null })]) {
    const refused = await call();
    assert.equal(refused.statusCode, 403);
    assert.equal(body(refused).error, "account_expired");
  }
  const deleted = await t.as(EXPIRED).remove();
  assert.equal(deleted.statusCode, 200);
  assert.deepEqual(body(deleted), { deleted: 1 });
  // From another computer of the account too, and again: nothing left.
  assert.deepEqual(body(await t.as(A, OTHER_INSTALLATION).remove()), { deleted: 1 });
  assert.deepEqual(body(await t.as(A).remove()), { deleted: 0 });
  assert.equal(t.store.kept.size, 0);
});

test("a removed computer's sign-in can't delete the backup either", async () => {
  const t = await setUp();
  t.store.put(A, 100, "2026-10-17T10:00:00.000Z");
  t.put(`USER#${A}`, `DEVICE#${INSTALLATION}`, { installationId: INSTALLATION, status: "REMOVED", cognitoDeviceKey: KEY });
  const refused = await t.as(A).remove();
  assert.equal(refused.statusCode, 403);
  assert.equal(body(refused).error, "device_removed");
  assert.equal(t.store.kept.get(A)?.length, 1);
});

/** An S3 client whose calls are recorded and answered by `answer`, with credentials to sign links. */
function recordingClient(answer: (name: string, input: Record<string, unknown>) => unknown) {
  const client = new S3Client({ region: "us-east-1", credentials: { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "secret" }, requestChecksumCalculation: "WHEN_REQUIRED" });
  const calls: Array<{ name: string; input: Record<string, unknown> }> = [];
  (client as unknown as { send: (command: { constructor: { name: string }; input: Record<string, unknown> }) => Promise<unknown> }).send = async (command) => {
    calls.push({ name: command.constructor.name, input: command.input });
    return answer(command.constructor.name, command.input);
  };
  return { client, calls };
}

test("in S3: an upload's link signs its size, condition and checksum as headers (S3 checks a checksum only as a header); a download's names its version", async () => {
  const { client } = recordingClient(() => ({}));
  const backups = s3Backups("backups-bucket", client);
  const first = await backups.uploadUrl(A, { size: 2048, sha256: SHA, ifMatch: null });
  const url = new URL(first.url);
  assert.equal(`${url.host}${url.pathname}`, `backups-bucket.s3.us-east-1.amazonaws.com/backups/${A}/profiles.bin`);
  assert.equal(url.searchParams.get("X-Amz-SignedHeaders"), "content-length;host;if-none-match;x-amz-checksum-sha256");
  assert.equal(url.searchParams.get("x-amz-checksum-sha256"), null, "not in the link, where S3 doesn't check it");
  assert.equal(url.searchParams.get("X-Amz-Expires"), "600");
  assert.deepEqual(first.headers, { "content-length": "2048", "x-amz-checksum-sha256": SHA, "if-none-match": "*" });
  const next = await backups.uploadUrl(A, { size: 10, sha256: SHA, ifMatch: ETAG });
  assert.equal(new URL(next.url).searchParams.get("X-Amz-SignedHeaders"), "content-length;host;if-match;x-amz-checksum-sha256");
  assert.deepEqual(next.headers, { "content-length": "10", "x-amz-checksum-sha256": SHA, "if-match": ETAG });
  const download = new URL(await backups.downloadUrl(A, "3HL4kqtJlcpXroDTDmJ"));
  assert.equal(download.searchParams.get("versionId"), "3HL4kqtJlcpXroDTDmJ");
});

test("in S3: the newest is the head of the account's key; none is null; deleting removes every version and marker, page by page", async () => {
  const key = backupKey(A);
  const pages = [
    { Versions: [{ Key: key, VersionId: "b", ETag: ETAG, Size: 20, LastModified: new Date("2026-10-17T11:00:00Z"), IsLatest: true }, { Key: `${key}.other`, VersionId: "x" }], DeleteMarkers: [{ Key: key, VersionId: "m" }], IsTruncated: true, NextKeyMarker: key, NextVersionIdMarker: "m" },
    { Versions: [{ Key: key, VersionId: "a", ETag: ETAG, Size: 10, LastModified: new Date("2026-10-17T10:00:00Z"), IsLatest: false }], IsTruncated: false },
  ];
  let page = 0;
  let missing = false;
  const { client, calls } = recordingClient((name, input) => {
    if (name === "HeadObjectCommand") {
      if (missing) throw Object.assign(new Error("Not Found"), { name: "NotFound", $metadata: { httpStatusCode: 404 } });
      return { VersionId: input.VersionId ?? "b", ETag: ETAG, ContentLength: 20, LastModified: new Date("2026-10-17T11:00:00Z") };
    }
    if (name === "ListObjectVersionsCommand") return pages[page++ % pages.length];
    if (name === "DeleteObjectsCommand") return {};
    throw new Error(name);
  });
  const backups = s3Backups("backups-bucket", client);
  assert.deepEqual(await backups.latest(A), { versionId: "b", etag: ETAG, size: 20, updatedAt: "2026-10-17T11:00:00.000Z", latest: true });
  assert.equal((await backups.version(A, "a"))?.latest, false);
  assert.deepEqual((await backups.versions(A)).map((v) => [v.versionId, v.latest]), [["b", true], ["a", false]]);
  assert.equal(await backups.deleteAll(A), 3);
  const deleted = calls.find((c) => c.name === "DeleteObjectsCommand")!.input as { Delete: { Objects: unknown[] } };
  assert.deepEqual(deleted.Delete.Objects, [{ Key: key, VersionId: "b" }, { Key: key, VersionId: "m" }, { Key: key, VersionId: "a" }]);
  missing = true;
  assert.equal(await backups.latest(A), null);
});

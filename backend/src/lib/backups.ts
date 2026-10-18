import { DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, ListObjectVersionsCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * Each account's backup of its profiles (docs/aws-architecture.md, "Backups, as built"): one object
 * an account, backups/<userId>/profiles.bin, in a private, versioned bucket, which the app seals on
 * the computer with a key made from the user's backup passphrase (src/main/backup.ts) before it is
 * sent. The backend never has the passphrase or the key, so it can't open one: it only says where
 * an account's backup is, hands out links to upload and download it, lists its versions and
 * deletes it.
 *
 * The app uploads and downloads straight to and from S3, through links the backend signs for a few
 * minutes: an upload's link fixes its size (no more than MAX_BACKUP_BYTES), its SHA-256 (S3 refuses
 * other bytes) and the version it replaces (If-Match the ETag the app last synced, or If-None-Match
 * for the first), so S3 itself refuses an upload made over another computer's (412), which the app
 * then merges and uploads again. Every upload is kept as a version: the newest is the backup, and
 * each earlier one can be downloaded and restored for 30 days after it was replaced (the bucket's
 * lifecycle rule).
 */

/** The biggest backup taken: a few hundred kilobytes is usual, and this many profiles' outcomes is far past any. */
export const MAX_BACKUP_BYTES = 32 * 1024 * 1024;

/** How long an upload's or a download's link lasts: the app uses it at once. */
export const LINK_SECONDS = 600;

/** How many versions GET /backup/versions answers at most, newest first. */
export const VERSIONS_LISTED = 200;

/** The account's backup, as kept. */
export const backupKey = (userId: string) => `backups/${userId}/profiles.bin`;

/** One version of an account's backup: the newest is `latest`. */
export interface BackupVersion {
  versionId: string;
  /** S3's ETag, quoted as S3 answers it: what an upload names in If-Match to replace this version. */
  etag: string;
  size: number;
  /** When it was uploaded, ISO 8601 in UTC. */
  updatedAt: string;
  latest: boolean;
}

/** What an upload's link is: its address, the headers it must be sent with (signed into it), and until when. */
export interface UploadLink {
  url: string;
  headers: Record<string, string>;
}

/** What an upload asks for: its size and SHA-256 (base64), and the version it replaces, by its ETag, or null where there is none yet. */
export interface UploadAsked {
  size: number;
  sha256: string;
  ifMatch: string | null;
}

/** The accounts' backups, as the routes read and write them. */
export interface Backups {
  /** The account's backup now, or null where it has none. */
  latest(userId: string): Promise<BackupVersion | null>;
  /** The version `versionId` of the account's backup, or null where it has no such version. */
  version(userId: string, versionId: string): Promise<BackupVersion | null>;
  /** The account's versions, newest first, at most VERSIONS_LISTED. */
  versions(userId: string): Promise<BackupVersion[]>;
  /** A link that downloads version `versionId` of the account's backup, for LINK_SECONDS. */
  downloadUrl(userId: string, versionId: string): Promise<string>;
  /** A link that uploads the account's backup as `asked` says, for LINK_SECONDS. */
  uploadUrl(userId: string, asked: UploadAsked): Promise<UploadLink>;
  /** Deletes every version of the account's backup, for good: how many there were. */
  deleteAll(userId: string): Promise<number>;
}

/** An ETag as S3 makes them, quoted: an MD5's hex, a multipart upload's with its part count. */
export const ETAG = /^"[0-9a-f]{32}(-\d{1,5})?"$/;

/** A SHA-256 in base64, as S3's x-amz-checksum-sha256 takes it. */
export const SHA256 = /^[A-Za-z0-9+/]{43}=$/;

/** An S3 version id: letters, digits and a few marks, never "null" in a versioned bucket. */
export const VERSION_ID = /^[A-Za-z0-9._-]{1,1024}$/;

/**
 * What an upload's body asks for, or null for one that isn't: `size` a whole number of bytes from
 * 1 (sizes past MAX_BACKUP_BYTES are answered on their own, 413), `sha256` the body's SHA-256 in
 * base64, and `ifMatch` the ETag of the version it replaces, or null for a first backup.
 */
export function uploadOf(body: Record<string, unknown> | undefined): UploadAsked | null {
  const { size, sha256, ifMatch } = body ?? {};
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1) return null;
  if (typeof sha256 !== "string" || !SHA256.test(sha256)) return null;
  if (ifMatch !== null && (typeof ifMatch !== "string" || !ETAG.test(ifMatch))) return null;
  return { size, sha256, ifMatch };
}

/** A version as the API answers it, with when as the API writes times (to the second). */
export function versionView(version: BackupVersion) {
  const { versionId, etag, size, updatedAt, latest } = version;
  return { versionId, etag, size, updatedAt: updatedAt.replace(/\.\d{3}Z$/, "Z"), latest };
}

/** A version as the API answers it, with a link that downloads it for LINK_SECONDS from `at`. */
export async function linkedVersion(backups: Backups, userId: string, version: BackupVersion, at: Date) {
  const url = await backups.downloadUrl(userId, version.versionId);
  return { ...versionView(version), url, expiresAt: new Date(at.getTime() + LINK_SECONDS * 1000).toISOString().replace(/\.\d{3}Z$/, "Z") };
}

const notFound = (err: unknown) => {
  const name = (err as { name?: string }).name;
  const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
  return name === "NotFound" || name === "NoSuchKey" || name === "NoSuchVersion" || status === 404 || (name === "InvalidArgument" && status === 400);
};

/** The backups in bucket `bucket`, through `client`. */
export function s3Backups(bucket: string, client = new S3Client({ requestChecksumCalculation: "WHEN_REQUIRED" })): Backups {
  const head = async (userId: string, versionId?: string): Promise<BackupVersion | null> => {
    try {
      const object = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: backupKey(userId), ...(versionId ? { VersionId: versionId } : {}) }));
      if (!object.VersionId || !object.ETag) return null;
      return { versionId: object.VersionId, etag: object.ETag, size: object.ContentLength ?? 0, updatedAt: (object.LastModified ?? new Date(0)).toISOString(), latest: !versionId };
    } catch (err) {
      if (notFound(err)) return null;
      throw err;
    }
  };
  /** Every version and delete marker of the account's backup, page by page, newest first. */
  async function* listed(userId: string) {
    const key = backupKey(userId);
    let KeyMarker: string | undefined;
    let VersionIdMarker: string | undefined;
    for (;;) {
      const page = await client.send(new ListObjectVersionsCommand({ Bucket: bucket, Prefix: key, KeyMarker, VersionIdMarker, MaxKeys: 1000 }));
      yield {
        versions: (page.Versions ?? []).filter((v) => v.Key === key && v.VersionId),
        markers: (page.DeleteMarkers ?? []).filter((m) => m.Key === key && m.VersionId),
      };
      if (!page.IsTruncated) return;
      KeyMarker = page.NextKeyMarker;
      VersionIdMarker = page.NextVersionIdMarker;
    }
  }
  return {
    latest: (userId) => head(userId),
    async version(userId, versionId) {
      const found = await head(userId, versionId);
      if (!found) return null;
      const latest = await head(userId);
      return { ...found, latest: latest?.versionId === found.versionId };
    },
    async versions(userId) {
      const all: BackupVersion[] = [];
      for await (const { versions } of listed(userId)) {
        for (const v of versions) all.push({ versionId: v.VersionId!, etag: v.ETag ?? "", size: v.Size ?? 0, updatedAt: (v.LastModified ?? new Date(0)).toISOString(), latest: !!v.IsLatest });
        // S3 lists a key's versions newest first: the rest are older.
        if (all.length >= VERSIONS_LISTED) break;
      }
      return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, VERSIONS_LISTED);
    },
    downloadUrl: (userId, versionId) => getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: backupKey(userId), VersionId: versionId }), { expiresIn: LINK_SECONDS }),
    async uploadUrl(userId, { size, sha256, ifMatch }) {
      const condition = ifMatch ? { IfMatch: ifMatch } : { IfNoneMatch: "*" };
      const command = new PutObjectCommand({ Bucket: bucket, Key: backupKey(userId), ContentLength: size, ChecksumSHA256: sha256, ...condition });
      // Content-Length, the condition and the checksum are signed as headers, so the upload must
      // send them as given, and S3 refuses a body the checksum doesn't match. (A checksum signed
      // into the link's query alone, as the presigner puts it by default, S3 doesn't check.)
      const url = await getSignedUrl(client, command, { expiresIn: LINK_SECONDS, signableHeaders: new Set(["content-length", "if-match", "if-none-match", "x-amz-checksum-sha256"]), unhoistableHeaders: new Set(["x-amz-checksum-sha256"]) });
      return { url, headers: { "content-length": String(size), "x-amz-checksum-sha256": sha256, ...(ifMatch ? { "if-match": ifMatch } : { "if-none-match": "*" }) } };
    },
    async deleteAll(userId) {
      let removed = 0;
      // Read first, then deleted: a page is never listed while its own versions go.
      const objects: Array<{ Key: string; VersionId: string }> = [];
      for await (const { versions, markers } of listed(userId)) {
        for (const v of [...versions, ...markers]) objects.push({ Key: v.Key!, VersionId: v.VersionId! });
      }
      for (let i = 0; i < objects.length; i += 1000) {
        const batch = objects.slice(i, i + 1000);
        const answer = await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch, Quiet: true } }));
        if (answer.Errors?.length) throw new Error(`${answer.Errors.length} of the backup's versions couldn't be deleted: ${answer.Errors[0]?.Code ?? "unknown"}`);
        removed += batch.length;
      }
      return removed;
    },
  };
}

let fromEnvironment: Backups | undefined;

/** The backups in the bucket the infrastructure names (BACKUP_BUCKET), made at the first request. */
export function backupsFromEnvironment(env: NodeJS.ProcessEnv = process.env): Backups {
  if (fromEnvironment) return fromEnvironment;
  if (!env.BACKUP_BUCKET) throw new Error("BACKUP_BUCKET isn't set: the infrastructure gives it to the backup routes");
  fromEnvironment = s3Backups(env.BACKUP_BUCKET);
  return fromEnvironment;
}

/**
 * Deletes the account `userId`'s backup, every version of it, for good: DELETE /backup, and what an
 * account's deletion does with its backup. How many versions there were.
 */
export function deleteBackup(userId: string, backups: Backups = backupsFromEnvironment()): Promise<number> {
  return backups.deleteAll(userId);
}

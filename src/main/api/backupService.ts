import { msg } from "../../shared/i18n";
import { createHash } from "node:crypto";
import { ApiError, type ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { BackupDeleted, BackupLatest, BackupLinked, BackupUpload, BackupVersion, BackupVersionLinked, BackupVersions } from "./contract";

/**
 * The account's backup on the backend (docs/api-contract.md, the /backup routes): where it is, its
 * versions, and its bytes, uploaded and downloaded straight to and from its bucket through the
 * links the backend signs. What goes up is sealed on this computer already (backup.ts); nothing here
 * knows what it holds. backupSync.ts decides when and what.
 */

/** Another computer's upload came first: S3 refused this one (412), which replaced a version that isn't the newest any more. */
export class UploadConflict extends Error {
  constructor() {
    super(msg("Another computer backed up first"));
  }
}

/** The largest download taken: the backend's largest upload. */
const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024;
/** How long an upload or a download may take: a backup is usually a few hundred kilobytes, and at most 32 MB. */
const TRANSFER_MS = 120_000;

/** S3's error code from its XML answer (SignatureDoesNotMatch, AccessDenied, BadDigest), for the log: never anything else of it. */
async function s3Code(answer: Response): Promise<string | undefined> {
  const text = await answer.text().catch(() => "");
  return /<Code>([A-Za-z]{1,64})<\/Code>/.exec(text)?.[1];
}

export class BackupService {
  constructor(
    private readonly api: ApiClient | null,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
  ) {}

  /** The account's backup now, with a link to download it, or null where it has none. */
  async latest(): Promise<BackupLinked | null> {
    return (await backendNeeded(this.api).get<BackupLatest>("/backup")).backup;
  }

  /** The versions of the account's backup kept, newest first. */
  async versions(): Promise<BackupVersion[]> {
    return (await backendNeeded(this.api).get<BackupVersions>("/backup/versions")).versions;
  }

  /** Version `versionId` of the account's backup, with a link to download it. */
  async version(versionId: string): Promise<BackupLinked> {
    return (await backendNeeded(this.api).get<BackupVersionLinked>(`/backup/versions/${encodeURIComponent(versionId)}`)).backup;
  }

  /** The bytes of `version`, from its link. */
  async download(version: BackupLinked): Promise<Buffer> {
    let answer: Response;
    try {
      answer = await this.fetcher(version.url, { signal: AbortSignal.timeout(TRANSFER_MS) });
    } catch (err) {
      throw new ApiError("network", `The backup couldn't be downloaded: ${(err as Error).message}`);
    }
    if (!answer.ok) throw new ApiError("http", `The backup couldn't be downloaded (${answer.status})`, answer.status, await s3Code(answer));
    const bytes = Buffer.from(await answer.arrayBuffer());
    if (bytes.length > MAX_DOWNLOAD_BYTES || bytes.length !== version.size) throw new ApiError("invalid-response", msg("The backup downloaded isn't the size the backend said"));
    return bytes;
  }

  /**
   * Uploads `bytes` as the account's backup, replacing the version whose ETag is `ifMatch` (null for
   * the first): its new version. Throws UploadConflict where another computer's upload came first.
   */
  async upload(bytes: Buffer, ifMatch: string | null): Promise<{ etag: string; versionId: string | null }> {
    const sha256 = createHash("sha256").update(bytes).digest("base64");
    const { upload } = await backendNeeded(this.api).post<BackupUpload>("/backup/upload", { size: bytes.length, sha256, ifMatch });
    let answer: Response;
    try {
      answer = await this.fetcher(upload.url, { method: "PUT", headers: upload.headers, body: new Uint8Array(bytes), signal: AbortSignal.timeout(TRANSFER_MS) });
    } catch (err) {
      throw new ApiError("network", `The backup couldn't be uploaded: ${(err as Error).message}`);
    }
    // 412: the version named isn't the newest. 409: another upload of the key is under way at once.
    if (answer.status === 412 || answer.status === 409) throw new UploadConflict();
    if (!answer.ok) throw new ApiError("http", `The backup couldn't be uploaded (${answer.status})`, answer.status, await s3Code(answer));
    const etag = answer.headers.get("etag");
    if (!etag) throw new ApiError("invalid-response", msg("The backup's upload answered no ETag"));
    return { etag, versionId: answer.headers.get("x-amz-version-id") };
  }

  /** Deletes the account's backup, every version: how many there were. */
  async remove(): Promise<number> {
    return (await backendNeeded(this.api).delete<BackupDeleted>("/backup")).deleted;
  }
}

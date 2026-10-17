import { signedBy } from "./catalog";
import { UpdateRefused } from "./updates";

/**
 * A release's signature of an update file (docs/deployment.md, "Publishing a release"): the
 * release script signs a statement of the file it publishes (its name, size and SHA-512, its
 * version, platform and environment) with the environment's KMS key, the one that signs the site
 * catalog, and uploads it beside the file as `<file>.sig`. A Mac app installs an update it
 * downloaded only once the statement verifies against the public key the app is built with and
 * names that very file (macUpdates.ts): whoever can change the downloads (the bucket, CloudFront)
 * but can't use the key can't have an app install anything. Apple plays no part in it.
 *
 * The statement's `kind` keeps it apart from a catalog's manifest, which the same key signs: a
 * manifest is no statement (it has no `kind`), and a statement no manifest (catalog.ts' check
 * wants a format and a catalog version), so neither can be passed off as the other.
 */

/** A statement's kind: an update file of the app. */
export const UPDATE_STATEMENT = "oneprofile-update";

/** What the signature of a file published as `name` is published as, beside it. */
export const SIGNATURE_SUFFIX = ".sig";

/** What a release's signature says of one of its files. */
export interface UpdateStatement {
  kind: typeof UPDATE_STATEMENT;
  /** The backend environment whose downloads it is published to, whose key signs it. */
  environment: string;
  /** scripts/release.mjs' platform: mac. */
  platform: string;
  /** The app's version it is, as the feed names it. */
  version: string;
  /** The file's name in the feed's folder, its length in bytes and its SHA-512 (base64, as the feed gives it). */
  file: string;
  size: number;
  sha512: string;
}

/** The statement of a file, the exact text that is signed. */
export function updateStatement(fields: Omit<UpdateStatement, "kind">): string {
  const { environment, platform, version, file, size, sha512 } = fields;
  return JSON.stringify({ kind: UPDATE_STATEMENT, environment, platform, version, file, size, sha512 } satisfies UpdateStatement);
}

/** A published signature: the statement and its signature (base64, DER: KMS's ECDSA_SHA_256), as JSON. */
export function signedStatement(statement: string, signature: string): string {
  return JSON.stringify({ statement, signature });
}

/**
 * The statement `signed` (a `.sig` file's text) holds, once its signature verifies against
 * `publicKey` and it is one of `environment`'s, of the shape it must have. Throws UpdateRefused
 * otherwise.
 */
export function verifiedStatement(signed: string, publicKey: string, environment: string): UpdateStatement {
  let outer: { statement?: unknown; signature?: unknown };
  try {
    outer = (JSON.parse(signed) ?? {}) as typeof outer;
  } catch {
    throw new UpdateRefused("its signature file can't be read");
  }
  const { statement, signature } = outer;
  if (typeof statement !== "string" || typeof signature !== "string") throw new UpdateRefused("its signature file can't be read");
  if (!signedBy(statement, signature, publicKey)) throw new UpdateRefused("its signature doesn't verify");
  let value: Record<string, unknown>;
  try {
    value = (JSON.parse(statement) ?? {}) as Record<string, unknown>;
  } catch {
    throw new UpdateRefused("its signed statement isn't JSON");
  }
  const text = (field: string) => typeof value[field] === "string" && value[field] !== "";
  if (value.kind !== UPDATE_STATEMENT || !["environment", "platform", "version", "file", "sha512"].every(text) || !Number.isSafeInteger(value.size)) throw new UpdateRefused("its signature is of something other than an update");
  if (value.environment !== environment) throw new UpdateRefused(`its signature is ${String(value.environment)}'s, not ${environment}'s`);
  return value as unknown as UpdateStatement;
}

/** What checkStatement says differs, field by field. */
const ANOTHER = { platform: "another platform", version: "another version", file: "another file name", size: "another size", sha512: "another SHA-512" } as const;

/** Throws UpdateRefused unless `statement` is of the file downloaded: `downloaded`'s platform, version, name, size and SHA-512. */
export function checkStatement(statement: UpdateStatement, downloaded: Omit<UpdateStatement, "kind" | "environment">): void {
  for (const field of ["platform", "version", "file", "size", "sha512"] as const) {
    if (statement[field] !== downloaded[field]) throw new UpdateRefused(`its signature is of another file (${ANOTHER[field]})`);
  }
}

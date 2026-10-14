import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * The site catalog in its bucket (docs/aws-architecture.md, "Phase 6, as built"), as
 * scripts/catalog.mjs publishes it: each version's script and signed manifest under
 * catalog/<version>/, and catalog/current.json, the signed manifest of the one GET /sites hands
 * out, written last. The backend never signs or checks a catalog: the app checks its signature
 * against the public key it is built with.
 */

/** The signed manifest of the catalog handed out now. */
export const CURRENT_KEY = "catalog/current.json";

/** Where a version's script is. */
export const scriptKey = (version: string) => `catalog/${version}/sites.js`;

/** A catalog's version as scripts/catalog.mjs makes them (src/main/catalog.ts): when it was built, and the start of its script's SHA-256. */
export const CATALOG_VERSION = /^\d{8}T\d{6}Z-[0-9a-f]{12}$/;

/** How long the app may use its copy of the catalog without reaching the backend again: a day from the last time it was let. */
export const OFFLINE_HOURS = 24;

/** How long a download link lasts: the app downloads at once. */
export const DOWNLOAD_SECONDS = 300;

/** The catalog published now, as its signed manifest says. */
export interface PublishedCatalog {
  version: string;
  format: number;
  builtAt: string;
  sha256: string;
  size: number;
  /** The manifest's exact text, which `signature` signs: the app checks the signature over it, then reads it. */
  manifest: string;
  /** Base64, DER: KMS's ECDSA_SHA_256 signature of `manifest`. */
  signature: string;
}

/** The catalog's bucket, as GET /sites reads it. */
export interface Catalogs {
  /** The catalog published now, or null before the first. */
  current(): Promise<PublishedCatalog | null>;
  /** Where the app downloads `version`'s script from, for DOWNLOAD_SECONDS from `at`. */
  downloadUrl(version: string, at: Date): Promise<{ url: string; expiresAt: Date }>;
}

/** catalog/current.json's text read as the catalog it names, or why it can't be one: an error, as a published catalog always is one. */
export function publishedCatalog(text: string): PublishedCatalog {
  const { manifest, signature } = JSON.parse(text) as { manifest?: unknown; signature?: unknown };
  if (typeof manifest !== "string" || typeof signature !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(signature)) throw new Error(`${CURRENT_KEY} isn't a signed manifest`);
  const m = JSON.parse(manifest) as Record<string, unknown>;
  if (typeof m.version !== "string" || !CATALOG_VERSION.test(m.version)) throw new Error(`${CURRENT_KEY} names no version of the right shape`);
  if (typeof m.format !== "number" || typeof m.builtAt !== "string" || typeof m.sha256 !== "string" || typeof m.size !== "number") throw new Error(`${CURRENT_KEY}'s manifest is missing a field`);
  return { version: m.version, format: m.format, builtAt: m.builtAt, sha256: m.sha256, size: m.size, manifest, signature };
}

/** What the bucket is read through: S3, or a test's stand-in. */
export interface Store {
  /** The object `key`'s text, or null where there is none. */
  read(key: string): Promise<string | null>;
  /** A link that downloads `key` for `seconds`. */
  presign(key: string, seconds: number): Promise<string>;
}

/** How long a container keeps the current catalog before reading it again: a new one is handed out within this. */
const CURRENT_TTL_MS = 30_000;

/** The catalog in `store`, its current one read again every CURRENT_TTL_MS. */
export function storeCatalogs(store: Store, clock: () => number = Date.now): Catalogs {
  let cached: { at: number; catalog: PublishedCatalog | null } | null = null;
  return {
    async current() {
      if (cached && clock() - cached.at < CURRENT_TTL_MS) return cached.catalog;
      const text = await store.read(CURRENT_KEY);
      cached = { at: clock(), catalog: text === null ? null : publishedCatalog(text) };
      return cached.catalog;
    },
    async downloadUrl(version, at) {
      if (!CATALOG_VERSION.test(version)) throw new Error(`"${version}" isn't a catalog version`);
      return { url: await store.presign(scriptKey(version), DOWNLOAD_SECONDS), expiresAt: new Date(at.getTime() + DOWNLOAD_SECONDS * 1000) };
    },
  };
}

/** Bucket `bucket` in S3. */
export function s3Store(bucket: string, client = new S3Client({})): Store {
  return {
    async read(key) {
      try {
        const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return (await object.Body?.transformToString("utf8")) ?? null;
      } catch (err) {
        if ((err as { name?: string }).name === "NoSuchKey") return null;
        throw err;
      }
    },
    presign: (key, seconds) => getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: seconds }),
  };
}

let fromEnvironment: Catalogs | undefined;

/** The catalog in the bucket the infrastructure names (CATALOG_BUCKET), made at the first request. */
export function catalogsFromEnvironment(env: NodeJS.ProcessEnv = process.env): Catalogs {
  if (fromEnvironment) return fromEnvironment;
  if (!env.CATALOG_BUCKET) throw new Error("CATALOG_BUCKET isn't set: the infrastructure gives it to GET /sites");
  fromEnvironment = storeCatalogs(s3Store(env.CATALOG_BUCKET));
  return fromEnvironment;
}

import { createHash, createPublicKey, verify } from "node:crypto";
import type { SiteRegistry } from "./adapters";

/**
 * The site catalog (docs/aws-architecture.md, "Phase 6, as built"): every site file of
 * src/main/sites/ bundled into one script, as build.mjs's dist/sites.js is, which a customer build
 * of the app loads from the backend (GET /sites) instead of carrying it. Each catalog comes with a
 * manifest saying what it is, signed by the environment's KMS key; the app checks the signature
 * against the public key its build carries, and the script against the manifest, before it runs a
 * line of it. scripts/catalog.mjs builds, signs and publishes catalogs with what is here.
 */

/**
 * What the app and a catalog agree on: the context a site's code is given (adapters/types.ts's
 * AdapterContext, cdp.ts's Cdp) and the registry it exports. A change to either that an older app
 * or an older catalog can't work with raises it, and an app takes only catalogs of its own format.
 */
export const CATALOG_FORMAT = 1;

/** A catalog's version: its build time (UTC, to the second) and the start of its script's SHA-256, "20261014T153012Z-3fa9c2b41d07". */
export const CATALOG_VERSION = /^\d{8}T\d{6}Z-[0-9a-f]{12}$/;

/** What a catalog is, as its signed manifest says. */
export interface CatalogManifest {
  format: number;
  /** CATALOG_VERSION's shape: when it was built, and what. */
  version: string;
  /** The backend environment it was built for, whose key signs it. */
  environment: string;
  /** When it was built, ISO 8601 in UTC. */
  builtAt: string;
  /** The script's SHA-256, hex, and its length in bytes. */
  sha256: string;
  size: number;
  /** How many sites it holds. */
  sites: number;
  /** The commit it was built from, where known: for finding what a catalog held. */
  commit?: string;
}

/** A catalog's version: `builtAt`'s time and the start of `sha256`. */
export function catalogVersion(builtAt: Date, sha256: string): string {
  return `${builtAt.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/[-:]/g, "")}-${sha256.slice(0, 12)}`;
}

/** The manifest of `code`, a catalog script built at `builtAt` for `environment` from `commit`, holding `sites` sites: the exact text that is signed. */
export function catalogManifest(code: Buffer, options: { builtAt: Date; environment: string; sites: number; commit?: string | null }): string {
  const sha256 = createHash("sha256").update(code).digest("hex");
  const manifest: CatalogManifest = {
    format: CATALOG_FORMAT,
    version: catalogVersion(options.builtAt, sha256),
    environment: options.environment,
    builtAt: options.builtAt.toISOString().replace(/\.\d{3}Z$/, "Z"),
    sha256,
    size: code.length,
    sites: options.sites,
    ...(options.commit ? { commit: options.commit } : {}),
  };
  return JSON.stringify(manifest);
}

/** Why a catalog was refused: its signature, its manifest, or its script don't check out. */
export class CatalogRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CatalogRefused";
  }
}

/** `text` read as a manifest, every field of the shape it must have, or why not. */
export function parseManifest(text: string): CatalogManifest {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new CatalogRefused("The catalog's manifest isn't JSON");
  }
  const m = (value ?? {}) as Record<string, unknown>;
  const whole = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (!whole(m.format)) throw new CatalogRefused("The catalog's manifest names no format");
  if (typeof m.version !== "string" || !CATALOG_VERSION.test(m.version)) throw new CatalogRefused("The catalog's manifest has no version of the right shape");
  if (typeof m.environment !== "string" || !m.environment) throw new CatalogRefused("The catalog's manifest names no environment");
  if (typeof m.builtAt !== "string" || Number.isNaN(Date.parse(m.builtAt))) throw new CatalogRefused("The catalog's manifest has no build time");
  if (typeof m.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(m.sha256)) throw new CatalogRefused("The catalog's manifest has no SHA-256");
  if (!whole(m.size) || !whole(m.sites)) throw new CatalogRefused("The catalog's manifest has no size or count of sites");
  if (m.commit !== undefined && (typeof m.commit !== "string" || !/^[0-9a-f]{40}$/.test(m.commit))) throw new CatalogRefused("The catalog's manifest names a commit that isn't one");
  const commit = typeof m.commit === "string" ? { commit: m.commit } : {};
  return { format: m.format as number, version: m.version, environment: m.environment, builtAt: m.builtAt, sha256: m.sha256, size: m.size as number, sites: m.sites as number, ...commit };
}

/**
 * Whether `signature` (base64, DER: KMS's ECDSA_SHA_256) of `text` verifies against `publicKey`
 * (base64 DER, SubjectPublicKeyInfo: the KMS key's GetPublicKey), the environment's key: what a
 * catalog's manifest and an update's statement (updateSignature.ts) are checked with.
 */
export function signedBy(text: string, signature: string, publicKey: string): boolean {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, "base64"), format: "der", type: "spki" });
    return verify("sha256", Buffer.from(text, "utf8"), { key, dsaEncoding: "der" }, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

/**
 * The manifest `text`, once its `signature` is checked against `publicKey` (signedBy), and it is a
 * catalog this app takes: its own format, for `environment`. Throws CatalogRefused otherwise.
 */
export function verifiedManifest(text: string, signature: string, publicKey: string, environment: string): CatalogManifest {
  if (!signedBy(text, signature, publicKey)) throw new CatalogRefused("The catalog's signature doesn't verify");
  const manifest = parseManifest(text);
  if (manifest.format !== CATALOG_FORMAT) throw new CatalogRefused(`The catalog is of format ${manifest.format}, and this app takes format ${CATALOG_FORMAT}: update the app`);
  if (manifest.environment !== environment) throw new CatalogRefused(`The catalog is ${manifest.environment}'s, not ${environment}'s`);
  return manifest;
}

/** Throws CatalogRefused unless `code` is the script `manifest` describes: its size and SHA-256. */
export function checkScript(manifest: CatalogManifest, code: Buffer): void {
  if (code.length !== manifest.size) throw new CatalogRefused(`The catalog's script is ${code.length} bytes, not the ${manifest.size} its manifest says`);
  if (createHash("sha256").update(code).digest("hex") !== manifest.sha256) throw new CatalogRefused("The catalog's script isn't the one its manifest signs");
}

/**
 * The registry a sites bundle exports (`code`: a catalog's script, or a checkout's dist/sites.js,
 * which is the same bundle), run as a CommonJS module: its own copy of what it bundles, with
 * `require` only for Electron and Node's own modules. `what` names it, and `fix` says what to do,
 * in the error for one that isn't a registry. Only for a catalog whose signature and script were
 * checked, or code this user built (siteBundles.ts).
 */
export function registryOf(code: string, what: string, fix?: string): SiteRegistry {
  const module = { exports: {} as Partial<SiteRegistry> };
  new Function("module", "exports", "require", code)(module, module.exports, require);
  const { siteFiles, siteFamilies } = module.exports;
  if (!Array.isArray(siteFiles) || !siteFamilies) throw new Error(`${what} isn't a site registry${fix ? `: ${fix}` : ""}`);
  return { siteFiles, siteFamilies };
}

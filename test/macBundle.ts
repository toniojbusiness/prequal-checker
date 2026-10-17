// A small Mac app bundle made for a test, as a release's app is (ad-hoc signed, its zip
// electron-builder's shape), and a release's signature of its zip with a made-up environment key:
// what test/macUpdates.test.ts and test/updates.e2e.ts install updates from.
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, type KeyObject, sign } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { signedStatement, updateStatement } from "../src/main/updateSignature";

/** A made-up environment key: KMS's ECDSA P-256, its public key as config/backend.json has it. */
export function environmentKey(): { privateKey: KeyObject; publicKey: string } {
  const keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return { privateKey: keys.privateKey, publicKey: keys.publicKey.export({ format: "der", type: "spki" }).toString("base64") };
}

/** `text` signed with `key`, as KMS's ECDSA_SHA_256 signs it: base64 DER. */
export function signWith(text: string, key: KeyObject): string {
  return sign("sha256", Buffer.from(text), { key, dsaEncoding: "der" }).toString("base64");
}

export const sha512 = (bytes: Buffer) => createHash("sha512").update(bytes).digest("base64");

/**
 * An app bundle `id` at `version` in `at`, OneProfile.app, ad-hoc signed as electron-builder signs a
 * release's: its executable writes its version and arguments to opened.txt beside the bundle.
 * `note` is a file of its resources, to make two bundles of one version differ.
 */
export function bundle(at: string, version: string, id = "com.oneprofile.app", note = ""): string {
  const app = path.join(at, "OneProfile.app");
  mkdirSync(path.join(app, "Contents", "MacOS"), { recursive: true });
  mkdirSync(path.join(app, "Contents", "Resources"), { recursive: true });
  writeFileSync(path.join(app, "Contents", "Resources", "note.txt"), note);
  writeFileSync(
    path.join(app, "Contents", "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleShortVersionString</key><string>${version}</string><key>CFBundleExecutable</key><string>OneProfile</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>\n`,
  );
  const executable = path.join(app, "Contents", "MacOS", "OneProfile");
  writeFileSync(executable, `#!/bin/sh\necho "${version} $*" > "$(dirname "$0")/../../../opened.txt"\n`);
  chmodSync(executable, 0o755);
  execFileSync("/usr/bin/codesign", ["--force", "--sign", "-", app], { stdio: "ignore" });
  return app;
}

/** `app` zipped into `zip` as electron-builder's mac zip is (the bundle at its top): its bytes. */
export function zipOf(app: string, zip: string): Buffer {
  execFileSync("/usr/bin/ditto", ["-c", "-k", "--keepParent", app, zip]);
  return readFileSync(zip);
}

/** The release's signature of `bytes`, published as `file`, `version` of `environment`'s Mac release, as scripts/release.mjs writes it. */
export function releaseSignature(bytes: Buffer, file: string, version: string, environment: string, key: KeyObject): string {
  const statement = updateStatement({ environment, platform: "mac", version, file, size: bytes.length, sha512: sha512(bytes) });
  return signedStatement(statement, signWith(statement, key));
}

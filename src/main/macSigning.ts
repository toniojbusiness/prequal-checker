/**
 * OneProfile's own signing identity on the Mac (docs/deployment.md, "The Mac's signing identity"):
 * a self-signed code-signing certificate, made once, whose private key only the release workflow
 * holds. It isn't Apple's (no Developer ID), so Gatekeeper warns of a download as before; what it
 * gives is a signature only OneProfile's releases carry, which the self-update checks (macUpdates.ts)
 * and the Keychain helper requires of the app that runs it (keychain.ts).
 *
 * macOS lets a program read a keychain item without asking by the program's cdhash where it has no
 * Apple-issued Team ID, as this certificate has none, so every new build of the app itself would be
 * asked again. The key is read by OneProfile Keychain instead (build/mac/keychain/keychain.c), built
 * once and never changed: the same cdhash in every release, which scripts/release.mjs checks
 * against KEYCHAIN_HELPER_CDHASHES before it publishes one.
 */

/** The certificate's SHA-1 (of its DER), as a code requirement names it. */
export const MAC_SIGNER = "9fa2cd7fb9089190ab6376b3f7f61972226313b3";

/** What every release's app satisfies: OneProfile's bundle id, signed with that certificate. */
export const APP_REQUIREMENT = `identifier "com.oneprofile.app" and certificate leaf = H"${MAC_SIGNER}"`;

/** The Keychain helper, in the app's Contents/Helpers/ (package.json's build.mac.extraFiles), and its signature's identifier. */
export const KEYCHAIN_HELPER = "OneProfile Keychain";
export const KEYCHAIN_HELPER_ID = "com.oneprofile.keychain";

/** The helper's cdhash in each architecture, the same in every release: what macOS knows it by. */
export const KEYCHAIN_HELPER_CDHASHES = {
  arm64: "bbada6c66b88c2e6d61ee0251a39be27a6aaedad",
  x86_64: "5c9e7076dd4231e2086e6d2ef901e1a2e963df72",
} as const;

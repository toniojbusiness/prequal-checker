// OneProfile Keychain: the one program that reads the key OneProfile's saved data is encrypted
// with on a Mac, the generic password "prequal-checker Safe Storage" (account "prequal-checker
// Key") in the user's keychain, which Electron's safeStorage made and read in versions up to
// 1.2.9 (src/main/keychain.ts, docs/deployment.md, "The Mac's signing identity").
//
// macOS lets a program read a keychain item without asking only where the program is on the
// item's list, and, for a program with no Apple-issued Team ID, it knows the program by its
// cdhash, which every build of OneProfile changes: so Always Allow lasted until the next update.
// This program is built once and committed, signed with OneProfile's identity and never changed,
// so its cdhash is the same in every release (scripts/release.mjs checks it) and one Always
// Allow lasts through every update. Changing a byte of it, its signature's identifier or its
// options asks every user once more.
//
//   OneProfile Keychain get [--no-prompt]
//
// Prints the key (the item's password, as stored) and exits 0, making the item with a random
// key (16 bytes, base64, as Chromium makes it) where there is none. With --no-prompt, macOS is
// never let ask: where it would, exit 4, so the app can say what is coming before it asks again
// without --no-prompt. Exits 3 for a caller that isn't OneProfile signed with the same certificate
// as this program (its parent process, checked by its code signature), 5 where the user denied
// it or cancelled, 6 for any other keychain error (its OSStatus on stderr), 2 for a wrong usage.
//
// Built with build.sh, hardened (--options runtime) so no library can be loaded into it.

#include <CommonCrypto/CommonDigest.h>
#include <Security/Security.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

#define SERVICE "prequal-checker Safe Storage"
#define ACCOUNT "prequal-checker Key"
#define APP_IDENTIFIER "com.oneprofile.app"

enum { DONE = 0, USAGE = 2, REFUSED = 3, WOULD_ASK = 4, DENIED = 5, FAILED = 6 };

// With interaction off, a read macOS would have asked for fails with errSecInteractionNotAllowed,
// errSecAuthFailed or errSecUserCanceled (which of them depends on the item's ACL); with it on,
// Deny and Cancel say errSecAuthFailed or errSecUserCanceled.
static int refusal(OSStatus status, int prompt) {
  if (!prompt && (status == errSecInteractionNotAllowed || status == errSecAuthFailed || status == errSecUserCanceled)) return WOULD_ASK;
  if (prompt && (status == errSecAuthFailed || status == errSecUserCanceled)) return DENIED;
  fprintf(stderr, "keychain error %d\n", (int)status);
  return FAILED;
}

// Whether the process that ran this one is OneProfile signed with this program's own certificate:
// "identifier com.oneprofile.app and certificate leaf = H<SHA-1 of this program's leaf>".
static int calledByOneProfile(void) {
  int ok = 0;
  SecCodeRef self = NULL, parent = NULL;
  SecStaticCodeRef selfStatic = NULL;
  CFDictionaryRef info = NULL, attributes = NULL;
  CFNumberRef pid = NULL;
  CFStringRef text = NULL;
  SecRequirementRef requirement = NULL;
  if (SecCodeCopySelf(kSecCSDefaultFlags, &self) || SecCodeCopyStaticCode(self, kSecCSDefaultFlags, &selfStatic)) goto done;
  if (SecCodeCopySigningInformation(selfStatic, kSecCSSigningInformation, &info)) goto done;
  CFArrayRef certificates = CFDictionaryGetValue(info, kSecCodeInfoCertificates);
  if (!certificates || CFArrayGetCount(certificates) < 1) goto done;
  CFDataRef leaf = SecCertificateCopyData((SecCertificateRef)CFArrayGetValueAtIndex(certificates, 0));
  unsigned char sha1[CC_SHA1_DIGEST_LENGTH];
  CC_SHA1(CFDataGetBytePtr(leaf), (CC_LONG)CFDataGetLength(leaf), sha1);
  CFRelease(leaf);
  char hex[2 * CC_SHA1_DIGEST_LENGTH + 1];
  for (int i = 0; i < CC_SHA1_DIGEST_LENGTH; i++) snprintf(hex + 2 * i, 3, "%02x", sha1[i]);
  text = CFStringCreateWithFormat(NULL, NULL, CFSTR("identifier \"%s\" and certificate leaf = H\"%s\""), APP_IDENTIFIER, hex);
  if (SecRequirementCreateWithString(text, kSecCSDefaultFlags, &requirement)) goto done;
  int parentPid = getppid();
  pid = CFNumberCreate(NULL, kCFNumberIntType, &parentPid);
  const void *keys[] = {kSecGuestAttributePid};
  const void *values[] = {pid};
  attributes = CFDictionaryCreate(NULL, keys, values, 1, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
  if (SecCodeCopyGuestWithAttributes(NULL, attributes, kSecCSDefaultFlags, &parent)) goto done;
  ok = SecCodeCheckValidity(parent, kSecCSDefaultFlags, requirement) == errSecSuccess;
done:
  if (requirement) CFRelease(requirement);
  if (text) CFRelease(text);
  if (attributes) CFRelease(attributes);
  if (pid) CFRelease(pid);
  if (parent) CFRelease(parent);
  if (info) CFRelease(info);
  if (selfStatic) CFRelease(selfStatic);
  if (self) CFRelease(self);
  return ok;
}

// 16 random bytes in base64: Chromium's AddRandomPasswordToKeychain.
static CFDataRef randomKey(void) {
  static const char alphabet[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  unsigned char bytes[18] = {0};
  if (SecRandomCopyBytes(kSecRandomDefault, 16, bytes)) return NULL;
  char text[24];
  for (int i = 0, o = 0; i < 18; i += 3, o += 4) {
    unsigned int n = (unsigned)bytes[i] << 16 | (unsigned)bytes[i + 1] << 8 | bytes[i + 2];
    text[o] = alphabet[n >> 18 & 63];
    text[o + 1] = alphabet[n >> 12 & 63];
    text[o + 2] = alphabet[n >> 6 & 63];
    text[o + 3] = alphabet[n & 63];
  }
  text[22] = text[23] = '=';
  return CFDataCreate(NULL, (const UInt8 *)text, sizeof text);
}

int main(int argc, char **argv) {
  if (argc < 2 || strcmp(argv[1], "get") != 0 || argc > 3 || (argc == 3 && strcmp(argv[2], "--no-prompt") != 0)) {
    fprintf(stderr, "usage: %s get [--no-prompt]\n", argv[0]);
    return USAGE;
  }
  int prompt = argc == 2;
  if (!calledByOneProfile()) {
    fprintf(stderr, "only OneProfile may ask for its key\n");
    return REFUSED;
  }
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
  // The legacy keychain's own switch: the one SecItem's file-based keychain reads honour.
  if (!prompt) SecKeychainSetUserInteractionAllowed(false);
#pragma clang diagnostic pop
  const void *keys[] = {kSecClass, kSecAttrService, kSecAttrAccount, kSecReturnData, kSecMatchLimit};
  const void *values[] = {kSecClassGenericPassword, CFSTR(SERVICE), CFSTR(ACCOUNT), kCFBooleanTrue, kSecMatchLimitOne};
  CFDictionaryRef query = CFDictionaryCreate(NULL, keys, values, 5, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
  CFTypeRef found = NULL;
  OSStatus status = SecItemCopyMatching(query, &found);
  CFRelease(query);
  CFDataRef key = NULL;
  if (status == errSecSuccess && found && CFGetTypeID(found) == CFDataGetTypeID()) {
    key = (CFDataRef)found;
  } else if (status == errSecItemNotFound) {
    // None yet (a new install): made as Chromium makes it, never in place of one there is.
    key = randomKey();
    if (!key) return refusal(errSecAllocate, prompt);
    const void *addKeys[] = {kSecClass, kSecAttrService, kSecAttrAccount, kSecValueData};
    const void *addValues[] = {kSecClassGenericPassword, CFSTR(SERVICE), CFSTR(ACCOUNT), key};
    CFDictionaryRef add = CFDictionaryCreate(NULL, addKeys, addValues, 4, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
    status = SecItemAdd(add, NULL);
    CFRelease(add);
    if (status != errSecSuccess) return refusal(status, prompt);
  } else {
    if (found) CFRelease(found);
    return refusal(status == errSecSuccess ? errSecDecode : status, prompt);
  }
  fwrite(CFDataGetBytePtr(key), 1, (size_t)CFDataGetLength(key), stdout);
  CFRelease(key);
  return fflush(stdout) == 0 ? DONE : FAILED;
}

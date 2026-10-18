#!/bin/sh
# Builds keychain.c into build/mac/OneProfile Keychain (Apple Silicon and Intel) and signs it with
# OneProfile's identity, hardened: run once, and only again for a new identity or a change that is
# worth asking every user once more (keychain.c, docs/deployment.md, "The Mac's signing identity").
# Then commit the binary and put its new cdhash, which this prints, in src/main/macSigning.ts.
#
#   build/mac/keychain/build.sh <SHA-1 of OneProfile's signing certificate>
#
# The identity must be in a keychain on the search list (codesign finds no identity elsewhere).
set -eu
cd "$(dirname "$0")"
identity=${1:?"usage: $0 <SHA-1 of OneProfile's signing certificate>"}
out="../OneProfile Keychain"
clang -O2 -Wall -Wextra -Werror -arch arm64 -arch x86_64 -mmacosx-version-min=13.0 -framework Security -framework CoreFoundation -o "$out" keychain.c
codesign --force --sign "$identity" --identifier com.oneprofile.keychain --options runtime --timestamp=none "$out"
codesign --verify --strict "$out"
for arch in arm64 x86_64; do echo "$arch $(codesign --display --arch "$arch" --verbose=3 "$out" 2>&1 | grep '^CDHash=')"; done

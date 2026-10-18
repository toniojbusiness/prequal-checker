// The pairing's QR code (src/main/phone/qr.ts), against a reference encoder's (test/qr-vectors.json):
// the same modules for every mask, at version 1, at the phone app's address's version 4, and at a
// version past 6 that has version information and blocks of two lengths; the mask it picks one of
// those; and the SVG path the Phone card draws, with its quiet zone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { qrCode, qrPath } from "../src/main/phone/qr";
import vectors from "./qr-vectors.json";

test("each mask comes to the reference encoder's modules, at versions 1, 4 and 9", () => {
  for (const { text, mask, version, rows } of vectors.codes) {
    const code = qrCode(text, mask);
    assert.equal(code.version, version, `${text}: version`);
    assert.deepEqual(code.modules.map((row) => row.map((dark) => (dark ? "1" : "0")).join("")), rows, `${text.slice(0, 20)}..., mask ${mask}`);
  }
});

test("the best mask is one of the eight, and the same text makes the same code", () => {
  const text = "https://ds8hgu56nq2pu.cloudfront.net/phone/#pair=K7QM3XRD";
  const code = qrCode(text);
  assert.ok(code.mask >= 0 && code.mask <= 7);
  assert.deepEqual(qrCode(text), code);
  assert.throws(() => qrCode("x".repeat(400)), /Too long/);
});

test("its path draws each dark module once, within a 4-module quiet zone", () => {
  const code = qrCode("K7QM-3XRD");
  const { path, size } = qrPath(code);
  assert.equal(size, 21 + 8);
  let dark = 0;
  for (const [, x, y, run] of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    assert.ok(Number(x) >= 4 && Number(y) >= 4 && Number(x) + Number(run) <= 25 && Number(y) < 25);
    dark += Number(run);
  }
  assert.equal(dark, code.modules.flat().filter(Boolean).length);
});

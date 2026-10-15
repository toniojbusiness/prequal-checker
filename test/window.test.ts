// Which page the sidebar's window may show (window.ts onPage): its own file alone, however it is
// spelled, and never another page, a file beside it, or the same path on another scheme or host.
import assert from "node:assert/strict";
import { test } from "node:test";
import { onPage } from "../src/main/window";

const PAGE = "file:///Applications/OneProfile.app/Contents/Resources/app.asar/dist/renderer/index.html";

test("the window's own page is its page, with any query or fragment, and spelled any way", () => {
  assert.ok(onPage(PAGE, PAGE));
  assert.ok(onPage(`${PAGE}#find`, PAGE));
  assert.ok(onPage(`${PAGE}?reload=1`, PAGE));
  const spaced = "file:///Users/sam/My%20Apps/OneProfile/renderer/index.html";
  assert.ok(onPage("file:///Users/sam/My%20Apps/OneProfile/renderer/./index.html", spaced));
  assert.ok(onPage("file:///Users/sam/My%20Apps/OneProfile/renderer/index%2Ehtml", spaced));
});

test("any other page is not: another file, a site, a data page, or the same path elsewhere", () => {
  for (const url of [
    "file:///Applications/OneProfile.app/Contents/Resources/app.asar/dist/renderer/evil.html",
    "file:///Users/sam/Downloads/index.html",
    "file:///Applications/OneProfile.app/Contents/Resources/app.asar/dist/renderer/index.html/../../../../../../Users/sam/evil.html",
    "https://example.com/Applications/OneProfile.app/Contents/Resources/app.asar/dist/renderer/index.html",
    "file://example.com/Applications/OneProfile.app/Contents/Resources/app.asar/dist/renderer/index.html",
    "data:text/html,<script>window.api</script>",
    "about:blank",
    "not a url",
    "",
  ]) {
    assert.equal(onPage(url, PAGE), false, url);
  }
});

test("on Windows a path's case doesn't matter, as the file system's doesn't", () => {
  const page = "file:///C:/Users/Sam/AppData/Local/Programs/OneProfile/resources/app.asar/dist/renderer/index.html";
  assert.ok(onPage("file:///c:/users/sam/AppData/Local/Programs/OneProfile/resources/app.asar/dist/renderer/INDEX.html", page, "win32"));
  assert.equal(onPage("file:///C:/Users/Sam/Downloads/index.html", page, "win32"), false);
  assert.equal(onPage("file:///c:/users/sam/AppData/Local/Programs/OneProfile/resources/app.asar/dist/renderer/INDEX.html", page, "darwin"), false);
});

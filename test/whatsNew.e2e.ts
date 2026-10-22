// The real app, signed in to a stand-in backend (fakeCognito.ts), as it starts after an update:
// What's new shows the new version's notes once, over the app, and never on a fresh install; the
// sidebar's footer shows them again on request.
import { app } from "electron";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { keepInBackground } from "../src/main/background";
import { RELEASE_NOTES } from "../src/main/releaseNotes";
import { SEEN_FILE } from "../src/main/whatsNew";
import { App, buildApp, click, type Page, shots, SIGNED_IN, signIn, sleep, userDataIn } from "./appDriver";
import { check, finish } from "./e2eChecks";
import { FakeCognito, TERMS_VERSION } from "./fakeCognito";

keepInBackground();

const USER = { email: "sam@example.com", password: "Correct-Horse-9-Battery" };
const [NEWEST, BEFORE] = RELEASE_NOTES as [(typeof RELEASE_NOTES)[number], (typeof RELEASE_NOTES)[number]];
const OPEN = `document.getElementById("whats-new")?.open === true`;

app.on("window-all-closed", () => {});

/** What's new as it shows: open, in the window's middle, with what it says. */
async function shown(page: Page, where: string): Promise<string> {
  await page.until(OPEN, `${where}: What's new`);
  const seen = await page.js<{ covers: boolean; text: string }>(`(() => {
    const screen = document.getElementById("whats-new");
    return { covers: screen.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)), text: screen.innerText };
  })()`);
  assert.ok(seen.covers, `${where}: something covers What's new`);
  assert.match(seen.text, /What's new/, where);
  return seen.text;
}

/** That the signed-in app shows, and What's new doesn't, a while after. */
async function notShown(page: Page, where: string): Promise<void> {
  await page.until(SIGNED_IN, `${where}: the signed-in app`);
  await sleep(1500);
  assert.equal(await page.js<boolean>(OPEN), false, `${where}: What's new showed`);
}

void app.whenReady().then(async () => {
  const fake = new FakeCognito();
  await fake.start();
  fake.addUser(USER.email, USER.password).termsAccepted = TERMS_VERSION;
  const dir = mkdtempSync(path.join(tmpdir(), "prequal-whats-new-"));
  const home = path.join(dir, "home");
  const built = path.join(dir, "app");
  const seenFile = path.join(userDataIn(home), SEEN_FILE);
  mkdirSync(home, { recursive: true });
  if (shots) mkdirSync(shots, { recursive: true });
  let open: App | null = null;
  const quit = async () => {
    await open?.quit();
    open = null;
  };
  const launch = async () => {
    await quit();
    return (open = await App.launch(built, home));
  };
  try {
    await check(`builds the app as ${NEWEST.version}, the newest version with notes`, async () => {
      await buildApp(built, fake.url);
      const manifest = path.join(built, "package.json");
      writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), version: NEWEST.version }));
    }, 240_000);

    await check("a fresh install shows nothing, and its footer shows the notes on request", async () => {
      const { page } = await launch();
      await signIn(page, USER);
      await notShown(page, "a fresh install");
      assert.equal(JSON.parse(readFileSync(seenFile, "utf8")).version, NEWEST.version, "the version kept");
      const footer = await page.js<string>(`document.getElementById("about").innerText`);
      assert.match(footer, new RegExp(`OneProfile ${NEWEST.version.replace(/\./g, "\\.")}`));
      await page.js(`document.querySelector(".sidebar").scrollTop = 1e6`);
      await page.shot("whats-new-about");
      await click(page, "What's new");
      const text = await shown(page, "from the footer");
      for (const note of NEWEST.notes) assert.ok(text.includes(note), `the note "${note}"`);
      await page.shot("whats-new-footer");
      await click(page, "Got it");
      await page.until(`!(${OPEN})`, "What's new closed");
    });

    await check("updated from a version before What's new, it shows the newest versions' notes once", async () => {
      await quit();
      rmSync(seenFile);
      const { page } = await launch();
      const text = await shown(page, "after the update");
      assert.match(text, new RegExp(`OneProfile ${NEWEST.version.replace(/\./g, "\\.")}`, "i"));
      for (const note of NEWEST.notes) assert.ok(text.includes(note), `the note "${note}"`);
      assert.ok(text.indexOf(`\n${NEWEST.version}\n`) < text.indexOf(`\n${BEFORE.version}\n`), "under each version, newest first");
      assert.equal(await page.js<boolean>(SIGNED_IN), true, "over the signed-in app");
      await page.shot("whats-new-updated");
      // Escape closes it, as Got it does.
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await page.until(`!(${OPEN})`, "What's new closed by Escape");
      await notShown(await launch().then((a) => a.page), "the next start");
    });

    await check("updated from an older version that showed its notes, it shows each version's since", async () => {
      await quit();
      writeFileSync(seenFile, JSON.stringify({ version: "1.2.8" }));
      const { page } = await launch();
      const text = await shown(page, "after skipping versions");
      assert.ok(text.includes(`\n${NEWEST.version}\n`) && text.includes(`\n${BEFORE.version}\n`), "a section for each");
      await page.shot("whats-new-several");
      await click(page, "Got it");
      await notShown(await launch().then((a) => a.page), "the next start");
    });

    await check("in a window shorter than Version history, it opens at its top, its title in view", async () => {
      const { page } = await launch();
      await page.until(SIGNED_IN, "the signed-in app");
      await page.send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 560, deviceScaleFactor: 0, mobile: false });
      const top = async (where: string) => {
        const seen = await page.js<{ scrolled: number; title: number; taller: boolean; focused: string }>(`(() => {
          const screen = document.getElementById("whats-new");
          return { scrolled: screen.scrollTop, title: screen.querySelector("h2").getBoundingClientRect().top, taller: screen.scrollHeight > screen.clientHeight, focused: document.activeElement.textContent };
        })()`);
        assert.ok(seen.taller, `${where}: taller than the window, as the check needs`);
        assert.equal(seen.scrolled, 0, `${where}: opened scrolled down`);
        assert.ok(seen.title >= 0, `${where}: its title is above the window (${seen.title}px)`);
        return seen.focused;
      };
      await page.js(`document.querySelector(".sidebar").scrollTop = 1e6`);
      await click(page, "Version history");
      await page.until(OPEN, "Version history from the footer");
      assert.equal(await top("from the footer"), "Close", "Close has the keyboard");
      await page.shot("version-history-short");
      await click(page, "Close");
      await page.until(`!(${OPEN})`, "Version history closed");
      await click(page, "What's new");
      await page.until(OPEN, "What's new from the footer");
      await page.js(`document.getElementById("whats-new").scrollTop = 1e6`);
      await click(page, "See all updates");
      await page.until(`document.getElementById("whats-new").innerText.includes("Version history")`, "Version history from See all updates");
      await top("from See all updates");
      await click(page, "Close");
      await page.send("Emulation.clearDeviceMetricsOverride");
    });
  } finally {
    await quit().catch(() => undefined);
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  }
  finish();
});

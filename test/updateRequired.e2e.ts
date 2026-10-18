// The real app, signed in to a stand-in backend (fakeCognito.ts) that no longer serves its version:
// GET /health names a minimum above it and every other route answers 426 update_required. Whatever
// the account gate would show (the app on an answer kept for the day, Checking, Can't check your
// account, the plan choice, paying), Update required covers the window, so Update now is always
// within reach. Before 1.2.9 the screen started only once the gate opened, and a shut gate hid it.
import { app } from "electron";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { keepInBackground } from "../src/main/background";
import { App, buildApp, click, type Page, shots, SIGNED_IN, signIn, userDataIn } from "./appDriver";
import { check, finish } from "./e2eChecks";
import { FakeCognito, TRIAL_ACCOUNT, TERMS_VERSION } from "./fakeCognito";

keepInBackground();

const MAIN = { email: "sam@example.com", password: "Correct-Horse-9-Battery" };
const ENDED = { email: "pat@example.com", password: "Third-Horse-5-Battery" };
const VERSION = "1.2.5";
const MINIMUM = "1.2.7";

app.on("window-all-closed", () => {});

/** That Update required covers the window, naming both versions: what is in the window's middle is its dialog. */
async function updateRequired(page: Page, where: string): Promise<void> {
  await page.until(`document.getElementById("update-screen")?.open`, `${where}: the Update required screen`);
  const shown = await page.js<{ covers: boolean; text: string }>(`(() => {
    const screen = document.getElementById("update-screen");
    return { covers: screen.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)), text: screen.innerText };
  })()`);
  assert.ok(shown.covers, `${where}: something covers the Update required screen`);
  assert.match(shown.text, /Update required/, where);
  assert.match(shown.text, /Update now/, where);
  assert.match(shown.text, new RegExp(`${VERSION}.*${MINIMUM} or later required`, "i"), where);
}

void app.whenReady().then(async () => {
  const fake = new FakeCognito();
  await fake.start();
  fake.addUser(MAIN.email, MAIN.password).termsAccepted = TERMS_VERSION;
  const ended = fake.addUser(ENDED.email, ENDED.password);
  ended.termsAccepted = TERMS_VERSION;
  ended.account = { ...TRIAL_ACCOUNT, state: "EXPIRED", access: { allowed: false, reason: "trial_ended" }, trial: { ...TRIAL_ACCOUNT.trial, signupsUsed: 30, signupsLeft: 0 } };
  const dir = mkdtempSync(path.join(tmpdir(), "prequal-update-required-"));
  const home = path.join(dir, "home");
  const built = path.join(dir, "app");
  const kept = path.join(userDataIn(home), "access-check.bin");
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
    await check(`builds the app as ${VERSION} against the stand-in backend`, async () => {
      await buildApp(built, fake.url);
      const manifest = path.join(built, "package.json");
      writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), version: VERSION }));
    }, 240_000);

    await check("opened on an answer kept for the day, it shows Update required", async () => {
      const { page } = await launch();
      await signIn(page, MAIN);
      await page.until(SIGNED_IN, "the signed-in app");
      assert.ok(existsSync(kept), "the backend's answer kept for the day");
      fake.minimumVersion = MINIMUM;
      await updateRequired((await launch()).page, "opened on the answer kept");
    });

    await check("opened with no answer kept, the account gate shut, it shows Update required", async () => {
      await quit();
      rmSync(kept, { force: true });
      const { page } = await launch();
      await updateRequired(page, "opened with no answer kept");
      await page.shot("update-required-gate-shut");
    });

    await check("open when the minimum is raised, it shows Update required at the backend's next answer", async () => {
      fake.minimumVersion = null;
      const { page } = await launch();
      await page.until(SIGNED_IN, "the signed-in app");
      fake.minimumVersion = MINIMUM;
      await page.js(`window.api.checkGate()`);
      await updateRequired(page, "the minimum raised while open");
    });

    await check("an account whose trial is over, paying, gets Update required, and opened again shows it", async () => {
      fake.minimumVersion = null;
      const { page } = await launch();
      await click(page, "Sign out");
      await signIn(page, ENDED);
      await page.until(`document.body.innerText.includes("Choose a plan to go on")`, "the plan step");
      fake.minimumVersion = MINIMUM;
      await page.js(`document.querySelector("button.gate-plan").click()`);
      await updateRequired(page, "paying");
      await updateRequired((await launch()).page, "the trial over, opened again");
    });
  } finally {
    await quit().catch(() => undefined);
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  }
  finish();
});

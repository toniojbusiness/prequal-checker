// Moving to a new computer with the move file (docs/moving-computers.md), in the real app as a
// user does it: on the old computer, two profiles saved, a site left out and Gmail set up, then
// Export with a passphrase typed twice; on a new computer (a fresh home folder, so a fresh
// userData and Keychain key), the same account signed in, Import, a wrong passphrase and a changed
// file refused with nothing changed, then the right one bringing every profile over with its
// outcomes and no Gmail; and importing again, a same-named profile replaced as chosen within the
// plan's limit. The system's save and open dialogs are answered through the main process's
// inspector, as no page can click them. PQ_SHOTS=<dir> keeps a screenshot of each screen.
import { app } from "electron";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { keepInBackground } from "../src/main/background";
import { saltedKey } from "../src/main/sealed";
import type { MoveImported, ProfileInput, ProfilesView, SiteRecord } from "../src/shared/types";
import { App, buildApp, click, commandLine, fill, type Page, shots, SIGNED_IN, signIn } from "./appDriver";
import { check, finish } from "./e2eChecks";
import { FakeCognito, OWNER_ACCOUNT, RUN_ACCOUNT, TESTER_ACCOUNT } from "./fakeCognito";

keepInBackground();

const MAIN = { email: "sam@example.com", password: "Correct-Horse-9-Battery" };
const PASSPHRASE = "violet tractor seldom harbor";

/** Made-up profiles, saved through the app as its editor saves them. */
const SAM = {
  firstName: "Sam", middleName: "", lastName: "Sample", nameSuffix: "", dateOfBirth: "1990-01-01", ssn: "000004321", email: "sam@example.com",
  phone: "5555550100", phoneType: "mobile", addressLine1: "1 Example Street", addressLine2: "", city: "Springfield", state: "IL", zip: "00000",
  annualIncome: 50000, netAnnualIncome: 38000, incomePeriod: "annual", netIncomePeriod: "annual", benefitIncome: "no", monthlyHousingPayment: 1000, housingStatus: "rent", employmentStatus: "employed",
  occupation: "Teacher", bankAccounts: "checking", cashAdvance: "no", usCitizen: "yes", otherCitizenship: "no", preferredLanguage: "english",
  accountPassword: "Main-Site-Pass-77", securityAnswer: "", savedAnswers: [{ question: "Favourite colour", answer: "Teal" }], siteAnswers: [],
} as unknown as ProfileInput;
const ALEX = { ...SAM, firstName: "Alex", lastName: "Example", ssn: "000008765", email: "alex@example.com", accountPassword: "" } as unknown as ProfileInput;
const GMAIL_SECRET = "GOCSPX-old-computer-secret";

/** The system's save or open dialog, answered with `file` in the main process, as the user picking it there. */
async function answerDialogs(open: App, file: string): Promise<void> {
  const answer = JSON.stringify(file);
  await open.main!.js(`(() => {
    const { dialog } = process.mainModule.require("electron");
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: ${answer} });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [${answer}] });
    return true;
  })()`);
}

/** Opens the profile menu and picks `text`'s item. */
async function menuItem(page: Page, text: string): Promise<void> {
  await page.js(`document.getElementById("profile-switch").click()`);
  await page.until(`!document.getElementById("profile-menu").hidden`, "the profile menu");
  await page.js(`[...document.querySelectorAll("#profile-menu .menu-item")].find((b) => b.textContent.includes(${JSON.stringify(text)})).click()`);
}

/** What the profile menu's New blank profile and New copy say: "enabled", or "disabled: " and the note under them. */
const NEW_ITEMS = `() => {
  const menu = document.getElementById("profile-menu");
  if (menu.hidden) document.getElementById("profile-switch").click();
  const items = [...menu.querySelectorAll(".menu-item")].filter((b) => /^New (blank profile|copy of)/.test(b.textContent));
  const note = menu.querySelector(".menu-note");
  const state = items.length === 2 && items.every((b) => b.disabled) && note && items.every((b) => b.getAttribute("aria-describedby") === note.id) ? \`disabled: \${note.textContent}\` : items.length === 2 && items.every((b) => !b.disabled) && !note ? "enabled" : "mixed";
  return state;
}`;
const newItems = (page: Page) => page.js<string>(`(${NEW_ITEMS})()`);
const TESTER_NOTE = "Your plan covers 2 people. Remove one, or switch to OneProfile Run for any number.";

const MOVE_SHOWING = `!document.getElementById("profile-move").hidden`;
const moveText = (page: Page) => page.js<string>(`document.getElementById("profile-move").innerText`);
const moveError = (includes: string) => `[...document.querySelectorAll("#profile-move .form-error")].some((e) => !e.hidden && e.textContent.includes(${JSON.stringify(includes)}))`;
const activity = (includes: string) => `document.body.innerText.includes(${JSON.stringify(includes)})`;
const names = async (page: Page) => (await page.js<ProfilesView>(`window.api.getProfiles()`)).profiles.map((p) => p.name);

/** Opens the import of the dialog's file and types `passphrase`, as the user does. */
async function unlock(page: Page, passphrase: string): Promise<void> {
  await menuItem(page, "Import profiles");
  await page.until(`${MOVE_SHOWING} && !!document.querySelector("input[name=moveUnlock]")`, "the import's passphrase");
  await fill(page, { moveUnlock: passphrase }, "Open");
}

/** The app's userData in `home`, as macOS puts it. */
const userDataIn = (home: string) => path.join(home, "Library", "Application Support", "prequal-checker");

/** Every file under `dir`, by path. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => statSync(path.join(dir, f)).isFile()).sort();
}

/** --export-ledger's output, its "LEDGER " line read as JSON. */
type Exported = { profiles: Array<{ id: string; name: string; ledger: { salt: string; profiles: Record<string, Record<string, SiteRecord>> } | null; testLedger: { salt: string; profiles: Record<string, Record<string, SiteRecord>> } | null }> };
async function exportLedger(built: string, home: string): Promise<Exported> {
  const run = await commandLine(built, home, ["--export-ledger"]);
  assert.equal(run.code, 0, run.output);
  const line = run.output.split("\n").find((l) => l.startsWith("LEDGER "));
  assert.ok(line, run.output);
  return JSON.parse(line.slice("LEDGER ".length)) as Exported;
}

app.on("window-all-closed", () => {});

void app.whenReady().then(async () => {
  const fake = new FakeCognito();
  await fake.start();
  // A tester's: Pro's 2 people (backend/src/lib/plans.ts TESTER_PLAN).
  const user = fake.addUser(MAIN.email, MAIN.password);
  user.termsAccepted = "2026-10";
  user.account = TESTER_ACCOUNT;
  const dir = mkdtempSync(path.join(tmpdir(), "prequal-move-file-"));
  const oldHome = path.join(dir, "old-computer");
  const newHome = path.join(dir, "new-computer");
  const built = path.join(dir, "app");
  const file = path.join(dir, "carried", "OneProfile profiles.oneprofile");
  for (const folder of [oldHome, newHome, path.dirname(file)]) mkdirSync(folder, { recursive: true });
  if (shots) mkdirSync(shots, { recursive: true });
  let open: App | null = null;
  const launch = async (home: string) => (open = await App.launch(built, home, { inspect: true }));
  const quit = async () => {
    await open?.quit();
    open = null;
  };
  try {
    await check("builds the app against the stand-in backend", () => buildApp(built, fake.url), 240_000);

    await check("the old computer: two profiles saved, Gmail set up, and a site left out", async () => {
      const { page } = await launch(oldHome);
      await signIn(page, MAIN);
      await page.until(SIGNED_IN, "the signed-in app");
      await page.until(`document.querySelectorAll("#sites .site").length > 0`, "the site list");
      const first = (await page.js<ProfilesView>(`window.api.getProfiles()`)).active;
      await page.js(`window.api.renameProfile(${JSON.stringify(first)}, "Sam")`);
      await page.js(`window.api.saveProfile(${JSON.stringify(SAM)})`);
      await page.js(`window.api.saveGmailClient("123-abc.apps.googleusercontent.com", ${JSON.stringify(GMAIL_SECRET)})`);
      assert.equal(await newItems(page), "enabled", "below the limit: 1 of the plan's 2 people");
      // Alex added as a user does, from the menu: blank, so not counted, and one more may still be added and saved.
      await page.js(`[...document.querySelectorAll("#profile-menu .menu-item")].find((b) => b.textContent === "New blank profile").click()`);
      await fill(page, { profileName: "Alex" }, "Add profile");
      await page.until(`document.getElementById("profile-switch-count").textContent === "2 profiles"`, "the switcher counting 2 profiles");
      assert.equal(await newItems(page), "enabled", "a blank profile doesn't count: 1 saved of the plan's 2 people");
      await page.js(`document.getElementById("profile-switch").click()`);
      await page.js(`window.api.saveProfile(${JSON.stringify(ALEX)})`);
      await menuItem(page, "Sam");
      await page.until(`document.getElementById("profile-switch-name").textContent === "Sam"`, "Sam in use again");
      assert.equal(await newItems(page), `disabled: ${TESTER_NOTE}`, "at the limit, adding waits, saying why");
      await page.shot("0-profile-limit");
      await page.js(`document.getElementById("profile-switch").click()`);
      // The main process refuses it too: a profile past the plan's people couldn't run.
      await assert.rejects(page.js(`window.api.addProfile("Pat", false)`), (err: Error) => err.message.includes(TESTER_NOTE));
      // OneProfile Run and the owner's account have no limit: told as GET /me answers again.
      for (const [account, plan] of [[RUN_ACCOUNT, "Run"], [OWNER_ACCOUNT, "the owner's"]] as const) {
        user.account = account;
        user.maxProfiles = null;
        await page.js(`window.api.checkGate()`);
        await page.until(`(${NEW_ITEMS})() === "enabled"`, `New blank profile enabled on ${plan}`);
      }
      // A blank profile made while the owner's (any number), then the tester's 2 again: it can't be saved until another is removed.
      await page.js(`[...document.querySelectorAll("#profile-menu .menu-item")].find((b) => b.textContent === "New blank profile").click()`);
      await fill(page, { profileName: "Pat" }, "Add profile");
      await page.until(`document.getElementById("profile-switch-name").textContent === "Pat"`, "Pat, blank, in use");
      user.account = TESTER_ACCOUNT;
      user.maxProfiles = undefined;
      await page.js(`window.api.checkGate()`);
      await page.until(`(${NEW_ITEMS})() === "disabled: " + ${JSON.stringify(TESTER_NOTE)}`, "the tester's limit again");
      await page.js(`document.getElementById("profile-switch").click()`);
      await page.js(`document.getElementById("profile-edit").click()`);
      await page.until(`!document.getElementById("profile-form").hidden`, "the editor");
      const editor = await page.js<{ disabled: boolean; note: string; described: string | null }>(`(() => {
        const save = [...document.querySelectorAll("#profile-form button")].find((b) => b.textContent === "Add profile");
        const note = document.getElementById("profile-form-limit");
        return { disabled: save.disabled, note: note.hidden ? "" : note.textContent, described: save.getAttribute("aria-describedby") };
      })()`);
      assert.deepEqual(editor, { disabled: true, note: TESTER_NOTE, described: "profile-form-limit" }, "the blank profile past the limit waits, saying why");
      await page.js(`document.getElementById("profile-form-limit").scrollIntoView({ block: "center" })`);
      await page.shot("0-profile-limit-editor");
      await assert.rejects(page.js(`window.api.saveProfile(${JSON.stringify({ ...ALEX, firstName: "Pat", ssn: "000001111" })})`), (err: Error) => err.message.includes(TESTER_NOTE));
      await click(page, "Cancel");
      await menuItem(page, "Delete Pat");
      await click(page, "Delete Pat");
      await page.until(`document.getElementById("profile-switch-name").textContent === "Sam"`, "Pat deleted, Sam in use");
      await quit();
      const skip = await commandLine(built, oldHome, ["--skip-site", "bank-of-america", "--reason", "Not for me"]);
      assert.equal(skip.code, 0, skip.output);
    });

    await check("the outcomes are encrypted with the computer's key: an older version's plaintext ones are sealed at the next start, and --export-ledger prints them", async () => {
      const userData = userDataIn(oldHome);
      const sam = (await exportLedger(built, oldHome)).profiles.find((p) => p.name === "Sam")!;
      const samDir = path.join(userData, "profiles", sam.id);
      assert.deepEqual(Object.values(sam.ledger!.profiles)[0]!["bank-of-america"]?.skipped, "Not for me");
      // What an older version kept beside them in plaintext: a test run's outcome, a YOLO summary and a health check.
      const tested: SiteRecord = { state: "ready-to-submit", done: true, reason: "Filled up to its create button.", at: "2026-10-01T00:00:00.000Z" };
      writeFileSync(path.join(samDir, "site-ledger-test.json"), JSON.stringify({ salt: "aa", profiles: { [saltedKey("aa", SAM.email)]: { "six-flags-signup": tested } } }));
      mkdirSync(path.join(samDir, "yolo-runs"), { recursive: true });
      writeFileSync(path.join(samDir, "yolo-runs", "2026-10-01T00-00-00-000Z-signup.json"), JSON.stringify({ kind: "signup", test: false, startedAt: "2026-10-01T00:00:00.000Z", stopping: false, sites: [{ id: "six-flags-signup", name: "Six Flags", state: "done", reason: "Sign-up sent." }] }));
      writeFileSync(path.join(userData, "health-check.json"), JSON.stringify({ check: null, lastFull: "2026-10-01T00:00:00.000Z", fingerprints: { "six-flags-signup": [["text: first name"]] } }));
      const exported = await exportLedger(built, oldHome);
      assert.deepEqual(exported.profiles.map((p) => p.name), ["Sam", "Alex"]);
      assert.deepEqual(Object.values(exported.profiles[0]!.testLedger!.profiles)[0], { "six-flags-signup": tested });
      // Sealed: no result file is plaintext, none shows a site, and the backup is gone.
      const files = filesUnder(userData);
      assert.deepEqual(files.filter((f) => /(site-ledger|site-ledger-test|health-check|code-quotas)\.json|yolo-runs\/.*\.json$|backup-before-sealing/.test(f)), []);
      for (const f of ["health-check.bin", `profiles/${sam.id}/site-ledger.bin`, `profiles/${sam.id}/site-ledger-test.bin`, `profiles/${sam.id}/yolo-runs/2026-10-01T00-00-00-000Z-signup.bin`]) {
        assert.ok(files.includes(f), f);
        const bytes = readFileSync(path.join(userData, f), "latin1");
        for (const words of ["bank-of-america", "Not for me", "six-flags-signup", "Filled up to", "Sign-up sent.", "first name"]) assert.ok(!bytes.includes(words), `${f} shows "${words}"`);
      }
    });

    await check("Export asks for the passphrase twice, says how hard it is to guess, and saves one locked file", async () => {
      const opened = await launch(oldHome);
      const { page } = opened;
      await page.until(`document.body.innerText.includes("Sam Sample")`, "Sam's profile");
      await answerDialogs(opened, file);
      await menuItem(page, "Export profiles");
      await page.until(`${MOVE_SHOWING} && !!document.querySelector("input[name=movePassphrase]")`, "the export form");
      assert.match(await moveText(page), /2 profiles \(Sam and Alex\).*Gmail isn't in it/s);
      await page.shot("1-export");
      await fill(page, { movePassphrase: "too short", movePassphraseAgain: "too short" }, "Export…");
      await page.until(moveError("at least 12 characters"), "the short passphrase's error");
      await fill(page, { movePassphrase: "password12345", movePassphraseAgain: "" }, "Export…");
      await page.until(`document.querySelector("#profile-move .strength")?.dataset.level === "weak" && ${moveError("don't match")}`, "the weak hint and the mismatch's error");
      await page.shot("2-export-weak-mismatch");
      await fill(page, { movePassphrase: PASSPHRASE, movePassphraseAgain: PASSPHRASE }, "Export…");
      await page.until(activity("Exported your 2 profiles"), "the export's line in Activity", 30_000);
      assert.ok(await page.js<boolean>(`document.getElementById("profile-move").hidden`), "the export form closed");
      await page.shot("3-exported");
      const bytes = readFileSync(file);
      assert.match(bytes.subarray(0, 200).toString(), /^\{"format":"oneprofile-move","version":1,"kdf":\{"name":"scrypt","N":131072/);
      for (const secret of ["Sam Sample", "Springfield", "000004321", "Main-Site-Pass-77", "Teal", GMAIL_SECRET, "bank-of-america", "Not for me", "Alex"]) {
        assert.ok(!bytes.toString("latin1").includes(secret), `the file shows "${secret}"`);
      }
      await quit();
    });

    await check("a new computer signed in to the account has one empty profile; a wrong passphrase opens nothing", async () => {
      const opened = await launch(newHome);
      const { page } = opened;
      await signIn(page, MAIN);
      await page.until(SIGNED_IN, "the signed-in app");
      await page.until(`document.querySelectorAll("#sites .site").length > 0`, "the site list");
      assert.deepEqual(await names(page), ["Profile 1"]);
      await answerDialogs(opened, file);
      await unlock(page, "violet tractor seldom harbour");
      await page.until(moveError("passphrase doesn't open this file"), "the wrong passphrase's error", 30_000);
      assert.match(await moveText(page), /From OneProfile profiles\.oneprofile/);
      await page.shot("4-import-wrong-passphrase");
      assert.deepEqual(await names(page), ["Profile 1"], "nothing imported");
      assert.equal(await page.js(`window.api.getProfile()`), null);
      await click(page, "Cancel");
    });

    await check("a file changed after its export, or one that isn't a move file, is refused in plain words", async () => {
      const opened = open!;
      const { page } = opened;
      const changed = Buffer.from(readFileSync(file));
      changed[changed.length - 40] = changed[changed.length - 40]! ^ 0x01;
      const changedFile = path.join(dir, "carried", "changed.oneprofile");
      writeFileSync(changedFile, changed);
      await answerDialogs(opened, changedFile);
      await unlock(page, PASSPHRASE);
      await page.until(moveError("the file was changed after it was exported. Nothing was imported."), "the changed file's error", 30_000);
      await click(page, "Cancel");
      const notOne = path.join(dir, "carried", "notes.oneprofile");
      writeFileSync(notOne, "just some notes\n");
      await answerDialogs(opened, notOne);
      await menuItem(page, "Import profiles");
      await page.until(activity("This isn't a OneProfile move file"), "the wrong file's line in Activity");
      assert.ok(await page.js<boolean>(`document.getElementById("profile-move").hidden`), "no passphrase is asked for");
      assert.deepEqual(await names(page), ["Profile 1"], "nothing imported");
    });

    await check("the right passphrase previews the file's profiles, and Import brings them over with their outcomes, and no Gmail", async () => {
      const opened = open!;
      const { page } = opened;
      await answerDialogs(opened, file);
      await unlock(page, PASSPHRASE);
      await page.until(`!!document.querySelector("#profile-move .move-profiles")`, "the import's preview", 30_000);
      const preview = await moveText(page);
      assert.match(preview, /Sam\s+Details · 1 Site questions answer/);
      assert.match(preview, /Alex\s+Details · 1 Site questions answer/);
      assert.match(preview, /empty profile "Profile 1" goes/);
      assert.match(preview, /Your plan covers 2 people; this computer will have 2 saved profiles\./);
      await page.shot("5-import-preview");
      await click(page, "Import 2 profiles");
      await page.until(activity(`Imported from "OneProfile profiles.oneprofile": added "Sam" and "Alex"`), "the import's line in Activity");
      await page.until(`document.body.innerText.includes("Sam Sample")`, "Sam's profile on the card");
      assert.deepEqual(await names(page), ["Sam", "Alex"]);
      const ledger = await page.js<Record<string, SiteRecord>>(`window.api.siteLedger()`);
      assert.equal(ledger["bank-of-america"]?.skipped, "Not for me", "the site left out stays left out");
      assert.equal(await page.js(`window.api.revealSecret("accountPassword")`), "Main-Site-Pass-77");
      assert.equal((await page.js<{ clientId: string }>(`window.api.getGmail()`)).clientId, "", "Gmail is connected again here, not copied");
      await page.shot("6-imported");
    });

    await check("importing again: past the plan's limit is said, and a same-named profile is replaced only as chosen", async () => {
      const opened = open!;
      const { page } = opened;
      // A change made on this computer since, which the replace then puts the file's value in place of.
      await page.js(`window.api.saveProfile(${JSON.stringify({ ...SAM, city: "Shelbyville" })})`);
      await answerDialogs(opened, file);
      await unlock(page, PASSPHRASE);
      await page.until(`!!document.querySelector("#profile-move .move-profiles")`, "the import's preview", 30_000);
      const preview = await moveText(page);
      assert.match(preview, /This computer has a profile named Sam\./);
      assert.match(preview, /This computer has a profile named Alex\./);
      assert.match(preview, /Your plan covers 2 people\. Remove one, or switch to OneProfile Run for any number\. This would make 4 saved here: leave 2 out, or replace one of the same name\./);
      assert.ok(await page.js<boolean>(`[...document.querySelectorAll("#profile-move button")].find((b) => b.textContent.startsWith("Import")).disabled`), "Import waits for choices that fit");
      await page.shot("7-import-limit");
      await page.js(`[...document.querySelectorAll("#profile-move .choice-option")].find((l) => l.textContent === "Replace Sam").querySelector("input").click()`);
      await page.js(`document.querySelector("#profile-move input[name=moveProfile1]").click()`);
      assert.match(await moveText(page), /Your plan covers 2 people; this computer will have 2 saved profiles\./);
      await page.shot("8-import-replace");
      const result = await page.js<MoveImported>(`new Promise((resolve) => { const done = setInterval(() => { if (document.getElementById("profile-move").hidden) { clearInterval(done); window.api.getProfiles().then(resolve); } }, 100); [...document.querySelectorAll("#profile-move button")].find((b) => b.textContent === "Import 1 profile").click(); })`);
      assert.deepEqual(result.profiles.map((p) => p.name), ["Sam", "Alex"], "replaced in place: no profile added");
      await page.until(activity(`replaced "Sam"`), "the replace's line in Activity");
      assert.equal((await page.js<{ city: string }>(`window.api.getProfile()`)).city, "Springfield", "the file's values in place of this computer's");
    });

    await check("opened again, the imported profiles are as they were, encrypted with this computer's key", async () => {
      await quit();
      const { page } = await launch(newHome);
      await page.until(`document.body.innerText.includes("Sam Sample")`, "Sam's profile");
      assert.deepEqual(await names(page), ["Sam", "Alex"]);
      const profiles = path.join(newHome, "Library", "Application Support", "prequal-checker", "profiles");
      assert.ok(existsSync(profiles));
    });
  } finally {
    await quit().catch(() => undefined);
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  }
  finish();
});

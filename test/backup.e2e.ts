// The backup (docs/moving-computers.md, "Backup"), in the real app as a user does it, on two
// computers of one account (two home folders, so two userData folders and Keychain keys), both
// open at once against the stand-in backend: backup turned on with a passphrase, what is uploaded
// unreadable without it; on the second computer the backup restored after sign-in, a wrong
// passphrase refused with nothing changed; each one's changes reaching the other; a profile
// changed on both while the backup couldn't be reached, kept twice and chosen from; and the backup
// deleted, which the other computer then says. PQ_SHOTS=<dir> keeps a screenshot of each screen.
import { app } from "electron";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { keepInBackground } from "../src/main/background";
import type { BackupView, ProfileInput, ProfilesView, SiteRecord } from "../src/shared/types";
import { App, buildApp, click, commandLine, fill, type Page, shots, SIGNED_IN, signIn } from "./appDriver";
import { check, finish } from "./e2eChecks";
import { FakeCognito, TESTER_ACCOUNT, TERMS_VERSION } from "./fakeCognito";

keepInBackground();

const MAIN = { email: "sam@example.com", password: "Correct-Horse-9-Battery" };
const PASSPHRASE = "violet tractor seldom harbor";

/** A made-up profile, saved through the app as its editor saves them. */
const SAM = {
  firstName: "Sam", middleName: "", lastName: "Sample", nameSuffix: "", dateOfBirth: "1990-01-01", ssn: "000004321", email: "sam@example.com",
  phone: "5555550100", phoneType: "mobile", addressLine1: "1 Example Street", addressLine2: "", city: "Springfield", state: "IL", zip: "00000",
  annualIncome: 50000, netAnnualIncome: 38000, incomePeriod: "annual", netIncomePeriod: "annual", benefitIncome: "no", monthlyHousingPayment: 1000, housingStatus: "rent", employmentStatus: "employed",
  occupation: "Teacher", bankAccounts: "checking", cashAdvance: "no", usCitizen: "yes", otherCitizenship: "no", preferredLanguage: "english",
  accountPassword: "Main-Site-Pass-77", securityAnswer: "", savedAnswers: [{ question: "Favourite colour", answer: "Teal" }], siteAnswers: [],
} as unknown as ProfileInput;

/** Opens the profile menu and picks `text`'s item. */
async function menuItem(page: Page, text: string): Promise<void> {
  await page.js(`document.getElementById("profile-switch").click()`);
  await page.until(`!document.getElementById("profile-menu").hidden`, "the profile menu");
  await page.js(`[...document.querySelectorAll("#profile-menu .menu-item")].find((b) => b.textContent.includes(${JSON.stringify(text)})).click()`);
}

const PANEL = `document.getElementById("profile-backup-panel")`;
const panelText = (page: Page) => page.js<string>(`${PANEL}.innerText`);
const lineText = (page: Page) => page.js<string>(`document.getElementById("profile-backup").hidden ? "" : document.getElementById("profile-backup").innerText`);
const panelError = (includes: string) => `[...${PANEL}.querySelectorAll(".form-error")].some((e) => !e.hidden && e.textContent.includes(${JSON.stringify(includes)}))`;
const lineSays = (includes: string) => `!document.getElementById("profile-backup").hidden && document.getElementById("profile-backup").innerText.includes(${JSON.stringify(includes)})`;
const activity = (includes: string) => `document.getElementById("log").innerText.includes(${JSON.stringify(includes)})`;
const names = async (page: Page) => (await page.js<ProfilesView>(`window.api.getProfiles()`)).profiles.map((p) => p.name);
const profile = (page: Page) => page.js<{ city: string; phone: string; ssn?: string } | null>(`window.api.getProfile()`);
const status = (page: Page) => page.js<BackupView>(`window.api.backupStatus()`);

app.on("window-all-closed", () => {});

void app.whenReady().then(async () => {
  const fake = new FakeCognito();
  await fake.start();
  const user = fake.addUser(MAIN.email, MAIN.password);
  user.termsAccepted = TERMS_VERSION;
  user.account = TESTER_ACCOUNT;
  const dir = mkdtempSync(path.join(tmpdir(), "prequal-backup-"));
  const homeA = path.join(dir, "first-computer");
  const homeB = path.join(dir, "second-computer");
  const built = path.join(dir, "app");
  for (const folder of [homeA, homeB]) mkdirSync(folder, { recursive: true });
  if (shots) mkdirSync(shots, { recursive: true });
  let first: App | null = null;
  let second: App | null = null;
  try {
    await check("builds the app against the stand-in backend", () => buildApp(built, fake.url), 240_000);

    await check("the first computer: a profile saved, and backup offered on the profile card", async () => {
      first = await App.launch(built, homeA);
      const { page } = first;
      await signIn(page, MAIN);
      await page.until(SIGNED_IN, "the signed-in app");
      await page.until(`document.querySelectorAll("#sites .site").length > 0`, "the site list");
      const id = (await page.js<ProfilesView>(`window.api.getProfiles()`)).active;
      await page.js(`window.api.renameProfile(${JSON.stringify(id)}, "Sam")`);
      await page.js(`window.api.saveProfile(${JSON.stringify(SAM)})`);
      // A site left out, by a command-line run beside the app: an outcome of the profile's to back up.
      const skip = await commandLine(built, homeA, ["--skip-site", "bank-of-america", "--reason", "Not for me"]);
      assert.equal(skip.code, 0, skip.output);
      await page.js(`location.reload()`);
      await page.until(`document.body.innerText.includes("Sam Sample")`, "Sam's profile on the card");
      await page.until(lineSays("Not backed up"), "the card's backup line");
      await page.shot("1-off");
    });

    await check("Turn on backup asks for a passphrase twice, says plainly that losing it loses the backup, and waits for that to be agreed", async () => {
      const { page } = first!;
      await menuItem(page, "Back up to OneProfile");
      await page.until(`!${PANEL}.hidden && !!document.querySelector("input[name=backupPassphrase]")`, "the backup's form");
      const text = await panelText(page);
      assert.match(text, /no one can read them without it, not even OneProfile\./);
      assert.match(text, /If you forget this passphrase, your backup can't be restored\. Not by you, and not by OneProfile/);
      assert.ok(await page.js<boolean>(`[...${PANEL}.querySelectorAll("button")].find((b) => b.textContent === "Turn on backup").disabled`), "Turn on waits for the agreement");
      await page.js(`document.querySelector("input[name=backupAgree]").click()`);
      await fill(page, { backupPassphrase: PASSPHRASE, backupPassphraseAgain: "violet tractor" }, "Turn on backup");
      await page.until(panelError("don't match"), "the mismatch's error");
      await page.shot("2-turn-on");
      await fill(page, { backupPassphrase: PASSPHRASE, backupPassphraseAgain: PASSPHRASE }, "Turn on backup");
      await page.until(lineSays("Backed up just now"), "backed up", 30_000);
      await page.until(activity("Backup is on"), "the line in Activity");
      assert.equal(user.backups.length, 1);
      await page.shot("3-on");
    });

    await check("what the backend holds is sealed: none of the profile, its name or its outcomes in it", async () => {
      const bytes = user.backups[0]!.bytes.toString("latin1");
      assert.match(bytes.slice(0, 120), /^\{"format":"oneprofile-backup","version":1,"backupId":"[0-9a-f]{24}","kdf":\{"name":"scrypt","N":131072/);
      for (const secret of ["Sam Sample", "Sample", "Springfield", "000004321", "Main-Site-Pass-77", "Teal", "bank-of-america", "Not for me", "sam@example.com", '"Sam"']) {
        assert.ok(!bytes.includes(secret), `the backup shows "${secret}"`);
      }
    });

    await check("the second computer, signed in: the account's backup to restore; a wrong passphrase opens nothing", async () => {
      second = await App.launch(built, homeB);
      const { page } = second;
      await signIn(page, MAIN);
      await page.until(SIGNED_IN, "the signed-in app");
      await page.until(lineSays("Your account has a backup"), "the backup to restore", 30_000);
      assert.deepEqual(await names(page), ["Profile 1"]);
      await page.shot("4-available");
      await click(page, "Restore it here");
      await page.until(`!${PANEL}.hidden && !!document.querySelector("input[name=backupUnlock]")`, "the passphrase's form");
      await fill(page, { backupUnlock: "violet tractor seldom harbour" }, "Open");
      await page.until(panelError("That passphrase doesn't open your backup"), "the wrong passphrase's error", 30_000);
      await page.shot("5-wrong-passphrase");
      assert.deepEqual(await names(page), ["Profile 1"], "nothing restored");
      assert.equal(await profile(page), null);
    });

    await check("the right passphrase lists the backup's profiles, and Restore brings them here with their outcomes", async () => {
      const { page } = second!;
      await fill(page, { backupUnlock: PASSPHRASE }, "Open");
      await page.until(`!!${PANEL}.querySelector(".move-profiles")`, "the restore's preview", 30_000);
      const text = await panelText(page);
      assert.match(text, /Restore your backup/);
      assert.match(text, /Sam\s+Details · 1 Site questions answer/);
      assert.match(text, /empty profile "Profile 1" goes/);
      await page.shot("6-restore-preview");
      await click(page, "Restore 1 profile");
      await page.until(activity("Restored your backup"), "the restore's line in Activity", 30_000);
      await page.until(`document.body.innerText.includes("Sam Sample")`, "Sam's profile on the card");
      assert.deepEqual(await names(page), ["Sam"]);
      assert.equal(await page.js(`window.api.revealSecret("ssn")`), "000004321");
      assert.equal(await page.js(`window.api.revealSecret("accountPassword")`), "Main-Site-Pass-77");
      const ledger = await page.js<Record<string, SiteRecord>>(`window.api.siteLedger()`);
      assert.equal(ledger["bank-of-america"]?.skipped, "Not for me");
      await page.until(lineSays("Backed up"), "this computer in sync");
      assert.equal(user.backups.length, 1, "nothing new to upload");
      await page.shot("7-restored");
    });

    await check("a change on either computer reaches the other", async () => {
      await second!.page.js(`window.api.saveProfile(${JSON.stringify({ ...SAM, phone: "5555550111" })})`);
      await second!.page.js(`window.api.backUpNow()`);
      assert.equal(user.backups.length, 2);
      const { page } = first!;
      await page.js(`window.api.backUpNow()`);
      await page.until(`document.body.innerText.includes("Sam Sample")`, "Sam's card");
      assert.equal((await profile(page))?.phone, "5555550111");
      const skip = await commandLine(built, homeA, ["--skip-site", "capital-one", "--reason", "Not now"]);
      assert.equal(skip.code, 0, skip.output);
      await page.js(`window.api.backUpNow()`);
      await second!.page.js(`window.api.backUpNow()`);
      const ledger = await second!.page.js<Record<string, SiteRecord>>(`window.api.siteLedger()`);
      assert.equal(ledger["capital-one"]?.skipped, "Not now");
    });

    await check("changed on both while the backup can't be reached: both kept, the conflict said on each computer, and chosen once for both", async () => {
      fake.backupDown = true;
      await first!.page.js(`window.api.saveProfile(${JSON.stringify({ ...SAM, phone: "5555550111", city: "Shelbyville" })})`);
      await second!.page.js(`window.api.saveProfile(${JSON.stringify({ ...SAM, phone: "5555550111", city: "Ogdenville" })})`);
      await first!.page.js(`window.api.backUpNow()`);
      await first!.page.until(`!document.getElementById("profile-backup").hidden && document.getElementById("profile-backup").className.includes("warn")`, "the problem on the line");
      await first!.page.shot("8-problem");
      fake.backupDown = false;
      await first!.page.js(`window.api.backUpNow()`);
      await second!.page.js(`window.api.backUpNow()`);
      const { page } = second!;
      await page.until(`!document.getElementById("profile-conflicts").hidden`, "the conflict's banner");
      const kept = await names(page);
      assert.equal(kept.length, 2);
      assert.equal(kept[0], "Sam");
      assert.match(kept[1]!, /^Sam \(.+\)$/);
      assert.equal((await profile(page))?.city, "Ogdenville", "this computer's changes stay in Sam");
      const banner = await page.js<string>(`document.getElementById("profile-conflicts").innerText`);
      assert.match(banner, /Sam was changed on two computers before they synced, so both versions are kept\. Sam \(.+\) has the changes made on/);
      assert.match(await page.js<string>(`document.getElementById("log").innerText`), /“Sam” was changed on this computer and on .+ before they synced/);
      await page.js(`document.getElementById("profile-conflicts").scrollIntoView({ block: "center" })`);
      await page.shot("9-conflict");
      // The first computer has both too, Sam with the second's changes and the copy with its own.
      await first!.page.js(`window.api.backUpNow()`);
      await first!.page.until(`!document.getElementById("profile-conflicts").hidden`, "the conflict on the first computer");
      assert.deepEqual(await names(first!.page), kept);
      assert.equal((await profile(first!.page))?.city, "Ogdenville");
      // Chosen on the second: the copy's (the first computer's) Shelbyville kept as Sam.
      await click(page, `Keep ${kept[1]}`);
      await page.until(`document.getElementById("profile-conflicts").hidden`, "the banner gone");
      assert.deepEqual(await names(page), ["Sam"]);
      assert.equal((await profile(page))?.city, "Shelbyville");
      await page.js(`window.api.backUpNow()`);
      await first!.page.js(`window.api.backUpNow()`);
      await first!.page.until(`document.getElementById("profile-conflicts").hidden`, "the first computer's banner gone");
      assert.deepEqual(await names(first!.page), ["Sam"]);
      assert.equal((await profile(first!.page))?.city, "Shelbyville");
    });

    await check("Backup… says when it last backed up; an earlier backup restores what it held", async () => {
      const { page } = first!;
      await menuItem(page, "Backup…");
      await page.until(`!${PANEL}.hidden && ${PANEL}.innerText.includes("Last backed up")`, "the backup's panel");
      await page.shot("10-settings");
      await click(page, "Restore an earlier backup…");
      await page.until(`${PANEL}.querySelectorAll("input[name=backupVersion]").length > 0`, "the earlier backups");
      await page.shot("11-versions");
      // The oldest: the first backup, before any change.
      await page.js(`[...${PANEL}.querySelectorAll("input[name=backupVersion]")].at(-1).click()`);
      await click(page, "Open");
      await page.until(`${PANEL}.innerText.includes("Choose what to bring back")`, "the earlier backup's preview", 30_000);
      assert.match(await panelText(page), /This computer has a profile named Sam\./);
      await page.js(`[...${PANEL}.querySelectorAll(".choice-option")].find((l) => l.textContent === "Replace Sam").querySelector("input").click()`);
      await page.shot("12-version-preview");
      await click(page, "Restore 1 profile");
      await page.until(activity("Restored from the earlier backup"), "the restore's line");
      assert.equal((await profile(page))?.city, "Springfield");
      assert.equal((await profile(page))?.phone, "5555550100");
      await page.js(`window.api.backUpNow()`);
      await second!.page.js(`window.api.backUpNow()`);
      assert.equal((await profile(second!.page))?.city, "Springfield", "and synced to the other");
    });

    await check("the backup deleted from one computer: every version gone, and the other says so and stops", async () => {
      const { page } = first!;
      await menuItem(page, "Backup…");
      await click(page, "Delete backup…");
      await page.until(`${PANEL}.innerText.includes("Delete your backup?")`, "the delete's question");
      await page.shot("13-delete");
      await click(page, "Delete backup");
      await page.until(lineSays("Not backed up"), "off");
      assert.equal(user.backups.length, 0);
      await second!.page.js(`window.api.backUpNow()`);
      await second!.page.until(activity("Your backup was deleted on another computer"), "the other computer told");
      assert.equal((await status(second!.page)).state, "off");
      assert.equal(user.backups.length, 0, "never uploaded again");
      assert.deepEqual(await names(second!.page), ["Sam"], "its profiles stay");
      assert.ok(await lineText(second!.page));
    });
  } finally {
    await (first as App | null)?.quit().catch(() => undefined);
    await (second as App | null)?.quit().catch(() => undefined);
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  }
  finish();
});

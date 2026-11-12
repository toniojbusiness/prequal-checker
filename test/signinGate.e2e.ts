// The real app, built as `node build.mjs` builds it but signing in to a stand-in for the user pool
// and the backend (fakeCognito.ts), launched with its own home folder and a mock keychain so it
// never touches the real profiles, and driven over the DevTools protocol as a user would: nothing
// of a profile, its sites, runs, Activity or Gmail shows, or is answered to the window, until an
// account is signed in; no other page can be loaded in the window to ask for it; signing out hides
// it all again and keeps it on disk; a second account on the same computer sees none of the first's
// profiles; Report a problem sends the logs signed out from the sign-in screen, and with the account
// from the sidebar, the profile's values taken out. PQ_SHOTS=<dir> keeps a screenshot of each screen, in Light and Dark.
import { app } from "electron";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { keepInBackground } from "../src/main/background";
import type { ProfileInput } from "../src/shared/types";
import { App, buildApp, click, commandLine, fill, type Page, shots, SIGNED_IN, signIn, sleep, userDataIn } from "./appDriver";
import { check, finish } from "./e2eChecks";
import { FakeCognito, TRIAL_ACCOUNT, TERMS_VERSION } from "./fakeCognito";

keepInBackground();

const MAIN = { email: "sam@example.com", password: "Correct-Horse-9-Battery" };
const SECOND = { email: "alex@example.com", password: "Another-Horse-7-Staple" };
const ENDED = { email: "pat@example.com", password: "Third-Horse-5-Battery" };
const NEW = { email: "new@example.com", password: "Correct-Horse-9-Battery" };
const EARLIER = { email: "kim@example.com", password: "Fourth-Horse-3-Staple" };

/** A made-up profile, saved through the app as its editor saves it; what must never show signed out. */
const PROFILE = {
  firstName: "Sam", middleName: "", lastName: "Sample", nameSuffix: "", dateOfBirth: "1990-01-01", ssn: "000004321", email: "sam@example.com",
  phone: "5555550100", phoneType: "mobile", addressLine1: "1 Example Street", addressLine2: "", city: "Springfield", state: "IL", zip: "00000",
  annualIncome: 50000, netAnnualIncome: 38000, incomePeriod: "annual", netIncomePeriod: "annual", benefitIncome: "no", monthlyHousingPayment: 1000, housingStatus: "rent", employmentStatus: "employed",
  occupation: "Teacher", bankAccounts: "checking", cashAdvance: "no", usCitizen: "yes", otherCitizenship: "no", preferredLanguage: "english",
  accountPassword: "", securityAnswer: "", savedAnswers: [], siteAnswers: [],
} as unknown as ProfileInput;
/** What of it the window may show only to its account. */
const PRIVATE = ["Sam Sample", "1 Example Street", "4321"];


/** Every request a signed-out window could make for an account's data, each answered or refused by the main process. */
const DATA_CALLS = ["getProfile()", "getProfiles()", "listSites()", "siteLedger()", "profileProgress()", "lastYoloRuns()", "currentRun()", "getGmail()", "warnings()", "getHealth()", "revealSecret('ssn')"];
const answers = (page: Page) => page.js<Record<string, string>>(`Promise.all(${JSON.stringify(DATA_CALLS)}.map((call) => new Function("api", "return api." + call)(window.api).then(() => "answered", (err) => "refused: " + err.message))).then((all) => Object.fromEntries(${JSON.stringify(DATA_CALLS)}.map((c, i) => [c, all[i]])))`);

/** That the window shows nothing of an account and the main process answers it none: the sign-in screen alone. */
async function nothingShown(page: Page, where: string): Promise<void> {
  const text = await page.text();
  for (const value of PRIVATE) assert.ok(!text.includes(value), `${where}: the window shows "${value}":\n${text.slice(0, 600)}`);
  assert.equal(await page.js<number>(`document.querySelectorAll("#sites .site").length`), 0, `${where}: the window lists sites`);
  assert.ok(await page.js<boolean>(`!!document.getElementById("gate") && !document.getElementById("gate").hidden`), `${where}: the sign-in screen isn't showing`);
  assert.ok(await page.js<boolean>(`[...document.querySelectorAll(".sidebar, .stage")].every((el) => el.hidden || !el.getClientRects().length)`), `${where}: the sidebar or stage shows`);
  for (const [call, answer] of Object.entries(await answers(page))) assert.match(answer, /^refused: .*[Ss]ign in/, `${where}: ${call} was ${answer}`);
}

app.on("window-all-closed", () => {});

void app.whenReady().then(async () => {
  const fake = new FakeCognito();
  await fake.start();
  fake.addUser(MAIN.email, MAIN.password).termsAccepted = TERMS_VERSION;
  fake.addUser(SECOND.email, SECOND.password).termsAccepted = TERMS_VERSION;
  const ended = fake.addUser(ENDED.email, ENDED.password);
  ended.termsAccepted = TERMS_VERSION;
  // Accepted the version before Hard pull's (config/terms.json hardPull), which agreed to site outcomes already.
  fake.addUser(EARLIER.email, EARLIER.password).termsAccepted = "2026-12";
  ended.account = { ...TRIAL_ACCOUNT, state: "EXPIRED", access: { allowed: false, reason: "trial_ended" }, trial: { ...TRIAL_ACCOUNT.trial, signupsUsed: 30, signupsLeft: 0 } };
  const dir = mkdtempSync(path.join(tmpdir(), "prequal-signin-gate-"));
  const home = path.join(dir, "home");
  const built = path.join(dir, "app");
  mkdirSync(home, { recursive: true });
  if (shots) mkdirSync(shots, { recursive: true });
  let stopped = false;
  let open: App | null = null;
  const launch = async () => (open = await App.launch(built, home));
  const quit = async () => {
    await open?.quit();
    open = null;
  };
  try {
    await check("builds the app against the stand-in backend", () => buildApp(built, fake.url), 240_000);

    await check("a new install opens to the sign-in screen alone, and the main process answers nothing of an account", async () => {
      const { page } = await launch();
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in form");
      await nothingShown(page, "a new install");
      await page.shot("1-sign-in");
    });

    await check("a wrong password and a missing field are said on the form, and nothing opens", async () => {
      const { page } = open!;
      await fill(page, { email: MAIN.email, password: "Not-The-Password-1" }, "Sign in");
      await page.until(`[...document.querySelectorAll(".form-error")].some((e) => !e.hidden && e.textContent.includes("don't match"))`, "the wrong password's error");
      await page.shot("2-sign-in-wrong-password");
      await fill(page, { email: "", password: "" }, "Sign in");
      await page.until(`[...document.querySelectorAll(".form-error")].some((e) => !e.hidden && e.textContent.includes("Enter your email"))`, "the missing email's error");
      await nothingShown(page, "after a wrong password");
    });

    await check("Create account shows its form with the password rules and the terms, and says what is missing", async () => {
      const { page } = open!;
      await click(page, "Create account");
      await page.until(`!!document.querySelector("input[name=agree]")?.getClientRects().length`, "the terms checkbox");
      await page.shot("3-create-account");
      await fill(page, { email: "new@example.com", password: "short" }, "Create account");
      await page.until(`[...document.querySelectorAll(".form-error")].some((e) => !e.hidden && e.textContent.includes("12 characters"))`, "the weak password's error");
      await page.shot("4-create-account-errors");
      await fill(page, { email: "new@example.com", password: "Correct-Horse-9-Battery", agree: "off" }, "Create account");
      await page.until(`[...document.querySelectorAll(".form-error")].some((e) => !e.hidden && e.textContent.includes("Tick the box"))`, "the terms' error");
      await click(page, "Sign in");
      await click(page, "Forgot password?");
      await page.until(`[...document.querySelectorAll("button")].some((b) => b.getClientRects().length && b.textContent.trim() === "Send code")`, "the forgot password form");
      await page.shot("5-forgot-password");
      await click(page, "Back to sign in");
      await nothingShown(page, "on the account forms");
    });

    await check("signed in, the app opens with the account's profile, saved as the editor saves it", async () => {
      const { page } = open!;
      await signIn(page, MAIN);
      await page.until(SIGNED_IN, "the signed-in app");
      await page.until(`document.querySelectorAll("#sites .site").length > 0`, "the site list");
      await page.js(`window.api.saveProfile(${JSON.stringify(PROFILE)})`);
      await page.js(`location.reload()`);
      await page.until(`document.body.innerText.includes("Sam Sample")`, "the saved profile on its card");
      await page.shot("6-signed-in");
    });

    await check("the window keeps to the app's own page: a script or a link loads no other page in it, nor does a new window open", async () => {
      const { page } = open!;
      // A page that, loaded in the window, would read the profile's SSN through the preload's api.
      const evil = path.join(dir, "evil.html");
      writeFileSync(evil, `<!doctype html><title>evil</title><script>window.api && window.api.revealSecret("ssn").then((ssn) => (document.title = "evil " + ssn), (err) => (document.title = "evil refused: " + err.message))</script>`);
      const url = pathToFileURL(evil).href;
      const onAppPage = async (how: string) => {
        await sleep(1500);
        const now = await page.js<{ href: string; title: string; api: boolean }>(`({ href: location.href, title: document.title, api: typeof window.api === "object" })`);
        assert.ok(now.href.endsWith("/renderer/index.html"), `${how}: the window went to ${now.href} ("${now.title}")`);
        assert.equal(now.title, "OneProfile", `${how}: the window's page is "${now.title}"`);
        assert.ok(now.api, `${how}: the window lost its api`);
      };
      await page.js(`location.href = ${JSON.stringify(url)}`);
      await onAppPage("a script setting location");
      await page.js(`(() => { const a = document.createElement("a"); a.href = ${JSON.stringify(url)}; document.body.append(a); a.click(); a.remove(); })()`);
      await onAppPage("a link clicked");
      assert.equal(await page.js(`window.open(${JSON.stringify(url)})`), null, "a new window opened");
      assert.equal(await page.js(`window.open("https://example.com/")`), null, "a new window opened");
      await page.until(`document.body.innerText.includes("Sam Sample")`, "the profile still on its card");
    });

    await check("signing out shows the sign-in screen alone, and the main process answers nothing of the account", async () => {
      const { page } = open!;
      await click(page, "Sign out");
      await page.until(`!!document.getElementById("gate") && !document.getElementById("gate").hidden && !!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in screen", 10_000).catch(async (err: unknown) => {
        await page.shot("7-signed-out-before-the-fix");
        throw err;
      });
      await nothingShown(page, "after signing out");
      await page.shot("7-signed-out");
    });

    await check("opened again signed out, it shows the sign-in screen alone; the profile is still on disk", async () => {
      await quit();
      const { page } = await launch();
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in form");
      await nothingShown(page, "opened again");
      const profiles = path.join(userDataIn(home), "profiles");
      assert.ok(readdirSync(profiles).some((id) => existsSync(path.join(profiles, id, "profile.bin"))), "the encrypted profile is still on disk");
    });

    await check("Report a problem from the sign-in screen sends the logs signed out, the saved profile's values, the user's folder and codes taken out, as shown", async () => {
      const { page } = open!;
      // A line as a site's error could leave in the log: the saved profile's values in it, and a code.
      const logs = path.join(userDataIn(home), "logs");
      mkdirSync(logs, { recursive: true });
      writeFileSync(path.join(logs, "errors.log"), `2026-10-17T10:00:00.000Z WARNING acme-signup said: "Sam Sample at 1 Example Street, ${PROFILE.email}, SSN ${PROFILE.ssn}: enter the code 482913" in ${path.join(home, "Library")}\n`);
      await click(page, "Report a problem");
      await page.until(`!!document.querySelector("#report .report-log")`, "what is sent");
      const shown = await page.js<{ facts: string[]; text: string }>(`(() => ({ facts: [...document.querySelectorAll("#report .report-facts dd")].map((d) => d.textContent), text: [...document.querySelectorAll("#report .report-log-text")].map((p) => p.textContent).join("\\n") }))()`);
      assert.equal(shown.facts[2], "Not signed in: sent with this computer's installation id");
      assert.match(shown.text, /acme-signup said: "\[profile\] \[profile\] at \[profile\], \[profile\], SSN \[profile\]: enter the code \[number\]" in ~\/Library/);
      await page.js(`(() => { const n = document.querySelector("[name=report-note]"); n.value = "Can't sign in. I'm Sam Sample"; n.dispatchEvent(new Event("input")); })()`);
      await page.until(`!document.querySelector("#report .report-note-sent").hidden`, "the note as it goes");
      await page.shot("7a-report-signed-out");
      await page.js(`document.querySelector("#report button[type=submit]").click()`);
      await page.until(`!!document.querySelector("#report .report-thanks")`, "the thanks");
      const [sent] = fake.reports;
      assert.equal(sent?.route, "POST /reports/signed-out");
      assert.equal(sent?.user, null);
      assert.match(String(sent?.body.installationId), /^[0-9a-f-]{36}$/);
      assert.equal(sent?.body.note, "Can't sign in. I'm [profile] [profile]");
      const text = JSON.stringify(sent?.body);
      for (const value of ["Sam", "Sample", "Example Street", PROFILE.email, PROFILE.ssn, "482913", home]) assert.ok(!text.includes(value), `${value} was sent`);
      assert.match(text, /OneProfile|"version":"\d+\.\d+\.\d+/);
      await page.js(`document.querySelector("#report .report-dialog .primary").click()`);
      await nothingShown(page, "after a report");
    });

    await check("another account on this computer sees none of the first's profiles: a new empty one of its own", async () => {
      const { page } = open!;
      await signIn(page, SECOND);
      await page.until(SIGNED_IN, "the second account's app");
      await page.until(`document.querySelectorAll("#sites .site").length > 0`, "the site list");
      const text = await page.text();
      for (const value of PRIVATE) assert.ok(!text.includes(value), `the second account sees "${value}"`);
      const profiles = await page.js<{ profiles: Array<{ name: string }> }>(`window.api.getProfiles()`);
      assert.deepEqual(profiles.profiles.map((p) => p.name), ["Profile 1"], "its own profile alone");
      assert.equal(await page.js(`window.api.getProfile()`), null, "its profile is empty");
      await page.shot("8-second-account");
      await click(page, "Sign out");
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in screen");
    });

    await check("Change email on the Account card: the new address and the password, then the code emailed there alone; Cancel keeps the email, and once the code is entered the app stays signed in with the new one", async () => {
      const { page } = open!;
      const MOVED = "alex.moved@example.com";
      await signIn(page, SECOND);
      await page.until(SIGNED_IN, "the second account's app");
      const cardEmail = () => page.js<string>(`document.querySelector("#account-card .account-email")?.textContent ?? ""`);
      assert.equal(await cardEmail(), SECOND.email);
      // Cancelled before any code: nothing sent, the email as it was.
      await click(page, "Change email");
      await page.until(`!!document.querySelector("input[name=new-email]")?.getClientRects().length`, "Change email's form");
      await page.shot("8a-change-email");
      await click(page, "Cancel");
      await page.until(`!document.querySelector("input[name=new-email]")`, "the form closed");
      // A wrong password, then another account's address: said on the form, nothing emailed.
      await click(page, "Change email");
      await fill(page, { "new-email": MOVED, "email-password": "Not-The-Password-1" }, "Send code");
      await page.until(`[...document.querySelectorAll(".account-email-change .form-error")].some((e) => !e.hidden && e.textContent.includes("That password isn't right"))`, "the wrong password's error");
      await fill(page, { "new-email": MAIN.email, "email-password": SECOND.password }, "Send code");
      await page.until(`[...document.querySelectorAll(".account-email-change .form-error")].some((e) => !e.hidden && e.textContent.includes("Another OneProfile account has that email"))`, "the taken address's error");
      assert.equal(fake.emailed.length, 0, "nothing emailed");
      await fill(page, { "new-email": MOVED, "email-password": SECOND.password }, "Send code");
      await page.until(`!!document.querySelector("input[name=email-code]")?.getClientRects().length && document.body.innerText.includes(${JSON.stringify(`emailed to ${MOVED}`)})`, "the code step");
      assert.deepEqual(fake.emailed.map((e) => e.to), [MOVED], "the code went to the new address alone");
      assert.equal(await cardEmail(), SECOND.email, "the email is as it was until the code is entered");
      await page.shot("8b-change-email-code");
      // A wrong code is said; a new one sent replaces it.
      await fill(page, { "email-code": "999999" }, "Change email");
      await page.until(`[...document.querySelectorAll(".account-email-change .form-error")].some((e) => !e.hidden && e.textContent.includes("That code isn't right"))`, "the wrong code's error");
      await click(page, "send a new code");
      await page.until(`document.body.innerText.includes("A new code is on its way")`, "the new code's line");
      assert.equal(fake.emailed.length, 2);
      await fill(page, { "email-code": fake.emailed[1]!.code }, "Change email");
      await page.until(`document.querySelector("#account-card .account-email")?.textContent === ${JSON.stringify(MOVED)} && document.body.innerText.includes("Your email is now ${MOVED}")`, "the new email on the card");
      assert.ok(await page.js<boolean>(SIGNED_IN), "still signed in");
      assert.equal(fake.users.get(MOVED)?.username !== undefined && !fake.users.has(SECOND.email), true);
      await page.shot("8c-email-changed");
      // The new email signs in; the old one is no account's.
      await click(page, "Sign out");
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in screen");
      await signIn(page, { email: SECOND.email, password: SECOND.password });
      await page.until(`[...document.querySelectorAll(".form-error")].some((e) => !e.hidden && e.textContent.includes("don't match"))`, "the old email refused");
      await signIn(page, { email: MOVED, password: SECOND.password });
      await page.until(SIGNED_IN, "signed in with the new email");
      await click(page, "Sign out");
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in screen");
    });

    await check("an account whose trial's sign-ups are used gets the plan step, and nothing of the app", async () => {
      const { page } = open!;
      await signIn(page, ENDED);
      await page.until(`document.body.innerText.includes("Choose a plan to go on") && document.body.innerText.includes("Your free trial is over") && document.body.innerText.includes("OneProfile Pro")`, "the plan step");
      await nothingShown(page, "the plan step");
      await page.shot("9-plan-step");
      await click(page, "Sign out");
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in screen");
    });

    await check("an account that accepted the terms before Hard pull is asked once, told what changed, and nothing of the app shows until it agrees", async () => {
      const { page } = open!;
      await signIn(page, EARLIER);
      await page.until(`document.querySelector(".gate-title")?.textContent === "We updated the Terms of Service and Privacy Policy"`, "the updated terms' screen");
      const said = await page.text();
      assert.match(said, /What's new: the Hard pull section\. The app fills a bank's or store's credit application and stops before it is sent\. You review it and submit it yourself\. Each one you submit is a hard credit check\./);
      assert.doesNotMatch(said, /how each site's run ended/, "site outcomes were agreed to with 2026-12: not said again");
      await nothingShown(page, "the updated terms' screen");
      await page.shot("9b-updated-terms");
      await fill(page, { agree: "on" }, "Continue");
      await page.until(SIGNED_IN, "the app, once agreed");
      assert.equal(fake.users.get(EARLIER.email)?.termsAccepted, TERMS_VERSION);
      await click(page, "Sign out");
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in screen");
      await signIn(page, EARLIER);
      await page.until(SIGNED_IN, "the app, not asked again");
      await click(page, "Sign out");
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in screen");
    });

    await check("a new account goes from Create account to its trial step, then to the app with a new empty profile", async () => {
      const { page } = open!;
      await click(page, "Create account");
      await fill(page, { email: NEW.email, password: NEW.password, agree: "on" }, "Create account");
      await page.until(`document.body.innerText.includes("Welcome to OneProfile") && document.body.innerText.includes("Free trial: 30 of 30 sign-ups left")`, "the trial step");
      assert.ok(!(await page.js<boolean>(`/\\d+ (h|min|s) left|day(s)? .*left/.test(document.body.innerText)`)), "no countdown");
      await nothingShown(page, "the trial step");
      await page.shot("10-new-account-trial");
      await click(page, "Start using OneProfile");
      await page.until(SIGNED_IN, "the new account's app");
      const profiles = await page.js<{ profiles: Array<{ name: string }> }>(`window.api.getProfiles()`);
      assert.deepEqual(profiles.profiles.map((p) => p.name), ["Profile 1"], "a new empty profile of its own");
      assert.equal(await page.js(`window.api.getProfile()`), null);
      await click(page, "Sign out");
      await page.until(`!!document.querySelector("input[name=password]")?.getClientRects().length`, "the sign-in screen");
    });

    await check("signed out, a command-line run and a spool runner read no profile and end, saying why", async () => {
      await quit();
      const skip = await commandLine(built, home, ["--skip-site", "bank-of-america", "--reason", "a test"]);
      assert.equal(skip.code, 1, skip.output);
      assert.match(skip.output, /No OneProfile account is signed in on this computer/);
      const spool = path.join(dir, "spool");
      mkdirSync(spool, { recursive: true });
      const runner = await commandLine(built, home, ["--yolo-spool", spool, "--test-mode"]);
      assert.equal(runner.code, 1, runner.output);
      assert.match(runner.output, /No OneProfile account is signed in on this computer/);
    });

    await check("the first account, signed in again, has its profile back as it was, and a command-line run uses it", async () => {
      const { page } = await launch();
      await signIn(page, MAIN);
      await page.until(`document.body.innerText.includes("Sam Sample")`, "the first account's profile");
      // Signed in, Report a problem in the sidebar sends it with the account.
      await page.js(`document.getElementById("report-open").click()`);
      await page.until(`!!document.querySelector("#report .report-log") && document.querySelector("#report .report-facts dd:nth-of-type(3)").textContent === ${JSON.stringify(MAIN.email)}`, "the report, with the account");
      await page.js(`document.querySelector("#report button[type=submit]").click()`);
      await page.until(`!!document.querySelector("#report .report-thanks")`, "the thanks");
      assert.equal(fake.reports.at(-1)?.route, "POST /reports");
      assert.equal(fake.reports.at(-1)?.user, fake.users.get(MAIN.email)?.username);
      await page.js(`document.querySelector("#report .report-dialog .primary").click()`);
      const profiles = await page.js<{ profiles: Array<{ name: string }> }>(`window.api.getProfiles()`);
      assert.equal(profiles.profiles.length, 1, "its own profile alone");
      // The app closed signed in: a command-line run opens on its sign-in and the backend's answer, as a worker's does.
      await quit();
      const skip = await commandLine(built, home, ["--skip-site", "bank-of-america", "--reason", "a test"]);
      assert.equal(skip.code, 0, skip.output);
      assert.match(skip.output, /SKIP bank-of-america left out for this profile/);
    });

    await check("offline within the day the backend last let the account in, the app opens signed in as it was", async () => {
      await fake.stop();
      stopped = true;
      const { page } = await launch();
      await page.until(`document.body.innerText.includes("Sam Sample")`, "the profile, offline");
      await page.until(SIGNED_IN, "the signed-in app, offline");
    });
  } finally {
    await quit().catch(() => undefined);
    if (!stopped) await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  }
  finish();
});

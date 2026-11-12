// The Koala and CampusHub recipes inside Electron, over local pages drawn as their sign-up forms
// are: a create the platform turns down ("Too many attempts", or CampusHub's form sent back) is
// passed on to an app that sets the platform's sites aside (AdapterContext.platformRefused), and on
// an older app (1.3.9) ends the run failed and leaves the platform's other sites untried a while,
// so its YOLO run neither clicks create on each of them nor puts them under Needs you.
import { app, BrowserWindow, session } from "electron";
import assert from "node:assert/strict";
import type { AdapterContext, SignupAdapter } from "../src/main/adapters/types";
import { Cdp } from "../src/main/cdp";
import { watchReplies } from "../src/main/siteReplies";
import { campushubSignup } from "../src/main/sites/families/campushub";
import { koalaSignup } from "../src/main/sites/families/koala";
import { testProfile } from "./profile";
import { keepInBackground } from "../src/main/background";
import { check, finish } from "./e2eChecks";

// Never in front of what the user is doing, nor in the Dock (background.ts).
keepInBackground();

const page = (body: string) => new Response(`<!doctype html><title>Sign up</title>${body}`, { headers: { "content-type": "text/html; charset=utf-8" } });

/** A Koala brand's /sign-up form, as every brand's draws it; "Join" answers `answer` (made, or Koala's limit). */
const koalaPage = (answer: "made" | "limit") => page(`
  <h1>Welcome! Sign Up Below</h1>
  <form id="signup" action="javascript:void(0)">
    <label for="first_name">First Name</label><input id="first_name" name="first_name" required>
    <label for="middle_name">Middle Name</label><input id="middle_name" name="middle_name">
    <label for="last_name">Last Name</label><input id="last_name" name="last_name" required>
    <label for="email">Email</label><input id="email" name="email" type="email" required>
    <label for="phone">Phone Number</label><input id="phone" name="phone" type="tel" required>
    <label for="password">Password</label><input id="password" name="password" type="password" required>
    <input id="terms_and_conditions" name="terms_and_conditions" type="checkbox" required>
    <label for="terms_and_conditions">By signing up, I accept the <a href="/terms">Terms and Conditions</a> and <a href="/privacy">Privacy Policy</a> of Brand</label>
    <button type="submit">Join</button>
  </form>
  <script>
    window.joined = 0;
    signup.addEventListener("submit", () => {
      window.joined++;
      ${answer === "made" ? `document.body.innerHTML = "<h1>Account successfully created.</h1>"; history.pushState({}, "", "/account");` : `signup.insertAdjacentHTML("afterbegin", "<p role=alert>Too many attempts, please wait about an hour</p>");`}
    });
  </script>`);

/** A CampusHub store's account_create.asp, its form sent back as it is when CampusHub turns it down. */
const campushubPage = () => page(`
  <h1>Create An Account</h1>
  <form id="account-create" action="javascript:void(0)">
    <label for="fEmail">Email Address</label><input id="fEmail" name="shopper_email" type="email" required>
    <label for="fEmailConfirm">Confirm Email Address</label><input id="fEmailConfirm" name="confirm_email" type="email" required>
    <label for="fPassword">Password</label><input id="fPassword" name="shopper_password" type="password" required>
    <label for="fPasswordConfirm">Confirm Password</label><input id="fPasswordConfirm" name="confirm_password" type="password" required>
    <label for="fShipFirst">First Name</label><input id="fShipFirst" name="ship_first_name" required>
    <label for="fShipLast">Last Name</label><input id="fShipLast" name="ship_last_name" required>
    <button type="submit">Create My Account</button>
  </form>
  <script>window.sent = 0; document.getElementById("account-create").addEventListener("submit", () => window.sent++);</script>`);

app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  let route: () => Response = () => koalaPage("limit");
  const partition = session.fromPartition("account-limit-e2e");
  partition.protocol.handle("https", async () => route());
  const win = new BrowserWindow({ show: false, width: 1000, height: 900, webPreferences: { sandbox: true, contextIsolation: true, session: partition } });
  const cdp = new Cdp(win.webContents, new AbortController().signal);
  cdp.attach();
  const replies = watchReplies(win.webContents);

  /**
   * Opens `adapter`'s start page and runs its fill in a real run (create clicked): an older app's
   * (`newer` false) or one that sets the platform's sites aside. What it handed off, threw, sent,
   * and whether it told the app the platform refused it.
   */
  const run = async (adapter: SignupAdapter, newer: boolean, sent: string, testRun = false) => {
    await cdp.goto(adapter.startUrl);
    const reasons: string[] = [];
    let told = 0;
    const ctx: AdapterContext = {
      cdp, profile: { ...testProfile, accountPassword: "correct horse battery" }, allowSubmit: !testRun, testRun,
      replies: (at) => replies.since(at), sending: () => replies.sending(),
      log: () => {},
      // A YOLO run's: the site is set aside there (main.ts parkAt).
      handOff: async (reason) => {
        reasons.push(reason);
        throw new Error("Set aside under Needs you");
      },
      ...(newer ? { platformRefused: () => void told++ } : {}),
    };
    let outcome: string;
    try {
      outcome = await adapter.fill(ctx);
    } catch (err) {
      outcome = `threw: ${err instanceof Error ? err.message : String(err)}`;
    }
    return { outcome, reasons, told, sent: await cdp.evaluate<number>(sent).catch(() => -1) };
  };

  await check("on a newer app, Koala's \"Too many attempts\" is handed off as before and told to the app as its limit", async () => {
    route = () => koalaPage("limit");
    const ran = await run(koalaSignup("brand-a-signup", "Brand A", "brand-a.test"), true, "window.joined");
    assert.equal(ran.sent, 1, "Join clicked once");
    assert.equal(ran.told, 1);
    assert.match(ran.reasons[0] ?? "", /^The site hasn't created the account yet\. It says: "Too many attempts, please wait about an hour"/);
  });

  await check("on an older app, Koala's \"Too many attempts\" ends the run failed, and the next brand isn't tried", async () => {
    route = () => koalaPage("limit");
    const first = await run(koalaSignup("brand-b-signup", "Brand B", "brand-b.test"), false, "window.joined");
    assert.equal(first.sent, 1);
    assert.match(first.outcome, /^threw: Koala didn't make the account, because it limits how many new accounts it makes\. Its sites are tried again from about /);
    assert.deepEqual(first.reasons, [], "not under Needs you");
    route = () => koalaPage("made");
    const next = await run(koalaSignup("brand-c-signup", "Brand C", "brand-c.test"), false, "window.joined");
    assert.equal(next.sent, 0, "Join never clicked while Koala rests");
    assert.match(next.outcome, /^threw: This site wasn't tried, because Koala stopped making new accounts at /);
    // A test run is never held back: it stops on Join, unclicked.
    const tested = await run(koalaSignup("brand-d-signup", "Brand D", "brand-d.test"), false, "window.joined", true);
    assert.equal(tested.outcome, "final-step");
    assert.equal(tested.sent, 0);
  });

  await check("on a newer app, a Koala brand that makes the account tells the app nothing", async () => {
    route = () => koalaPage("made");
    const ran = await run(koalaSignup("brand-e-signup", "Brand E", "brand-e.test"), true, "window.joined");
    assert.equal(ran.outcome, "submitted");
    assert.equal(ran.told, 0);
    assert.deepEqual(ran.reasons, []);
  });

  await check("on an older app, CampusHub's first refusal goes to the user, and the second in a row ends the run failed", async () => {
    route = campushubPage;
    const store = (n: number) => campushubSignup(`store${n}-signup`, `Store ${n}`, `https://www.store${n}.test/account_create.asp`);
    const first = await run(store(1), false, "window.sent");
    assert.equal(first.sent, 1);
    assert.match(first.reasons[0] ?? "", /^The site hasn't created the account yet\./, "one refusal may be the store's own");
    const second = await run(store(2), false, "window.sent");
    assert.match(second.outcome, /^threw: CampusHub didn't make the account, because it limits how many new accounts it makes\. Its sites are tried again from about /);
    const third = await run(store(3), false, "window.sent");
    assert.equal(third.sent, 0, "not sent while CampusHub rests");
    assert.match(third.outcome, /^threw: This site wasn't tried, because CampusHub stopped making new accounts at /);
    // A newer app counts the refusals itself: nothing is held back here, and the refusal goes to it as the site's.
    const newer = await run(store(4), true, "window.sent");
    assert.equal(newer.sent, 1);
    assert.equal(newer.told, 0, "CampusHub says nothing that tells its refusal from the store's");
    assert.match(newer.reasons[0] ?? "", /^The site hasn't created the account yet\./);
  });

  replies.stop();
  cdp.detach();
  win.destroy();
  finish();
});

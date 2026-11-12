// Drives the real step filler through test/fixture.html inside Electron.
import { app, BrowserWindow, session } from "electron";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import bankOfAmerica from "../src/main/sites/bank-of-america";
import { blockerShowing, fillOrSignedIn, handOffIfBlocked, requireSoftPullDisclosure } from "../src/main/adapters/guards";
import citi from "../src/main/sites/citi";
import chase from "../src/main/sites/chase";
import homeDepot from "../src/main/sites/home-depot";
import merrick from "../src/main/sites/merrick";
import royalCaribbean from "../src/main/sites/royal-caribbean-signup";
import target from "../src/main/sites/target-signup";
import type { Adapter, PrequalAdapter } from "../src/main/adapters/types";
import wellsFargo from "../src/main/sites/wells-fargo";
import { FORM_RULES as BARCLAYS_FORM, QUESTIONS as BARCLAYS_QUESTIONS } from "../src/main/sites/families/barclays";
import { clickButton, clickPastCovers, fillSteps, PERSONAL_FIELDS, scanPage, type PageField, type PageShape, type StepRules } from "../src/main/adapters/stepFiller";
import { classify } from "../src/main/adapters/questions";
import { clickLink } from "../src/main/adapters/kit/links";
import { closeOfferPopup } from "../src/main/adapters/kit/overlays";
import { declineCookies } from "../src/main/adapters/kit/cookieBanner";
import { followEmailedLink, PASSWORD_SET } from "../src/main/adapters/emailed";
import { withPasswordRule } from "../src/main/adapters/kit/password";
import { fillApplication } from "../src/main/adapters/kit/application";
import { enterEmail } from "../src/main/adapters/kit/emailFirst";
import type { AdapterContext, SubmitReport } from "../src/main/adapters/types";
import { needOf, type Profile } from "../src/shared/types";
import { Cdp } from "../src/main/cdp";
import { watchReplies } from "../src/main/siteReplies";
import { shopifyAccountsSignup } from "../src/main/sites/families/shopify-accounts";
import { magentoSignup } from "../src/main/sites/families/magento";
import { sfccSignup } from "../src/main/sites/families/sfcc";
import { newspackSignup } from "../src/main/sites/families/newspack";
import garnetHill from "../src/main/sites/garnethill-signup";
import { testProfile } from "./profile";
import { keepInBackground } from "../src/main/background";
import { check, finish } from "./e2eChecks";

// U.S. Bank's Cash+ card pre-approval, kept here as a fixture since the site was removed
// (2026-11: its first page reads as the card's application, and test mode can't reach its final
// page to check its disclosure). U.S. Bank's card pages offered "See if I'm pre-approved" ("See
// if you're pre-approved without affecting your credit") next to "Apply". It opens the card's application at
// onboarding.usbank.com in its pre-approval mode, which first offers to prefill from the mobile
// number and a text message; "Apply manually" skips that. Then two pages: name, contact, date of
// birth, SSN and home address ("Save & continue"), and "Just a bit more info" (housing payment,
// citizenship, income and its source, occupation, balance transfer), ending at "See if you're
// pre-approved".
const usBank = {
  id: "us-bank",
  name: "U.S. Bank",
  startUrl: "https://www.usbank.com/credit-cards/cash-plus-visa-signature-credit-card.html",
  allowedDomains: ["usbank.com"],
  softPullPhrases: ["pre-approved without affecting your credit"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^see if i['’]m pre-?approved$/i);
    await clickButton(ctx.cdp, /^apply manually$/i, 30_000);
    // The form can take a moment to replace the prefill page. Read too early, the prefill's
    // "Mobile number" (named phoneNumber, like the form's) counts as seen and the form's is skipped.
    await ctx.cdp.waitUntil(`!/\\/prove$/.test(location.pathname) && !document.querySelector('input[name="ssn"]')`, 30_000, "U.S. Bank's application form");
    return fillSteps(ctx, {
      // Not "Continue to verification", which texts a code to the mobile number.
      next: /^(save (&|and) )?continue$|^next$/i,
      submit: /^see if you['’]re pre-?approved$/i,
      maxSteps: 6, // two pages today
    });
  },
} satisfies PrequalAdapter;

/** The loan amount and purpose boxes on the first page, once it has rendered (none if it never does). */
async function loanChoices(cdp: Cdp, timeoutMs = 15_000): Promise<PageField[]> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const fields = (await scanPage(cdp)).fields.filter((f) => ["loanAmount", "loanPurpose"].includes(classify(f)?.id ?? ""));
    if (fields.length) return fields;
    await cdp.sleep(300);
  }
  return [];
}

// Upgrade's personal loan "check your rate" funnel, kept here as a fixture of the engine's split
// phone boxes, address lookup and hand-offs since the site was removed (2026-11: its footnote "When
// your loan is funded, we perform a hard inquiry" keeps a YOLO run from ever submitting it). Its
// funnel (with the amount and purpose already in the address) had three steps:
// 1. "Let's get started with some basic information": loan amount and purpose, name, home
//    address (a Google lookup), date of birth, and the phone number in three boxes; Continue.
// 2. Annual income, and optional additional income; Continue.
// 3. "Last step before you get your rate": create an account (email and password), tick the
//    agreements, and "Check Your Rate", the soft pull, which the run never clicks.
// The amount and purpose are the user's choice for each application, so the run asks for them.
const upgradeLoan = {
  id: "upgrade-loan",
  name: "Upgrade Personal Loan",
  startUrl: "https://www.upgrade.com/funnel/personal-information-1",
  allowedDomains: ["upgrade.com"],
  // Page 1 shows the first (curly quote) under Continue and the second in its footnote.
  softPullPhrases: ["won’t impact your credit score", "won't impact your credit score"],
  async fill(ctx) {
    const choices = await loanChoices(ctx.cdp);
    // The profile's amount and purpose go in as the page is filled; without them, the user picks.
    if (choices.some((f) => !f.value) && (!ctx.profile.loanAmount || !ctx.profile.loanPurpose)) {
      await ctx.handOff("Enter the loan amount and purpose you want in the panel, then click Continue in the sidebar.");
    }
    return fillSteps(ctx, {
      next: /^continue$/i,
      // The final step's button. Should another step ever show one, the run stops there too.
      submit: /^check your rate$/i,
      maxSteps: 6,
    });
  },
} satisfies PrequalAdapter;

// Never in front of what the user is doing, nor in the Dock (background.ts).
keepInBackground();

// Prequalifications since removed from the app (Regions, Truist and Mission Lane don't serve
// the profile's state), kept here as the shapes of form the engine still has to fill.
const missionLane = {
  id: "mission-lane",
  name: "Mission Lane",
  startUrl: "https://apply.missionlane.com/prequalification?inviteCode=MLPQDT8081",
  allowedDomains: ["missionlane.com"],
  softPullPhrases: ["no hit to your credit score", "no impact on my credit score"],
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^see if i(['’]ll| will) be approved$/i, maxSteps: 2 }),
} satisfies PrequalAdapter;
const regions = {
  id: "regions",
  name: "Regions",
  startUrl: "https://apply.regions.com/creditcards/",
  allowedDomains: ["regions.com"],
  softPullPhrases: ["no impact to your credit score"],
  fill: (ctx) => fillSteps(ctx, { next: /^continue$/i, submit: /^check for offers$/i, maxSteps: 6 }),
} satisfies PrequalAdapter;
const truist = {
  id: "truist",
  name: "Truist",
  startUrl: "https://creditcard.digitalcommerce.truist.com/product/dcfo",
  allowedDomains: ["truist.com"],
  softPullPhrases: ["with no impact to your credit score", "without impacting my credit score"],
  fill: (ctx) => fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, maxSteps: 2 }),
} satisfies PrequalAdapter;

const RULES: StepRules = {
  next: /^next$/i,
  skip: /^skip question$/i,
  submit: /check my eligibility|see my offers|submit/i,
};

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1000, height: 900, webPreferences: { sandbox: true, contextIsolation: true } });
  const cdp = new Cdp(win.webContents, new AbortController().signal);
  cdp.attach();
  const handOffs: string[] = [];
  const shapes: PageShape[] = [];
  const ctx: AdapterContext = {
    cdp,
    profile: testProfile,
    log: (m) => console.log(`    ${m}`),
    handOff: async (reason) => {
      handOffs.push(reason);
      // Stand in for the user answering the one question the filler can't.
      await cdp.fill("#mmn", "Smith");
    },
    recordPage: (shape) => shapes.push(shape),
  };

  const fixture = pathToFileURL(path.join(__dirname, "..", "test", "fixture.html")).href;
  const READ_FORM = `({
    progress: document.getElementById("progress").textContent,
    benefits: [...document.querySelectorAll("[data-step='1'] input")].some(i => i.checked),
    fn: fn.value, mn: mn.value, ln: ln.value,
    a1: a1.value, a1Picked: a1.dataset.picked === "1", a2: a2.value, mailing: !!window.mailingClicked,
    em: em.value, ph: ph.value, mmn: mmn.value,
    emp: document.querySelector("[name=EMPLOYMENT]:checked")?.value, occ: occ.value,
    education: document.querySelector("[name=HIGHEST_LEVEL_OF_EDUCATION]:checked")?.value ?? null,
    inc: inc.value, rent: rent.value,
    bank: document.querySelector("[name=BANK_ACCOUNT]:checked")?.value, cash: document.querySelector("[name=CASH_ADVANCE]:checked")?.value,
    us: document.querySelector("[name=US_CITIZENSHIP]:checked")?.value, other: document.querySelector("[name=SECONDARY_CITIZENSHIP]:checked")?.value,
    dob: dob.value, ssn: ssn.value, ssn2: ssn2.value,
    ssnauth: ssnauth.checked, paperless: paperless.checked,
    lang: document.querySelector("[name=COMMUNICATION_LANGUAGE]:checked")?.value,
    submitted: window.submitted,
  })`;

  await check("fills Capital One's recorded flow through every Next and stops at Check my eligibility", async () => {
    await cdp.goto(fixture);
    assert.equal(await fillSteps(ctx, RULES), "final-step");
    assert.deepEqual(await cdp.evaluate(READ_FORM), {
      progress: "10 of 10",
      benefits: false,
      fn: "Zelinda", mn: "", ln: "Quarrington",
      a1: "1 Main St, Seattle, WA 98101, USA", a1Picked: true, a2: "Apt 2", mailing: false,
      em: "test@example.com", ph: "2065550100", mmn: "Smith",
      emp: "EMP", occ: "Software Engineer", education: "BA",
      inc: "85000", rent: "1800", bank: "CAS", cash: "false",
      us: "yes", other: "no", dob: "01/15/1990", ssn: "123456789", ssn2: "123456789",
      ssnauth: true, paperless: true, lang: "en",
      submitted: false,
    });
    assert.equal(handOffs.length, 1, `expected one hand-off, got ${JSON.stringify(handOffs)}`);
    assert.match(handOffs[0] ?? "", /Mother's maiden name/);
  });

  await check("answers the other choices when the profile says so", async () => {
    const other = { ...ctx, profile: { ...testProfile, preferredLanguage: "spanish" as const, bankAccounts: "none" as const, cashAdvance: "yes" as const, employmentStatus: "self-employed" as const, usCitizen: "no" as const, otherCitizenship: "yes" as const, education: "graduate" as const } };
    await cdp.goto(fixture);
    assert.equal(await fillSteps(other, RULES), "final-step");
    const values = await cdp.evaluate<Record<string, unknown>>(READ_FORM);
    assert.deepEqual(
      { lang: values.lang, bank: values.bank, cash: values.cash, emp: values.emp, us: values.us, other: values.other, education: values.education, submitted: values.submitted },
      { lang: "es", bank: "NON", cash: "true", emp: "SEP", us: "no", other: "yes", education: "GR", submitted: false },
    );
  });

  await check("skips the education question when the profile prefers not to say", async () => {
    await cdp.goto(fixture);
    assert.equal(await fillSteps({ ...ctx, profile: { ...testProfile, education: "" } }, RULES), "final-step");
    assert.equal((await cdp.evaluate<Record<string, unknown>>(READ_FORM)).education, null);
  });

  await check("ends between page steps when the run must stop, never part way through a page", async () => {
    await cdp.goto(fixture);
    // Another computer took the session as the third page was being filled: the run ends before the fourth.
    const stop = new Error("Stopped: another computer has the session");
    let passes = 0;
    const stopping: AdapterContext = { ...ctx, checkpoint: () => {
      if (++passes > 3) throw stop;
    } };
    await assert.rejects(fillSteps(stopping, RULES), (err) => err === stop);
    const values = await cdp.evaluate<Record<string, unknown>>(READ_FORM);
    assert.deepEqual(
      { progress: values.progress, fn: values.fn, ln: values.ln, a1: values.a1, em: values.em, ph: values.ph, submitted: values.submitted },
      { progress: "4 of 10", fn: "Zelinda", ln: "Quarrington", a1: "1 Main St, Seattle, WA 98101, USA", em: "", ph: "", submitted: false },
      "the pages before were filled and moved on from; the fourth wasn't begun",
    );
  });

  await check("recorded page shapes contain no personal data", async () => {
    const recorded = JSON.stringify(shapes);
    assert.ok(shapes.length >= 10, `expected a shape per page, got ${shapes.length}`);
    for (const key of PERSONAL_FIELDS) {
      const value = String(testProfile[key]);
      if (value.length >= 3) assert.ok(!recorded.toLowerCase().includes(value.toLowerCase()), `shape leaked ${key}`);
    }
    assert.ok(recorded.includes("Residential address"), "shape lost the field labels");
  });

  await check("leaves an offers page alone", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<p>Choose your card</p>
      <label><input type="radio" name="card"> Quicksilver</label><label><input type="radio" name="card"> Savor</label>
      <button onclick="window.clicked=true">Continue</button>`));
    assert.equal(await fillSteps(ctx, RULES), "results-page");
    assert.equal(await cdp.evaluate<boolean>("!!window.clicked"), false);
  });

  await check("stops on a page with nothing it recognises", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<p>Pick a card design</p>
      <label><input type="radio" name="d"> Blue</label><label><input type="radio" name="d"> Red</label>
      <button onclick="window.clicked=true">Continue</button>`));
    assert.equal(await fillSteps(ctx, RULES), "unrecognized-page");
    assert.equal(await cdp.evaluate<boolean>("!!window.clicked"), false);
  });

  await check("reads a page whose list item button has no text, its value a number (iprefer's <li role=button>)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<form action="javascript:void(0)"><label for="fn">First name</label><input id="fn" required>
      <button type="button" onclick="document.body.innerHTML = '<p>Review</p><button>Check my eligibility</button>'">Next</button></form>
      <ol><li role="button" value="3" style="display:inline-block;width:20px;height:20px;background:#ccc"></li></ol>`));
    handOffs.length = 0;
    assert.equal(await fillSteps(ctx, RULES), "final-step");
    assert.deepEqual(handOffs, []);
  });

  await check("accepts a Discover-style lookup that keeps exactly the typed street", async () => {
    // Discover (observed live): picking a suggestion leaves just the street in the box,
    // identical to what was typed, and fills City and ZIP as separate fields.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <label for="a">Residential address</label><input id="a" name="addressOne" role="combobox" aria-autocomplete="list" required>
      <ul id="list" role="listbox"></ul>
      <div id="more" hidden><label for="c">City</label><input id="c" name="city"><label for="z">ZIP code</label><input id="z" name="zipcode"></div>
      <button id="go" onclick="window.done = a.value && c.value && z.value">Continue</button>
      <button>Check my eligibility</button>
      <script>
        a.addEventListener("keyup", () => {
          list.innerHTML = a.value.length < 3 ? "" : '<li role="option"><span>' + a.value + '</span><span>Seattle, WA, USA</span></li>';
          list.querySelector("li")?.addEventListener("click", () => { list.innerHTML = ""; more.hidden = false; c.value = "Seattle"; z.value = "98101"; });
        });
        go.addEventListener("click", () => document.body.innerHTML = window.done ? "<p>Review</p><button>Check my eligibility</button>" : document.body.innerHTML);
      </script>`));
    handOffs.length = 0;
    const discoverRules = { ...RULES, next: /^(next|continue)$/i };
    assert.equal(await fillSteps({ ...ctx, profile: { ...testProfile, addressLine2: "" } }, discoverRules), "final-step");
    assert.deepEqual(handOffs, []);
  });

  await check("handles a Carvana-style step: lookup list stays open and State only takes the keyboard", async () => {
    // Carvana (observed live): the address list stays open after a pick, City/ZIP fill but
    // State does not, and State is an ARIA dropdown that ignores mouse clicks on options.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <label for="a">Home address</label><input id="a" name="address.street" role="combobox" aria-autocomplete="list" aria-controls="list">
      <div id="list" role="listbox"></div>
      <label for="c">City</label><input id="c" name="address.city"><label for="z">ZIP code</label><input id="z" name="address.zip">
      <div id="state-label" hidden>State</div>
      <div id="st" role="combobox" tabindex="0" aria-labelledby="state-label" aria-controls="st-pop" aria-expanded="false"><span class="placeholder">State</span></div>
      <div id="st-pop" role="listbox" hidden></div>
      <button id="next" disabled>Next</button><button>Get my terms</button>
      <script>
        const states = ["AL", "AK", "OR", "WA", "WY"];
        let active = -1;
        a.addEventListener("keyup", () => {
          list.innerHTML = a.value.length < 3 ? "" : '<div role="option">' + a.value + ', Seattle, WA 98101</div>';
          list.firstChild?.addEventListener("click", () => { c.value = "Seattle"; z.value = "98101"; check(); });
        });
        const render = () => {
          st.setAttribute("aria-expanded", String(!st.hidden && !document.getElementById("st-pop").hidden));
          document.getElementById("st-pop").innerHTML = states.map((s, i) => '<div role="option" id="o' + i + '">' + s + '</div>').join("");
          st.setAttribute("aria-activedescendant", active >= 0 ? "o" + active : "");
        };
        st.addEventListener("click", () => { const pop = document.getElementById("st-pop"); pop.hidden = !pop.hidden; render(); });
        st.addEventListener("keydown", (e) => {
          const pop = document.getElementById("st-pop");
          if (e.key === "ArrowDown") { pop.hidden = false; active = Math.min(active + 1, states.length - 1); render(); }
          if (e.key === "Enter" && active >= 0) { st.innerHTML = "<span>" + states[active] + "</span>"; pop.hidden = true; render(); check(); }
        });
        const check = () => { next.disabled = !(c.value && z.value && !st.querySelector(".placeholder")); };
        next.addEventListener("click", () => { document.body.innerHTML = "<p>Review</p><button>Get my terms</button>"; window.advanced = true; });
      </script>`));
    handOffs.length = 0;
    const carvanaRules = { ...RULES, submit: /get (my )?terms/i };
    assert.equal(await fillSteps({ ...ctx, profile: { ...testProfile, addressLine2: "" } }, carvanaRules), "final-step");
    assert.deepEqual(handOffs, []);
    assert.equal(await cdp.evaluate<boolean>("!!window.advanced"), true);
  });

  // Purefy (live, 2026-10-15): one question a page, the last "What is your social security
  // number?" with only "Next", which sends the prequalification.
  const NEXT_SENDS = `<meta charset="utf-8"><div id="page"></div>
    <script>
      window.sent = false;
      const steps = [
        '<p>What is your first name?</p><label for="fn">First name</label><input id="fn"><button id="go">Next</button>',
        '<p>What is your social security number?</p><label for="ssn">Social Security number</label><input id="ssn"><p>This is a soft inquiry, and it will not affect your credit score.</p><button id="go">Next</button>',
        '<p>Gathering results.</p>',
      ];
      let at = 0;
      const show = () => { page.innerHTML = steps[at]; document.getElementById("go")?.addEventListener("click", () => { if (at === 1) window.sent = true; at++; show(); }); };
      show();
    </script>`;

  await check("a test run stops on a prequalification's step that asks the SSN, though its button reads Next (Purefy)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(NEXT_SENDS));
    handOffs.length = 0;
    const logged: string[] = [];
    const rules = { next: /^next$/i, submit: /^see my offers$/i, maxSteps: 4 };
    assert.equal(await fillSteps({ ...ctx, testRun: true, log: (m) => logged.push(m) }, rules), "final-step");
    assert.equal(await cdp.evaluate<boolean>("window.sent"), false);
    assert.equal(await cdp.evaluate<boolean>("!!document.getElementById('ssn')"), true, "the first step's Next is still clicked");
    assert.ok(logged.some((m) => /test mode: stopped at the final step/.test(m)), logged.join(" | "));
    // Outside a test run the same rules go on through it.
    await cdp.goto("data:text/html," + encodeURIComponent(NEXT_SENDS));
    await fillSteps(ctx, rules).catch(() => "");
    assert.equal(await cdp.evaluate<boolean>("window.sent"), true);
  });

  await check("a test run stops on a step whose disclosure authorizes the credit check, whatever its button (no SSN)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<form action="javascript:void(0)"><label for="fn">First name</label><input id="fn">
      <p>By clicking Continue, you authorize Example Bank to obtain your credit report for this pre-qualification.</p>
      <button id="go" onclick="window.sent = true">Continue</button></form>`));
    assert.equal(await fillSteps({ ...ctx, testRun: true }, { next: /^continue$/i, submit: /^see my offers$/i, maxSteps: 2 }), "final-step");
    assert.equal(await cdp.evaluate<boolean>("!!window.sent"), false);
  });

  await check("a test run of a sign-up stops on the step with its terms box, though its create reads Continue", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<meta charset="utf-8"><div id="page"></div>
      <script>
        const steps = [
          '<label for="em">Email</label><input id="em" type="email"><button id="go">Continue</button>',
          '<label for="pw">Create password</label><input id="pw" type="password"><input type="checkbox" id="t" required><label for="t">I agree to the Terms and Conditions</label><button id="go">Continue</button>',
          '<p>Welcome!</p>',
        ];
        let at = 0;
        const show = () => { page.innerHTML = steps[at]; document.getElementById("go")?.addEventListener("click", () => { if (at === 1) window.created = true; at++; show(); }); };
        show();
      </script>`));
    const signup = { ...ctx, testRun: true, profile: { ...testProfile, accountPassword: "Correct-Horse-9" } };
    assert.equal(await fillSteps(signup, { next: /^continue$/i, submit: /^create account$/i, signUp: true, maxSteps: 4 }), "final-step");
    assert.equal(await cdp.evaluate<boolean>("!!window.created"), false);
    assert.equal(await cdp.evaluate<boolean>("!!document.getElementById('pw')"), true, "the email step's Continue is still clicked");
  });

  await check("walks a Home Depot-style flow and stops at Check if I Prequalify", async () => {
    // Step 1 as observed live; the review and terms pages as the site's own code lays them out.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <p>See if you pre-qualify. This will not impact your credit score.</p>
      <div id="page"><button onclick="show(1)">Continue</button></div>
      <script>
        const pages = [
          "",
          '<p>Step 1 of 4</p><label for="f">First Name</label><input id="f" name="cui_first_name" autocomplete="given-name" required>' +
            '<label for="m">Middle Initial (Optional)</label><input id="m" name="cui_middle_initial" autocomplete="additional-name">' +
            '<label for="l">Last Name</label><input id="l" name="cui_last_name" autocomplete="family-name" required>' +
            '<p>Clicking "Continue" will not impact your credit score.</p><button onclick="show(2)">Continue</button>',
          '<h2>Review</h2><button>Edit</button><button>Save for Later</button><button onclick="show(3)">Continue to Terms</button>',
          '<label><input type="checkbox" id="agree" required> I have read and agree to the Terms and Conditions</label>' +
            '<button>Review My Info</button><button id="go" onclick="window.submitted = true">Check if I Prequalify</button>',
        ];
        const show = (n) => (document.getElementById("page").innerHTML = pages[n]);
      </script>`));
    const reasons: string[] = [];
    const hdCtx = { ...ctx, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await homeDepot.fill(hdCtx), "final-step");
    assert.equal(await cdp.evaluate<boolean>("!!window.submitted"), false);
    assert.equal(await cdp.evaluate<boolean>("agree.checked"), false);
    assert.deepEqual(reasons, ["It needs I have read and agree to the Terms and Conditions filled in. Then click Continue in the sidebar."]);
  });

  await check("fills Mission Lane's one-page form, leaves credit repair and call consent to the user, and stops at See if I'll be approved", async () => {
    // As recorded live: one page, nothing marked required, and a "Financial Information"
    // fieldset whose first legend belongs to the nested housing fieldset only.
    const radios = (name: string, options: string[]) =>
      options.map((o) => `<label><input type="radio" name="${name}" value="${o.replace(/\W/g, "")}"><span>${o}</span></label>`).join("");
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <p>See what you qualify for with no hit to your credit score.</p>
      <form id="f" action="javascript:void(0)">
        <fieldset><h2>Personal Information</h2>
          <label for="fn">Legal First Name</label><input id="fn" name="names.firstName">
          <label for="mi">M.I.</label><input id="mi" name="names.middleInitial">
          <label for="ln">Legal Last Name</label><input id="ln" name="names.lastName">
          <label for="dob">Date of Birth</label><input id="dob" name="dateOfBirth" placeholder="MM/DD/YYYY">
          <label for="ssn">SSN or ITIN</label><input id="ssn" name="socialSecurityNumber">
          <label for="st">Street Address</label><input id="st" name="streetAddress" autocomplete="address-line1">
          <label for="unit">Unit / Apartment #</label><input id="unit" name="unit">
          <label for="city">City</label><input id="city" name="city">
          <label for="state">State</label><select id="state" name="state"><option value=""></option><option value="OR">Oregon</option><option value="WA">Washington</option></select>
          <label for="zip">Zip Code</label><input id="zip" name="zip">
        </fieldset>
        <fieldset><h2>Financial Information</h2>
          <div><fieldset id="housing-radio-group"><legend>Do you rent or own your home?</legend><div>${radios("housing", ["Rent", "Own", "Neither"])}</div></fieldset></div>
          <div><label for="pay">Monthly Rent / Mortgage Payment</label><input id="pay" name="payment"></div>
          <div><label for="emp">Employment Status</label><select id="emp" name="employmentStatus"><option value=""></option><option value="student">Student</option><option value="employed">Employed</option><option value="self_employed">Self-Employed</option></select></div>
          <div><label for="inc">Total Annual Income</label><input id="inc" name="totalAnnualIncome"></div>
          <div><p>Which types of bank accounts do you have?</p><div>${radios("accounts", ["Checking and Savings", "Checking Only", "Savings Only", "Neither"])}</div></div>
          <div><p>If approved, would you be interested in using this card for cash advances?</p><div>${radios("cashAdvance", ["Yes", "No"])}</div></div>
          <div><fieldset><legend>Have you used credit repair services before?</legend>${radios("creditRepair", ["Yes", "No"])}</fieldset></div>
        </fieldset>
        <fieldset><h2>Contact Information</h2>
          <label for="em">Email Address</label><input id="em" name="emails.email">
          <label for="em2">Confirm Email Address</label><input id="em2" name="emails.confirmEmail">
          <label for="ph">Personal Phone Number</label><input id="ph" name="phoneNumber" type="tel">
          <label><input type="checkbox" id="ecdc" name="communicationConsent"> I have read the Electronic Communications Disclosure and Consent and agree to receive all communications electronically rather than in paper and have the ability to do so.</label>
          <label><input type="checkbox" id="tcpa" name="contactConsent"> By checking this box, I confirm that I have read and agree to the Consent to be Contacted by Telephone, Text, Email, or Postal Mail.</label>
          <p>Unable to check the boxes? <button type="button" onclick="window.agreedAll = true">Click here to agree to the disclosures above.</button></p>
        </fieldset>
        <p>By selecting See if I'll be approved, I acknowledge: No Credit Score Impact. I understand that this is a prequalification inquiry, and it will have no impact on my credit score.</p>
        <button type="submit">See if I'll be approved</button>
      </form>
      <script>window.submitted = false; f.addEventListener("submit", () => { window.submitted = true; });</script>`));
    await requireSoftPullDisclosure(cdp, missionLane);
    const reasons: string[] = [];
    const mlCtx = { ...ctx, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await missionLane.fill(mlCtx), "final-step");
    const picked = (name: string) => `document.querySelector("[name=${name}]:checked")?.value ?? null`;
    assert.deepEqual(
      await cdp.evaluate(`({
        fn: fn.value, mi: mi.value, ln: ln.value, dob: dob.value, ssn: ssn.value, st: st.value, unit: unit.value, city: city.value, state: state.value, zip: zip.value,
        housing: ${picked("housing")}, pay: pay.value, emp: emp.value, inc: inc.value,
        accounts: ${picked("accounts")}, cash: ${picked("cashAdvance")}, repair: ${picked("creditRepair")},
        em: em.value, em2: em2.value, ph: ph.value, ecdc: ecdc.checked, tcpa: tcpa.checked,
        agreedAll: !!window.agreedAll, submitted: window.submitted,
      })`),
      {
        fn: "Zelinda", mi: "", ln: "Quarrington", dob: "01/15/1990", ssn: "123456789", st: "1 Main St", unit: "Apt 2", city: "Seattle", state: "WA", zip: "98101",
        housing: "Rent", pay: "1800", emp: "employed", inc: "85000",
        accounts: "CheckingandSavings", cash: "No", repair: null,
        em: "test@example.com", em2: "test@example.com", ph: "2065550100", ecdc: true, tcpa: false,
        agreedAll: false, submitted: false,
      },
    );
    assert.deepEqual(reasons, [
      "It needs Have you used credit repair services before? and By checking this box, I confirm that I have read and agree to the Consent to be Contacted by (...) filled in. Then click Continue in the sidebar.",
    ]);
  });

  await check("fills Citi's one-page form, picks State from a button dropdown, and leaves the credit report authorization to the user", async () => {
    // Citi (observed live): one page; State is a <button role="combobox"> showing "Choose One";
    // the authorization checkbox isn't marked required, but "See offers" stays greyed out until it
    // is ticked. The site menu also has a "See If You're Pre-Qualified" button.
    const states = ["Alabama", "Alaska", "Washington", "West Virginia"];
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <a role="button" href="#" onclick="window.menu = true">See If You’re Pre-Qualified</a>
      <p>See if you’re pre-qualified for a Citi card with no impact to your credit score</p>
      <form id="f" action="javascript:void(0)">
        <label for="i0">First Name</label><input id="i0" name="cds-input-0" required>
        <label for="i1">Last Name</label><input id="i1" name="cds-input-1" required>
        <label for="em">Email</label><input id="em" name="email-input" required>
        <label for="i2">Last 4 digits of SSN or ITIN</label><input id="i2" name="cds-input-2" type="tel" maxlength="4" required>
        <label for="i3">Street Address</label><input id="i3" name="streetAddress" class="pac-target-input" autocomplete="off" required>
        <label for="i4">Apt/Suite (optional)</label><input id="i4" name="cds-input-4">
        <label for="i5">Zip Code</label><input id="i5" name="cds-input-5" type="tel" required>
        <label for="i6">City</label><input id="i6" name="cds-input-6" required>
        <label id="stateLabel" for="st">State</label>
        <button type="button" id="st" role="combobox" aria-labelledby="stateLabel" aria-expanded="false" aria-controls="st-list" required><div>Choose One</div></button>
        <ul id="st-list" role="listbox" hidden>${states.map((s) => `<li role="option">${s}</li>`).join("")}</ul>
        <fieldset><input type="checkbox" id="auth" name="cds-checkbox-0"><label for="auth">I confirm that I am at least 18 years of age (21 in Puerto Rico).
          I authorize Citi to obtain a credit report on me to determine if I am pre-qualified for any credit card offers. I understand that this will not affect my credit score.</label></fieldset>
        <button id="go" disabled>See offers</button>
      </form>
      <script>
        st.addEventListener("click", () => { st_list().hidden = !st_list().hidden; st.setAttribute("aria-expanded", String(!st_list().hidden)); });
        function st_list() { return document.getElementById("st-list"); }
        st_list().querySelectorAll("li").forEach((li) => li.addEventListener("click", () => {
          st.innerHTML = "<div>" + li.innerText + "</div>"; st_list().hidden = true; update();
        }));
        const update = () => { go.disabled = !(f.checkValidity() && auth.checked && !/Choose One/.test(st.innerText)); };
        f.addEventListener("input", update);
        f.addEventListener("submit", () => { window.submitted = true; });
      </script>`));
    const reasons: string[] = [];
    const citiCtx = { ...ctx, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await citi.fill(citiCtx), "final-step");
    assert.deepEqual(
      await cdp.evaluate(`({ fn: i0.value, ln: i1.value, em: em.value, ssn: i2.value, street: i3.value, apt: i4.value, zip: i5.value, city: i6.value,
        state: st.innerText.trim(), auth: auth.checked, submitted: !!window.submitted, menu: !!window.menu })`),
      { fn: "Zelinda", ln: "Quarrington", em: "test@example.com", ssn: "6789", street: "1 Main St", apt: "Apt 2", zip: "98101", city: "Seattle",
        state: "Washington", auth: false, submitted: false, menu: false },
    );
    assert.equal(reasons.length, 1, JSON.stringify(reasons));
    assert.match(reasons[0] ?? "", /^It needs I confirm that I am at least 18 years of age \(21 in Puerto Rico\)\. I authorize Citi to obtain a \(\.\.\.\) filled in\. Then click Continue in the sidebar\.$/);
  });

  await check("fills Chase's web-component form inside shadow roots and stops at Find my offers", async () => {
    // Chase (observed live): one page of design-system components, each keeping its label and
    // input in an open shadow root. Dropdowns are buttons opening a listbox of slotted options
    // whose text is repeated for screen readers, the SSN box shows only bullets once typed, the
    // address lookup's list stays open, and buttons repeat their text too.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <p>See if you have pre-approved offers with no impact to your credit score</p>
      <x-button text="Exit" id="exit"></x-button>
      <x-text label="First name" name="skipAppCap.name.firstName" auto="given-name"></x-text>
      <x-text label="Middle name (optional)" name="skipAppCap.name.middleName" auto="additional-name"></x-text>
      <x-text label="Last name" name="skipAppCap.name.lastName" auto="family-name"></x-text>
      <x-select label="Suffix (optional)" placeholder="None" id="suffix"><x-option label="JR"></x-option><x-option label="SR"></x-option></x-select>
      <x-text label="Street address" name="skipAppCap.address.0.addressLine1" auto="street-address" id="street"></x-text>
      <div id="pac" role="listbox"></div>
      <x-text label="Suite/apt/other (optional)" name="skipAppCap.address.0.addressLine2" auto="address-line2"></x-text>
      <x-text label="City" name="skipAppCap.address.0.addressCityName" auto="address-level2"></x-text>
      <x-select label="State" placeholder="Choose one" id="state"><x-option label="Oregon"></x-option><x-option label="Washington"></x-option><x-option label="Wyoming"></x-option></x-select>
      <x-text label="ZIP code" name="skipAppCap.address.0.addressPostalCode" auto="postal-code"></x-text>
      <x-secure label="Social Security number (SSN)" id="ssn"></x-secure>
      <x-text label="Total gross annual income" name="skipAppCap.financialInformation.incomeDetails.0.totalAnnualIncomeAmount-genericmoneyinput-input" auto="on"></x-text>
      <x-check label="I've read and agree to the above. I confirm that all the info I have given you is true." id="agree"></x-check>
      <x-button text="Find my offers" id="go"></x-button>
      <script>
        const shadow = (el, html) => { el.attachShadow({ mode: "open" }).innerHTML = html; return el.shadowRoot; };
        const said = (t) => '<span>' + t + '</span><span style="display:block;height:0;overflow:hidden">' + t + '</span>';
        customElements.define("x-text", class extends HTMLElement {
          connectedCallback() {
            const id = this.getAttribute("name").replace(/\\W/g, "-") + "-input";
            shadow(this, '<label for="' + id + '">' + this.getAttribute("label") + '</label><input id="' + id + '" name="' + this.getAttribute("name") + '" autocomplete="' + this.getAttribute("auto") + '">');
          }
          get value() { return this.shadowRoot.querySelector("input").value; }
        });
        customElements.define("x-select", class extends HTMLElement {
          connectedCallback() {
            const label = this.getAttribute("label");
            const root = shadow(this, '<label>' + label + '</label><span id="announce" hidden></span>' +
              '<button type="button" class="select select--placeholder" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="announce">' + this.getAttribute("placeholder") + '</button>' +
              '<div role="listbox" hidden><slot></slot></div>');
            const button = root.querySelector("button"), list = root.querySelector("[role=listbox]");
            const announce = () => (root.getElementById("announce").textContent = label + ", " + button.textContent);
            announce();
            button.addEventListener("click", () => { list.hidden = !list.hidden; button.setAttribute("aria-expanded", String(!list.hidden)); });
            this.addEventListener("pick", (e) => { this.value = e.detail; button.textContent = e.detail; button.classList.remove("select--placeholder"); list.hidden = true; announce(); });
          }
        });
        customElements.define("x-option", class extends HTMLElement {
          connectedCallback() {
            const label = this.getAttribute("label");
            shadow(this, '<div role="option" tabindex="-1"><div>' + label + '</div><div style="height:0;overflow:hidden">' + label + '</div></div>')
              .firstChild.addEventListener("click", () => this.dispatchEvent(new CustomEvent("pick", { detail: label, bubbles: true })));
          }
        });
        customElements.define("x-secure", class extends HTMLElement {
          connectedCallback() {
            const input = shadow(this, '<label for="tax">' + this.getAttribute("label") + '</label><input id="tax" name="skipAppCap-taxIdentifier-input" type="password" inputmode="numeric" autocomplete="off">').querySelector("input");
            this.real = "";
            input.addEventListener("input", () => {
              const kept = (input.value.match(/\\u2022/g) || []).length;
              this.real = (this.real.slice(0, kept) + input.value.replace(/\\D/g, "")).slice(0, 9);
              const m = "\\u2022".repeat(this.real.length);
              input.type = "text";
              input.value = [m.slice(0, 3), m.slice(3, 5), m.slice(5)].filter(Boolean).join("-");
            });
          }
        });
        customElements.define("x-check", class extends HTMLElement {
          connectedCallback() { shadow(this, '<input id="box" type="checkbox" aria-labelledby="text"><label id="text" for="box">' + this.getAttribute("label") + '</label>'); }
          get checked() { return this.shadowRoot.querySelector("input").checked; }
        });
        customElements.define("x-button", class extends HTMLElement {
          connectedCallback() {
            shadow(this, '<button type="button">' + said(this.getAttribute("text")) + '</button>')
              .querySelector("button").addEventListener("click", () => (window.clicked = [...(window.clicked || []), this.id]));
          }
        });
        // The address lookup lists matches as options and keeps the list open.
        street.shadowRoot.querySelector("input").addEventListener("input", (e) => {
          pac.innerHTML = '<div role="option">' + e.target.value + ', Seattle, WA, USA</div>';
        });
      </script>`));
    await requireSoftPullDisclosure(cdp, chase);
    const reasons: string[] = [];
    const chaseCtx = { ...ctx, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await chase.fill(chaseCtx), "final-step");
    const value = (label: string) => `document.querySelector('x-text[label="${label}"]').value`;
    assert.deepEqual(await cdp.evaluate(`({
      first: ${value("First name")}, middle: ${value("Middle name (optional)")}, last: ${value("Last name")},
      street: ${value("Street address")}, apt: ${value("Suite/apt/other (optional)")}, city: ${value("City")},
      zip: ${value("ZIP code")}, income: ${value("Total gross annual income")},
      suffix: suffix.value ?? null, state: state.value ?? null, ssn: ssn.real, agree: agree.checked, clicked: window.clicked ?? [],
    })`), {
      first: "Zelinda", middle: "", last: "Quarrington", street: "1 Main St", apt: "Apt 2", city: "Seattle",
      zip: "98101", income: "85000", suffix: null, state: "Washington", ssn: "123456789", agree: false, clicked: [],
    });
    // The agreement is the user's to give: named before submit even though it isn't marked required.
    assert.deepEqual(reasons, ["It needs I've read and agree to the above. I confirm that all the info I have given you is true filled in. Then click Continue in the sidebar."]);
    const lastShape = shapes.at(-1);
    assert.ok(lastShape?.buttons.includes("Find my offers"), `buttons read as ${JSON.stringify(lastShape?.buttons)}`);
    assert.ok(!lastShape?.buttons.includes("Washington"), "a dropdown's choice was recorded as a button");
  });

  await check("fills Wells Fargo's one-page form by hand, keeps the typed street when no lookup comes up, and stops at its Continue submit", async () => {
    // Wells Fargo (observed live): "Are you a Wells Fargo Online customer?" as ARIA radios (No
    // chosen; Yes swaps in a sign-on, here with its own Continue), the street box marked up as a
    // lookup that never lists anything, State as a div combobox holding its own label, the last
    // 4 of the SSN, and the soft pull authorization as an ARIA checkbox wrapping the hidden input
    // that carries its value. The form's submit says only "Continue" and is greyed out until the
    // authorization is ticked. This copy starts on Yes, as for a returning online customer.
    const states = ["Alabama", "Alaska", "Washington", "West Virginia"];
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <p>Check for prequalified credit card offers</p><p>No impact to your credit score</p>
      <h2>Sign on to prefill the form?</h2>
      <div role="radiogroup" aria-labelledby="q"><p id="q">Are you a Wells Fargo Online® customer?</p>
        <div role="radio" id="radio-undefined-existingCustomer" aria-checked="true" tabindex="0">Yes</div>
        <div role="radio" id="radio-undefined-newCustomer" aria-checked="false" tabindex="-1">No</div>
      </div>
      <div id="signon"><label for="user">Username</label><input id="user" name="username">
        <label for="pw">Password</label><input id="pw" name="password" type="password"><button type="button" onclick="window.signedOn = true">Continue</button></div>
      <form id="f" action="javascript:void(0)" hidden>
        <h2>About you</h2>
        ${[["firstName", "First name", true], ["middleInitial", "Middle initial (optional)", false], ["lastName", "Last name", true]]
          .map(([n, l, r]) => `<label id="labelfor${n}" for="OffersCustomer.${n}">${l}</label><input id="OffersCustomer.${n}" name="OffersCustomer.${n}" aria-labelledby="labelfor${n}" ${r ? 'aria-required="true" required' : ""}>`).join("")}
        <label id="labelforA1" for="OffersCustomer.addressLine1">Home/permanent address</label>
        <input id="OffersCustomer.addressLine1" name="OffersCustomer.addressLine1" autocomplete="address-line1" role="combobox" aria-controls="ul-listbox" aria-haspopup="true" aria-expanded="false" aria-autocomplete="list" aria-labelledby="labelforA1" maxlength="26" aria-required="true" required>
        <label id="labelforA2" for="OffersCustomer.addressLine2">Address line 2 (optional)</label><input id="OffersCustomer.addressLine2" name="OffersCustomer.addressLine2" aria-labelledby="labelforA2">
        <label id="labelforCity" for="OffersCustomer.cityName">City</label><input id="OffersCustomer.cityName" name="OffersCustomer.cityName" aria-labelledby="labelforCity" maxlength="18" required>
        <div data-testid="OffersCustomer.stateCode"><input type="hidden" name="OffersCustomer.stateCode" value="">
          <div tabindex="0" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-haspopup="listbox" aria-labelledby="BDTHLRIW" id="dropdown-OffersCustomer.stateCode" aria-required="true">
            <div aria-hidden="true"><label id="BDTHLRIW">State</label></div><div id="chosen"></div>
          </div>
          <ul id="st-list" role="listbox" hidden>${states.map((s) => `<li role="option">${s}</li>`).join("")}</ul>
        </div>
        <label id="labelforZip" for="OffersCustomer.zipCode">ZIP Code</label><input id="OffersCustomer.zipCode" name="OffersCustomer.zipCode" type="tel" maxlength="5" aria-labelledby="labelforZip" required>
        <label id="labelforSsn" for="OffersCustomer.socialSecurityNumber">Last 4 digits of Social Security number</label>
        <input id="OffersCustomer.socialSecurityNumber" name="OffersCustomer.socialSecurityNumber" type="tel" maxlength="4" autocomplete="off" aria-labelledby="labelforSsn" required>
        <div role="checkbox" tabindex="0" id="checkbox-OffersCustomer.consent" aria-checked="false" aria-labelledby="FDNJSPLY">
          <div aria-hidden="true" id="FDNJSPLY"><span>I authorize Wells Fargo Bank, N.A. to conduct a "soft pull" of my credit report to determine if I'm prequalified for an offer. I understand this isn't a credit card application and my credit score will not be affected.</span><span hidden>required</span></div>
          <input type="hidden" name="OffersCustomer.consent" value="false">
        </div>
        <button id="customer-info-submit-button" type="submit" disabled>Continue</button>
      </form>
      <script>
        const $ = (id) => document.getElementById(id);
        const radios = [...document.querySelectorAll("[role=radio]")];
        radios.forEach((r) => r.addEventListener("click", () => {
          radios.forEach((o) => o.setAttribute("aria-checked", String(o === r)));
          const byHand = r.id.endsWith("newCustomer");
          $("signon").hidden = byHand; $("f").hidden = !byHand;
        }));
        const st = $("dropdown-OffersCustomer.stateCode"), list = $("st-list");
        st.addEventListener("click", () => { list.hidden = !list.hidden; st.setAttribute("aria-expanded", String(!list.hidden)); });
        list.querySelectorAll("li").forEach((li) => li.addEventListener("click", () => {
          $("chosen").textContent = li.innerText; document.querySelector("[name='OffersCustomer.stateCode']").value = li.innerText; list.hidden = true; update();
        }));
        const consent = $("checkbox-OffersCustomer.consent");
        consent.addEventListener("click", () => {
          const on = consent.getAttribute("aria-checked") !== "true";
          consent.setAttribute("aria-checked", String(on)); consent.querySelector("input").value = String(on); update();
        });
        const go = $("customer-info-submit-button");
        const update = () => { go.disabled = !($("f").checkValidity() && $("chosen").textContent && consent.getAttribute("aria-checked") === "true"); };
        $("f").addEventListener("input", update);
        $("f").addEventListener("submit", () => { window.submitted = true; });
      </script>`));
    await requireSoftPullDisclosure(cdp, wellsFargo);
    const reasons: string[] = [];
    const logs: string[] = [];
    const wfCtx = {
      ...ctx,
      profile: { ...testProfile, accountPassword: "a saved password" },
      log: (m: string) => { logs.push(m); ctx.log(m); },
      handOff: async (reason: string) => void reasons.push(reason),
    };
    assert.equal(await wellsFargo.fill(wfCtx), "final-step");
    const value = (name: string) => `document.getElementById("OffersCustomer.${name}").value`;
    assert.deepEqual(
      await cdp.evaluate(`({
        byHand: document.getElementById("radio-undefined-newCustomer").getAttribute("aria-checked"),
        pw: pw.value, signedOn: !!window.signedOn,
        fn: ${value("firstName")}, mi: ${value("middleInitial")}, ln: ${value("lastName")}, street: ${value("addressLine1")}, apt: ${value("addressLine2")},
        city: ${value("cityName")}, state: document.querySelector("[name='OffersCustomer.stateCode']").value, zip: ${value("zipCode")}, ssn: ${value("socialSecurityNumber")},
        consent: document.querySelector("[name='OffersCustomer.consent']").value, submitted: !!window.submitted,
      })`),
      {
        byHand: "true", pw: "", signedOn: false,
        fn: "Zelinda", mi: "", ln: "Quarrington", street: "1 Main St", apt: "Apt 2",
        city: "Seattle", state: "Washington", zip: "98101", ssn: "6789",
        consent: "false", submitted: false,
      },
    );
    assert.ok(logs.includes("Home/permanent address: no suggestions came up, keeping it as typed"), JSON.stringify(logs));
    // The authorization is the user's to give, and the next click (Continue) is their submit.
    assert.deepEqual(reasons, [`It needs I authorize Wells Fargo Bank, N.A. to conduct a "soft pull" of my credit report to determine if I'm (...) filled in. Then click Continue in the sidebar.`]);
  });

  await check("skips Bank of America's prefill, fills its one-page form and stops at See if I prequalify", async () => {
    // Bank of America (observed live): the first page offers "Log in" and a prefill from the last
    // 4 of the SSN and a mobile number ("Next"); "Skip prefill" loads the form a moment later. Its
    // ZIP box allows 10 characters for ZIP+4 and its consent label ends in invisible word joiners.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <h1>See if you prequalify for one of our credit cards</h1>
      <h3>No credit score impact</h3><p>A soft credit check is all we need.</p>
      <button onclick="window.clicked = 'login'">Log in</button>
      <label for="p1">Social Security number (last 4 digits) *</label><input id="p1" name="txt_ssn" required>
      <label for="p2">Mobile number *</label><input id="p2" name="txt_mobile" required>
      <button onclick="window.clicked = 'prefill'">Next</button>
      <button id="skip">Skip prefill</button>
      <template id="form">
        <form id="f" action="javascript:void(0)">
          <label for="card">What kind of card are you interested in? *</label>
          <select id="card" name="cardInterestDropDown" required><option value="">Select one</option><option>Cash back</option><option>Student</option><option>No preference</option></select>
          <label for="fn">First name *</label><input id="fn" name="firstName" required>
          <label for="mn">Middle name</label><input id="mn" name="middleName">
          <label for="ln">Last name *</label><input id="ln" name="lastName" required>
          <label for="sfx">Suffix</label><select id="sfx" name="suffix"><option value=""></option><option>Junior</option></select>
          <label for="dob">Date of birth *</label><input id="dob" name="dateOfBirth" required>
          <label for="ssn">Social Security number *</label><input id="ssn" name="ssnNumber" required>
          <label for="ph">Phone number *</label><input id="ph" name="phoneNumber" required>
          <label for="em">Email address *</label><input id="em" name="emailAddress" required>
          <label for="a1">Home address *</label><input id="a1" name="addressLineOne" required>
          <label for="a2">Apartment #, suite #, etc.</label><input id="a2" name="addressLineTwo">
          <label for="city">City *</label><input id="city" name="city" required>
          <label for="st">State *</label>
          <select id="st" name="state" required><option value="">Select one</option><option value="AL">Alabama</option><option value="WA">Washington</option></select>
          <label for="zip">ZIP code * <span>Enter only 5 digits.</span></label>
          <input id="zip" name="zipExtended" inputmode="numeric" maxlength="10" pattern="^\\d{5}(-\\d{4})?$" required>
          <fieldset><legend>Are you a student? *</legend>
            <input type="radio" id="sy" name="areYouStudentRadioButton" value="Y" required><label for="sy">Yes</label>
            <input type="radio" id="sn" name="areYouStudentRadioButton" value="N"><label for="sn">No</label>
          </fieldset>
          <label for="inc">Total gross annual income * <span>Enter $ amount.</span></label><input id="inc" name="totalGrossAnnualIncome" required>
          <input type="checkbox" id="consent" name="readAndConsentCheckbox" required><label for="consent">I have read and consent to these terms.&#x2060; &#x2060;<span>*</span></label>
          <button id="go">See if I prequalify</button>
        </form>
      </template>
      <script>
        skip.addEventListener("click", () => setTimeout(() => {
          document.body.replaceChildren(document.getElementById("form").content.cloneNode(true));
          f.addEventListener("submit", () => { window.submitted = true; });
        }, 500));
      </script>`));
    await requireSoftPullDisclosure(cdp, bankOfAmerica);
    const reasons: string[] = [];
    const bofaCtx = { ...ctx, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await bankOfAmerica.fill(bofaCtx), "final-step");
    assert.deepEqual(
      await cdp.evaluate(`({ card: card.value, fn: fn.value, mn: mn.value, ln: ln.value, sfx: sfx.value, dob: dob.value, ssn: ssn.value, ph: ph.value,
        em: em.value, a1: a1.value, a2: a2.value, city: city.value, st: st.value, zip: zip.value, student: sn.checked && !sy.checked, inc: inc.value,
        consent: consent.checked, submitted: !!window.submitted, clicked: window.clicked ?? null })`),
      { card: "", fn: "Zelinda", mn: "", ln: "Quarrington", sfx: "", dob: "01/15/1990", ssn: "123456789", ph: "2065550100",
        em: "test@example.com", a1: "1 Main St", a2: "Apt 2", city: "Seattle", st: "WA", zip: "98101", student: false, inc: "85000",
        consent: false, submitted: false, clicked: null },
    );
    // The kind of card is the user's choice, the terms are theirs to accept, and an employed
    // profile doesn't say whether they also study.
    assert.deepEqual(reasons, ["It needs What kind of card are you interested in?, Are you a student? and I have read and consent to these terms filled in. Then click Continue in the sidebar."]);
  });

  await check("waits for the previous step to leave once the address changes (U.S. Bank)", async () => {
    // U.S. Bank (live, Oct 2026): "Save & continue" moves to /more-info and renders the next
    // step while the previous one stays on screen for over a second.
    await cdp.goto(fixture);
    await cdp.evaluate(`(() => {
      document.body.innerHTML = '<div id="old"><label for="fn">First name</label><input id="fn" name="firstName"><label for="dob">Date of birth</label><input id="dob" name="dob"></div><button id="save">Save &amp; continue</button>';
      window.tried = [];
      save.addEventListener("click", () => {
        history.pushState({}, "", "more-info.html");
        save.remove();
        old.querySelectorAll("input").forEach((i) => { i.value = ""; });
        document.body.insertAdjacentHTML("beforeend", '<label for="inc">Total annual income</label><input id="inc" name="totalAnnualIncome"><button id="go">See if you are pre-approved</button>');
        // Typing into the departing step would be lost: record any attempt.
        old.addEventListener("input", (e) => tried.push(e.target.name));
        setTimeout(() => old.remove(), 1500);
      });
    })()`);
    const reasons: string[] = [];
    const outcome = await fillSteps({ ...ctx, handOff: async (reason: string) => void reasons.push(reason) }, { next: /^save (&|and) continue$/i, submit: /^see if you are pre-approved$/i, maxSteps: 3 });
    assert.equal(outcome, "final-step");
    assert.deepEqual(await cdp.evaluate(`({ path: location.pathname.split("/").pop(), tried: window.tried, inc: inc.value, old: !!document.getElementById("old") })`), { path: "more-info.html", tried: [], inc: "85000", old: false });
    assert.deepEqual(reasons, []);
    const last = shapes.at(-1)!;
    assert.deepEqual(last.fields.map((f) => f.matched), ["annualIncome"]);
  });

  await check("opens U.S. Bank's pre-approval from the card page, applies manually, and stops at See if you're pre-approved", async () => {
    // U.S. Bank (recorded live, Oct 2026): the card page's "See if I'm pre-approved" opens the
    // application, which first offers to prefill by text message; "Apply manually" skips that.
    // Then "Let's get started" (Save & continue) and "Just a bit more info", whose balance transfer
    // radios sit in a fieldset with an empty legend, the question in the text beside it, and whose
    // Occupation list appears once the source of income is chosen.
    const radios = (name: string) => ["Yes", "No"].map((o, i) =>
      `<div class="usb--radio-wrapper"><input type="radio" id="${name}Choice${i + 1}" name="${name}" value="${o}" required><div class="usb--radio-label_container"><label for="${name}Choice${i + 1}">${o}</label></div></div>`).join("");
    const select = (id: string, label: string, options: string[]) =>
      `<label for="${id}">${label}</label><select id="${id}" name="${id}" required><option value="">${options[0]}</option>${options.slice(1).map((o) => `<option>${o}</option>`).join("")}</select>`;
    const text = (id: string, label: string, required = true) => `<label for="${id}">${label}</label><input id="${id}" name="${id}"${required ? " required" : ""}>`;
    await cdp.goto("data:text/html," + encodeURIComponent(`<meta charset="utf-8"><div id="page"></div>
      <script>
        const pages = {
          card: '<h1>U.S. Bank Cash+® Visa Signature® Card</h1><a href="#" role="button" id="apply">Next step: Apply</a>' +
            '<a href="#" role="button" id="pre">See if I’m pre-approved</a><p>See if you’re pre-approved without affecting your credit</p>',
          prove: '<h1>Want a quick &amp; secure way to apply?</h1><p>Prefilling won’t affect your credit.</p>${text("phoneNumber", "Mobile number")}${text("ssn", "Last 4 digits of SSN")}' +
            '<button type="button">Apply manually</button><button type="button" id="verify">Continue to verification</button>',
          start: '<h1>Let’s get started.</h1><button type="button">Login</button>' +
            '${text("firstName", "First name")}${text("middleName", "Middle name", false)}${text("lastName", "Last name")}' +
            '${select("suffix", "Suffix", ["Select suffix", "II", "III", "Jr", "Sr"])}' +
            '<label for="email">Email</label><input id="email" name="email" type="email" required><label for="phoneNumber">Mobile number</label><input id="phoneNumber" name="phoneNumber" type="tel" required>' +
            '${text("dateInputDateOfBirth", "Date of birth")}<button type="button">Show<span hidden>Date of birth</span></button>' +
            '${text("taxNumberInputSsn", "SSN")}<button type="button">Show<span hidden>SSN</span></button>' +
            '${text("address-collection-input_address1", "Street address")}${text("address-collection-input_address2", "Apt/Unit/Suite", false)}${text("address-collection-input_city", "City")}' +
            '${select("address-collection-input_state", "State", ["Choose a state", "Virginia", "Washington", "Washington D.C.", "West Virginia"])}' +
            '${text("address-collection-input_postalCode", "Zip code")}<button type="button" id="save">Save &amp; continue</button>',
          more: '<h1>Just a bit more info</h1><p>We need a few more details to see if you’re pre-approved.</p>' +
            '<h2>Housing</h2>${text("housingPayment", "Monthly housing payment")}' +
            '<div><h2>Country</h2><fieldset role="radiogroup"><legend>Are you a citizen of the United States of America?</legend><div class="usb--radio-list">${radios("usCitizenRadioGroup")}</div></fieldset></div>' +
            '<h2>Employment &amp; income</h2>${text("totalAnnualIncome", "Total annual income")}' +
            '${select("sourceOfAnnualIncome", "Source of annual income", ["Select primary source of income", "Full time employment", "Part time employment", "Pension/retirement income", "Self-employed", "Social Security"])}' +
            '<div id="occ" hidden>${select("occupation", "Occupation", ["Select an occupation", "Accountant", "Engineer", "Information Technology/Software Development", "Other"])}</div>' +
            '<div><div>Would you like to transfer a balance?</div><div>You can transfer balances* of $100 or more from up to 5 non-U.S. Bank credit cards</div>' +
            '<fieldset role="radiogroup"><legend class="usb--radio-legend"></legend><div class="usb--radio-list">${radios("btRadioGroup")}</div></fieldset><div>*Fees will apply for balance transfers</div></div>' +
            '<button type="button">Information</button><button type="button" id="go">See if you’re pre-approved</button>',
        };
        window.clicked = [];
        const show = (name) => {
          page.innerHTML = pages[name];
          window.view = name;
          page.querySelectorAll("button, a").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); clicked.push(b.id || b.innerText); }));
          if (name === "card") pre.addEventListener("click", () => setTimeout(() => show("prove"), 300));
          if (name === "prove") page.querySelector("button").addEventListener("click", () => show("start"));
          if (name === "start") save.addEventListener("click", () => {
            window.seen = { dob: dateInputDateOfBirth.value, ssn: taxNumberInputSsn.value, state: document.getElementById("address-collection-input_state").value, suffix: suffix.value };
            show("more");
          });
          if (name === "more") sourceOfAnnualIncome.addEventListener("change", () => { occ.hidden = !/employ/i.test(sourceOfAnnualIncome.value); });
        };
        show("card");
      </script>`));
    await requireSoftPullDisclosure(cdp, usBank);
    const reasons: string[] = [];
    const usbCtx = { ...ctx, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await usBank.fill(usbCtx), "final-step");
    assert.deepEqual(await cdp.evaluate(`({
      view: window.view, seen: window.seen, clicked: window.clicked,
      housing: housingPayment.value, us: document.querySelector("[name=usCitizenRadioGroup]:checked")?.value ?? null,
      income: totalAnnualIncome.value, source: sourceOfAnnualIncome.value, occupation: occupation.value,
      bt: document.querySelector("[name=btRadioGroup]:checked")?.value ?? null,
    })`), {
      view: "more", seen: { dob: "01/15/1990", ssn: "123456789", state: "Washington", suffix: "" },
      clicked: ["pre", "Apply manually", "save"],
      housing: "1800", us: "Yes", income: "85000", source: "Full time employment", occupation: "", bt: null,
    });
    // A free-text occupation doesn't pick one of the site's categories, and the balance transfer is the user's call.
    assert.deepEqual(reasons, ["It needs Occupation and Would you like to transfer a balance? You can transfer balances* of $100 or more from up to 5 (...) filled in. Then click Continue in the sidebar."]);
  });

  await check("walks Regions' three pages, leaves its attestations and confirmations to the user, and stops at Check for Offers", async () => {
    // Regions: "Check for preapproved offers" as recorded live (Oct 2026), then "Your Address"
    // and "Employment & Income" as the site's own code lays them out for preapproval. Employment
    // status starts on "Employed" and housing status on "Own/Buying"; "Confirm Income" repeats
    // the income typed above it.
    const text = (name: string, label: string, required = true, type = "text") =>
      `<label for="${name}">${label}${required ? "" : " <span>Optional</span>"}</label><input id="${name}" name="${name}" type="${type}"${required ? " required" : ""}>`;
    const box = (name: string, label: string, required = false) =>
      `<input type="checkbox" id="${name}" name="${name}"${required ? " required" : ""}><label for="${name}">${label}</label>`;
    const radios = (name: string, legend: string, options: string[]) =>
      `<fieldset><legend>${legend}</legend>${options.map((o, i) => `<input type="radio" id="${name}${i}" name="${name}" required><label for="${name}${i}">${o}</label>`).join("")}</fieldset>`;
    const select = (name: string, label: string, options: string[], required = true) =>
      `<label for="${name}">${label}</label><select id="${name}" name="${name}"${required ? " required" : ""}>${options.map((o) => `<option>${o}</option>`).join("")}</select>`;
    await cdp.goto("data:text/html," + encodeURIComponent(`<meta charset="utf-8"><div id="page"></div>
      <script>
        const pages = {
          start: '<h1>Check for preapproved offers</h1><p>Already a Regions customer? <button type="button">Log in and save time</button></p>' +
            '<ul><li>No impact to your credit score</li><li>Results in just a few moments</li></ul>' +
            '${text("firstName", "First name")}${text("middleInitial", "MI", false)}${text("lastName", "Last name")}' +
            '${select("suffix", "Suffix <span>Optional</span>", ["", "Jr", "Sr", "II"], false)}' +
            '${radios("radioUSCitizenship", "U.S. Citizenship", ["U.S. Citizen", "Non U.S. Citizen"])}${radios("radioDualCitizenship", "Dual Citizenship", ["Yes", "No"])}' +
            '${text("dateOfBirth", "Date of birth")}${text("ssn", "Social Security number", true, "password")}<button type="button">Show</button>' +
            '${text("phone", "Primary phone", true, "tel")}${box("isNotMobilePhone", "This is not a mobile phone number")}${text("email", "Email", true, "email")}' +
            '${box("isNotForeignPoliticalOfficial", "I am not a current or former foreign political official, or an associate or family member of one.", true)}' +
            '${box("hasAcceptedTerms", "I confirm that (i) I am able to view, print and/or save the Consent for Electronic Transactions, Records and Signatures, and (ii) I have read and accept the terms of this agreement.", true)}' +
            '<button type="button" id="next1">Continue</button>',
          address: '<h1>Your Address</h1>${text("currentStreetAddress", "Current street address")}${text("aptOrSuite", "Apartment/suite", false)}' +
            '${text("city", "City")}${select("state", "State", ["", "Alabama", "Washington", "West Virginia"])}${text("zip", "Zip")}' +
            '${box("isLessThanYear", "I\\u2019ve been at this address for less than a year")}${box("isMailingDifferent", "My mailing address is different from my current address")}' +
            '<button type="button" id="next2">Continue</button><button type="button">Back</button>',
          income: '<h1>Employment &amp; Income</h1>${select("employmentStatus", "Employment status", ["Employed", "Self-employed", "Retired", "Not Employed"])}' +
            '<div id="employer">${text("employerName", "Employer name")}</div>${box("isStudent", "I am a student")}' +
            '${text("totalAnnualIncome", "Total annual income")}<input type="checkbox" id="incomeConfirmation" required><label for="incomeConfirmation" id="confirmLabel">Confirm Income: $ 0.00</label>' +
            '${select("housingStatus", "Housing status", ["Own/Buying", "Rent", "Other"], false)}${text("housingMonthlyPayment", "Monthly housing payment")}' +
            '${box("acknowledgementConfirmation", "You understand this is not a credit card application. To determine your eligibility for an offer, Regions may obtain certain information from your personal credit report, but this soft inquiry should not affect your credit score. You authorize Regions to verify your income with third parties as part of this determination. Receipt of credit card offers does not guarantee account approval.", true)}' +
            '<button type="button" id="go">Check for Offers</button><button type="button">Back</button>',
        };
        window.clicked = [];
        window.seen = {};
        const show = (name) => {
          page.innerHTML = pages[name];
          window.view = name;
          page.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => clicked.push(b.id || b.innerText)));
          if (name === "start") next1.addEventListener("click", () => {
            // The site won't move on until both attestations are ticked.
            if (!isNotForeignPoliticalOfficial.checked || !hasAcceptedTerms.checked) return;
            seen.start = {
              first: firstName.value, mi: middleInitial.value, last: lastName.value, suffix: suffix.value,
              us: document.querySelector("[name=radioUSCitizenship]:checked")?.nextElementSibling.innerText ?? null,
              dual: document.querySelector("[name=radioDualCitizenship]:checked")?.nextElementSibling.innerText ?? null,
              dob: dateOfBirth.value, ssn: ssn.value, phone: phone.value, notMobile: isNotMobilePhone.checked, email: email.value,
            };
            show("address");
          });
          if (name === "address") next2.addEventListener("click", () => {
            seen.address = { street: currentStreetAddress.value, apt: aptOrSuite.value, city: city.value, state: state.value, zip: zip.value, underYear: isLessThanYear.checked, mailing: isMailingDifferent.checked };
            show("income");
          });
          if (name === "income") {
            employmentStatus.addEventListener("change", () => { employer.hidden = employmentStatus.value !== "Employed"; });
            totalAnnualIncome.addEventListener("input", () => {
              const n = Number(totalAnnualIncome.value.replace(/\\D/g, ""));
              confirmLabel.innerText = "Confirm Income: $ " + n.toLocaleString("en-US") + ".00";
            });
          }
        };
        show("start");
      </script>`));
    await requireSoftPullDisclosure(cdp, regions);
    const reasons: string[] = [];
    shapes.length = 0;
    const regionsCtx = {
      ...ctx,
      handOff: async (reason: string) => {
        reasons.push(reason);
        // Stand in for the user ticking the attestations on the first page.
        if ((await cdp.evaluate("window.view")) === "start") await cdp.evaluate("isNotForeignPoliticalOfficial.click(); hasAcceptedTerms.click()");
      },
    };
    assert.equal(await regions.fill(regionsCtx), "final-step");
    assert.deepEqual(await cdp.evaluate(`({
      view: window.view, seen: window.seen, clicked: window.clicked,
      status: employmentStatus.value, employer: employerName.value, student: isStudent.checked, income: totalAnnualIncome.value,
      confirmed: incomeConfirmation.checked, housing: housingStatus.value, payment: housingMonthlyPayment.value, ack: acknowledgementConfirmation.checked,
    })`), {
      view: "income",
      seen: {
        start: { first: "Zelinda", mi: "", last: "Quarrington", suffix: "", us: "U.S. Citizen", dual: "No", dob: "01/15/1990", ssn: "123456789", phone: "2065550100", notMobile: false, email: "test@example.com" },
        address: { street: "1 Main St", apt: "Apt 2", city: "Seattle", state: "Washington", zip: "98101", underYear: false, mailing: false },
      },
      clicked: ["next1", "next2"],
      status: "Employed", employer: "", student: false, income: "85000", confirmed: false, housing: "Rent", payment: "1800", ack: false,
    });
    assert.deepEqual(reasons, [
      "It needs I am not a current or former foreign political official, or an associate or family member of one and I confirm that (i) I am able to view, print and/or save the Consent for Electronic Transactions, (...) filled in. Then click Continue in the sidebar.",
      // The income in "Confirm Income" is the profile's, so it is named without the figure.
      "It needs Employer name, You understand this is not a credit card application. To determine your eligibility for an offer, (...), I am a student and Confirm Income: $ <annualIncome>.00 filled in. Then click Continue in the sidebar.",
    ]);
    assert.ok(!JSON.stringify(shapes).includes("85,000"), "a page shape held the income");
  });

  await check("reads a dropdown named by its own value, and options marked Selected (Wells Fargo)", async () => {
    // Wells Fargo (observed live): State's aria-labelledby names both its <label> and the value it
    // shows, both inside the combobox, and screen readers hear the chosen option as "WA Selected".
    // Here the state is already chosen, as Wells Fargo's address pick does.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <div id="st" role="combobox" tabindex="0" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="lbl val" aria-controls="list" aria-required="true">
        <div aria-hidden="true"><label id="lbl">State</label></div><div id="val" aria-hidden="true"><span>WA</span></div>
      </div>
      <ul id="list" role="listbox" hidden>
        <li role="option">Select one</li><li role="option">OR</li><li role="option" aria-selected="true">WA<span> Selected</span></li>
      </ul>
      <button>Submit</button>
      <script>
        st.addEventListener("click", () => { list.hidden = !list.hidden; });
        list.querySelectorAll("li").forEach((li) => li.addEventListener("click", () => {
          val.innerHTML = "<span>" + li.firstChild.textContent + "</span>"; list.hidden = true;
        }));
      </script>`));
    handOffs.length = 0;
    shapes.length = 0;
    assert.equal(await fillSteps(ctx, { ...RULES, next: /(?!)/ }), "final-step");
    assert.deepEqual(handOffs, []);
    assert.equal(await cdp.evaluate("val.innerText.trim()"), "WA");
    // The label is the label alone: the chosen state never lands in page shapes or hand-offs.
    assert.deepEqual(shapes.at(-1)?.fields.map((f) => f.label), ["State"]);
  });

  const SIGNUP_FORM = `
    <h1>Create an account</h1>
    <form id="f" action="javascript:void(0)">
      <label for="fn">First name</label><input id="fn" name="firstName" required>
      <label for="ln">Last name</label><input id="ln" name="lastName" required>
      <label for="em">Email address</label><input id="em" name="email" type="email" required>
      <label for="pw">Create a password</label><input id="pw" name="password" type="password" required>
      <label for="pw2">Confirm password</label><input id="pw2" name="confirmPassword" type="password" required>
      <label><input type="checkbox" id="offers" name="offers"> Email me special offers</label>
      <label><input type="checkbox" id="texts" name="sms"> I agree to receive calls and text messages at the number provided</label>
      <label><input type="checkbox" id="terms" name="terms" required> I agree to the Terms of Use and Privacy Policy</label>
      <button id="create">Create Account</button>
    </form>
    <script>window.created = 0; f.addEventListener("submit", () => { window.created++; document.body.innerHTML = "<p>Welcome! Check your email.</p>"; });</script>`;
  const SIGNUP_RULES: StepRules = { next: /(?!)/, submit: /^create (an )?account$/i, signUp: true };
  const signupProfile = { ...testProfile, accountPassword: "correct horse battery" };

  await check("creates a sign-up's account once it is filled: terms agreed, optional consents left alone", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    // Read the form as it is just before the click that creates the account.
    await cdp.evaluate(`f.addEventListener("submit", () => { window.sent = { fn: fn.value, em: em.value, pw: pw.value, pw2: pw2.value, offers: offers.checked, texts: texts.checked, terms: terms.checked }; }, { capture: true })`);
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate("({ created: window.created, sent: window.sent })"), {
      created: 1,
      sent: { fn: "Zelinda", em: "test@example.com", pw: "correct horse battery", pw2: "correct horse battery", offers: false, texts: false, terms: true },
    });
  });

  // A form that takes only passwords of letters, digits and !@#$%^&*, as Buckle's does: it says so
  // under the box once the password is sent (`refuse: "send"`) or as it is typed (`refuse: "type"`).
  const ruledForm = (refuse: "send" | "type") => `
    <h1>Create an account</h1>
    <form id="f" action="javascript:void(0)">
      <label for="em">Email address</label><input id="em" name="email" type="email" required>
      <label for="pw">Create a password</label><input id="pw" name="password" type="password" required aria-describedby="pwHelp">
      <div id="pwHelp" class="error" hidden>Password must be 8 to 32 characters with numbers, letters, or !@#$%^&*</div>
      <button id="create">Create Account</button>
    </form>
    <script>
      window.created = 0;
      const fits = () => /^[A-Za-z0-9!@#$%^&*]{8,32}$/.test(pw.value);
      const flag = () => { pw.setAttribute("aria-invalid", String(!fits())); pwHelp.hidden = fits(); };
      // Sent: what it said goes away as the box is typed in again.
      ${refuse === "type" ? 'pw.addEventListener("input", flag); pw.addEventListener("blur", flag);' : 'pw.addEventListener("input", () => { pw.removeAttribute("aria-invalid"); pwHelp.hidden = true; });'}
      f.addEventListener("submit", (event) => {
        flag();
        if (!fits()) { event.stopImmediatePropagation(); return; }
        window.created++;
        window.sent = pw.value;
        document.body.innerHTML = "<p>Welcome! Check your email.</p>";
      });
    </script>`;
  const passwords = { accountPassword: "correct horse battery", accountPasswordNoSpecial: "CorrectHorse42", accountPasswordLong: "correcthorsebatterystaple" };

  for (const refuse of ["send", "type"] as const) {
    await check(`a sign-up whose site turns the saved password down ${refuse === "send" ? "once sent" : "as it is typed"} tries the next saved password that fits what it says`, async () => {
      await cdp.goto("data:text/html," + encodeURIComponent(ruledForm(refuse)));
      const logs: string[] = [];
      const reasons: string[] = [];
      const typed: Array<string | null> = [];
      const run: AdapterContext = {
        ...ctx, profile: { ...signupProfile, ...passwords }, allowSubmit: true,
        log: (line) => void logs.push(line), handOff: async (reason) => void reasons.push(reason), passwordTyped: (variant) => void typed.push(variant),
      };
      assert.equal(await fillSteps(run, SIGNUP_RULES), "submitted");
      assert.deepEqual(reasons, []);
      assert.deepEqual(await cdp.evaluate("({ created: window.created, sent: window.sent })"), { created: 1, sent: "CorrectHorse42" });
      assert.equal(typed.at(-1), "no-special");
      assert.ok(logs.includes("The site turned down your main password (it says: Password must be 8 to 32 characters with numbers, letters, or !@#$%^&*), so trying your password without special characters"), logs.join("\n"));
      for (const value of Object.values(passwords)) assert.ok(!logs.join("\n").includes(value), logs.join("\n"));
    });
  }

  await check("a sign-up whose site wants 15 or more characters and a special character tries the long password with one", async () => {
    const form = ruledForm("send")
      .replace("Password must be 8 to 32 characters with numbers, letters, or !@#$%^&*", "Password must be at least 15 characters and contain at least one special character")
      .replace("/^[A-Za-z0-9!@#$%^&*]{8,32}$/", "/^(?=.*[^A-Za-z0-9]).{15,}$/");
    await cdp.goto("data:text/html," + encodeURIComponent(form));
    const logs: string[] = [];
    const reasons: string[] = [];
    const typed: Array<string | null> = [];
    // Made up: a short main one with a symbol, and the same with "!" made 15 or more characters.
    const four = { ...passwords, accountPassword: "Horsebattery1?", accountPasswordLong: "", accountPasswordLongSpecial: "Horsebattery12!" };
    const run: AdapterContext = {
      ...ctx, profile: { ...signupProfile, ...four }, allowSubmit: true,
      log: (line) => void logs.push(line), handOff: async (reason) => void reasons.push(reason), passwordTyped: (variant) => void typed.push(variant),
    };
    assert.equal(await fillSteps(run, SIGNUP_RULES), "submitted");
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate("({ created: window.created, sent: window.sent })"), { created: 1, sent: four.accountPasswordLongSpecial });
    assert.equal(typed.at(-1), "long-special");
    assert.ok(logs.some((l) => /^The site turned down your main password \(it says: .*\), so trying your long password with a special character$/.test(l)), logs.join("\n"));
    for (const value of Object.values(four).filter(Boolean)) assert.ok(!logs.join("\n").includes(value), logs.join("\n"));
  });

  await check("a sign-up tries another saved password only once, never where the site declares its rule, and else hands the box over", async () => {
    const attempt = async (profile: Profile, extra: Partial<AdapterContext> = {}) => {
      await cdp.goto("data:text/html," + encodeURIComponent(ruledForm("send")));
      const logs: string[] = [];
      const reasons: string[] = [];
      const run: AdapterContext = { ...ctx, profile, allowSubmit: true, log: (line) => void logs.push(line), handOff: async (reason) => void reasons.push(reason), ...extra };
      assert.equal(await fillSteps(run, SIGNUP_RULES), "submitted");
      return { logs, reasons, created: await cdp.evaluate<number>("window.created") };
    };
    // None of the others fits: no retry.
    const none = await attempt({ ...signupProfile, ...passwords, accountPasswordNoSpecial: "", accountPasswordLong: "correct horse battery staple" });
    assert.equal(none.created, 0);
    assert.match(none.reasons[0] ?? "", /^The site hasn't created the account yet\./);
    assert.ok(none.logs.some((l) => /^The site turned down your main password \(it says: .*\), and none of your other saved passwords fits that$/.test(l)), none.logs.join("\n"));
    // A site with a declared rule: what it picked was already the only one that fits.
    const ruled = await attempt({ ...signupProfile, ...passwords }, { passwordRule: "Example takes only some passwords" });
    assert.equal(ruled.created, 0);
    assert.ok(!ruled.logs.some((l) => /so trying/.test(l)), ruled.logs.join("\n"));
    // Only the main one saved: as before.
    const one = await attempt(signupProfile);
    assert.equal(one.created, 0);
    assert.ok(!one.logs.some((l) => /turned down/.test(l)), one.logs.join("\n"));
  });

  await check("says the site's password rule where no saved password fits it, its create button waiting for one (Unity by Hard Rock)", async () => {
    // Its create button stays greyed out until both password boxes are filled.
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace('<button id="create">', '<button id="create" disabled>') + `<script>f.addEventListener("input", () => { create.disabled = !(pw.value && pw2.value); });</script>`));
    const reasons: string[] = [];
    const ruled = withPasswordRule({ ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => {
      reasons.push(reason);
      throw new Error("parked");
    } }, /^[a-z]{1,4}$/, "Example takes only passwords of 1 to 4 small letters");
    await fillSteps(ruled, SIGNUP_RULES).catch(() => "");
    assert.equal(reasons[0], "It needs Create a password and Confirm password filled in. Example takes only passwords of 1 to 4 small letters, and none of your saved passwords is one, so choose one for this site. Then click Continue in the sidebar.");
    // Boxes the site doesn't mark required, its button greyed out until they are filled (Hard Rock's).
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace(/ type="password" required/g, ' type="password"').replace('<button id="create">', '<button id="create" disabled>') + `<script>f.addEventListener("input", () => { create.disabled = !(pw.value && pw2.value); });</script>`));
    reasons.length = 0;
    await fillSteps(ruled, SIGNUP_RULES).catch(() => "");
    assert.match(reasons[0] ?? "", /Your profile has no answer for: Create a password, Confirm password[^.]*\. Example takes only passwords of 1 to 4 small letters, and none of your saved passwords is one, so choose one for this site\./);
  });

  await check("a sign-up test run stops on the create button, and a prequalification never agrees to terms", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM));
    const signupCtx = { ...ctx, profile: signupProfile, handOff: async () => {} };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "final-step");
    assert.deepEqual(await cdp.evaluate("({ created: window.created, terms: terms.checked })"), { created: 0, terms: true });
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM));
    assert.equal(await fillSteps({ ...signupCtx, allowSubmit: true }, { ...SIGNUP_RULES, signUp: false }), "final-step");
    assert.deepEqual(await cdp.evaluate("({ created: window.created, terms: terms.checked })"), { created: 0, terms: false });
  });

  await check("fills date part boxes the site flags until the whole date is in (United, Samsung)", async () => {
    // Each part is flagged invalid as it is left while another part is still empty.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <h1>Create an account</h1>
      <form id="f" action="javascript:void(0)">
        <label for="em">Email address</label><input id="em" name="email" type="email" required>
        <label for="pw">Create a password</label><input id="pw" name="password" type="password" required>
        <fieldset><legend>Date of birth</legend>
          <label for="mo">Month</label><select id="mo" required><option value="">Month</option>${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join("")}</select>
          <label for="dd">Day</label><input id="dd" inputmode="numeric" maxlength="2" required>
          <label for="yy">Year</label><input id="yy" inputmode="numeric" maxlength="4" required>
        </fieldset>
        <button id="create">Create Account</button>
      </form>
      <script>
        const parts = [mo, dd, yy];
        const judge = () => { const whole = parts.every((p) => p.value); for (const p of parts) p.setAttribute("aria-invalid", String(!whole && p.value !== "")); };
        for (const p of parts) p.addEventListener("blur", judge);
      </script>`));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "final-step");
    assert.deepEqual(reasons, []);
    const [y, m, d] = signupProfile.dateOfBirth.split("-");
    assert.deepEqual(await cdp.evaluate("({ mo: mo.value, dd: dd.value, yy: yy.value, invalid: [mo, dd, yy].some((p) => p.getAttribute('aria-invalid') === 'true') })"),
      { mo: String(Number(m)), dd: d, yy: y, invalid: false });
  });

  await check("fills a month and day box that drop a leading zero as it is typed, the day flagged until the year is in (Nike)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <h1>Create an account</h1>
      <form id="f" action="javascript:void(0)">
        <label for="em">Email address</label><input id="em" name="email" type="email" required>
        <label for="mo">Birth month</label><input id="mo" name="month" inputmode="numeric" maxlength="2" required>
        <label for="dd">Birth day</label><input id="dd" name="day" inputmode="numeric" maxlength="2" required>
        <label for="yy">Birth year</label><input id="yy" name="year" inputmode="numeric" maxlength="4" required>
        <button id="create">Create Account</button>
      </form>
      <script>for (const p of [mo, dd]) p.addEventListener("input", () => { p.value = p.value.replace(/^0+(?=\\d)/, ""); });
        // The day is flagged until the year is in.
        dd.addEventListener("blur", () => dd.setAttribute("aria-invalid", String(!yy.value)));
        yy.addEventListener("input", () => dd.setAttribute("aria-invalid", "false"));</script>`));
    const reasons: string[] = [];
    const profile = { ...signupProfile, dateOfBirth: "1990-01-05" };
    assert.equal(await fillSteps({ ...ctx, profile, handOff: async (reason: string) => void reasons.push(reason) }, SIGNUP_RULES), "final-step");
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate("({ mo: mo.value, dd: dd.value, yy: yy.value })"), { mo: "1", dd: "5", yy: "1990" });
  });

  await check("a sign-up unticks optional marketing boxes the site ticks, and keeps required and other boxes", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <h1>Create an account</h1>
      <form id="f" action="javascript:void(0)">
        <label for="fn">First name</label><input id="fn" name="firstName" required>
        <label for="em">Email address</label><input id="em" name="email" type="email" required>
        <label for="pw">Create a password</label><input id="pw" name="password" type="password" required>
        <label><input type="checkbox" id="offers" name="offers" checked> Sign up for emails to receive a special offer</label>
        <label><input type="checkbox" id="news" name="news" checked> Subscribe to our newsletter. See our Privacy Policy.</label>
        <label><input type="checkbox" id="rewards" name="rewards" checked required> I agree to the Rewards Terms and to receive marketing emails</label>
        <label><input type="checkbox" id="alerts" name="alerts" checked> Sign me up for text alerts. I agree to the Terms of Use</label>
        <label><input type="checkbox" id="kmsi" name="kmsi" checked> Keep me signed in</label>
        <button id="create">Create Account</button>
      </form>`));
    const logs: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, handOff: async () => {}, log: (line: string) => void logs.push(line) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "final-step");
    assert.deepEqual(await cdp.evaluate("({ offers: offers.checked, news: news.checked, rewards: rewards.checked, alerts: alerts.checked, kmsi: kmsi.checked })"),
      { offers: false, news: false, rewards: true, alerts: true, kmsi: true });
    assert.ok(logs.some((l) => /^Sign up for emails to receive a special offer: an optional marketing box the site had ticked, so it is unticked$/.test(l)), logs.join("\n"));
    assert.ok(logs.some((l) => /^I agree to the Rewards Terms .*: a box the site requires that agrees to its terms and also signs up for marketing, so it is ticked$/.test(l)), logs.join("\n"));
    assert.ok(logs.some((l) => /^Sign me up for text alerts.*: a marketing box that may be required/.test(l)), logs.join("\n"));
  });

  await check("a sign-up fills the page again when the site ticks a marketing box again (O'Reilly)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <h1>Create an account</h1>
      <form id="f" action="javascript:void(0)">
        <label><input type="checkbox" id="offers" name="offers" checked> Email me special offers</label>
        <label for="em">Email address</label><input id="em" name="email" type="email" required>
        <label for="pw">Create a password</label><input id="pw" name="password" type="password" required>
        <button id="create">Create Account</button>
      </form>
      <script>window.reticked = 0; pw.addEventListener("input", () => { if (!window.reticked++) offers.checked = true; });</script>`));
    const logs: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, handOff: async () => {}, log: (line: string) => void logs.push(line) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "final-step");
    assert.equal(await cdp.evaluate("offers.checked"), false);
    assert.ok(logs.includes("Email me special offers: the site ticked it again, so the page is filled again"), logs.join("\n"));
  });

  await check("a sign-up ticks a marketing box again when the create button goes away without it", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <h1>Create an account</h1>
      <form id="f" action="javascript:void(0)">
        <label for="em">Email address</label><input id="em" name="email" type="email" required>
        <label for="pw">Create a password</label><input id="pw" name="password" type="password" required>
        <label><input type="checkbox" id="offers" name="offers" checked> Email me special offers</label>
        <button id="create">Create Account</button>
      </form>
      <script>offers.addEventListener("change", () => { create.hidden = !offers.checked; });</script>`));
    const logs: string[] = [];
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, handOff: async (reason: string) => void reasons.push(reason), log: (line: string) => void logs.push(line) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "final-step");
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate("({ offers: offers.checked, hidden: create.hidden })"), { offers: true, hidden: false });
    assert.ok(logs.includes("Email me special offers: the page shows no button to go on with it unticked, so it is ticked again"), logs.join("\n"));
  });

  await check("a sign-up ticks a marketing box again when the create button stays greyed out without it", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <h1>Create an account</h1>
      <form id="f" action="javascript:void(0)">
        <label for="em">Email address</label><input id="em" name="email" type="email" required>
        <label for="pw">Create a password</label><input id="pw" name="password" type="password" required>
        <label><input type="checkbox" id="offers" name="offers" checked> Email me special offers</label>
        <button id="create">Create Account</button>
      </form>
      <script>offers.addEventListener("change", () => { create.disabled = !offers.checked; });</script>`));
    const logs: string[] = [];
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, handOff: async (reason: string) => void reasons.push(reason), log: (line: string) => void logs.push(line) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "final-step");
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate("({ offers: offers.checked, disabled: create.disabled })"), { offers: true, disabled: false });
    assert.ok(logs.some((l) => l === 'Email me special offers: "Create Account" stays greyed out with it unticked, so it is ticked again'), logs.join("\n"));
  });

  await check("fills only an open modal dialog, not the page behind it (Sephora)", async () => {
    // Sephora (observed live): the sign-up dialog opens over a page whose footer has its own
    // "Sign up for emails" box and button. Citi keeps 1x1 aria-hidden "dialogs" as focus traps.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <footer><label for="news">Sign up for emails</label><input id="news" name="newsletterEmail" type="email" required><button>Sign Up</button></footer>
      <div role="dialog" aria-modal="true" aria-hidden="true" tabindex="-1" style="width:1px;height:1px"></div>
      <div role="dialog" aria-modal="true" style="position:fixed;inset:40px;background:#fff">${SIGNUP_FORM}</div>
      <div role="dialog" aria-modal="true" aria-hidden="true" tabindex="-1" style="width:1px;height:1px"></div>`));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, { ...SIGNUP_RULES, submit: /^(create account|sign up)$/i }), "final-step");
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate("({ news: news.value, em: em.value, created: window.created })"), { news: "", em: "test@example.com", created: 0 });
  });

  await check("fills a create form whose new password is marked as a saved one, never the sign-in form beside it", async () => {
    // Express, StubHub and Vivid Seats mark their new password autocomplete="current-password",
    // as Overstock's sign-in form beside its create form does; trivago's only box is a
    // "Create password" marked the same.
    const signIn = `<form id="login"><h2>Sign in</h2><label for="le">Email</label><input id="le" type="email" name="loginEmail">
      <label for="lp">Password</label><input id="lp" type="password" autocomplete="current-password"><button type="button">Sign in</button></form>`;
    const create = `<form id="join" action="javascript:void(0)"><h2>Create an account</h2>
      <label for="fn">First name</label><input id="fn" name="firstname" required>
      <label for="em">Email</label><input id="em" type="email" required>
      <label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required>
      <button type="button">Create account</button></form>`;
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, handOff: async (reason: string) => void reasons.push(reason) };
    await cdp.goto("data:text/html," + encodeURIComponent(signIn + create));
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "final-step");
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate("({ le: le.value, lp: lp.value, fn: fn.value, em: em.value, pw: pw.value })"),
      { le: "", lp: "", fn: "Zelinda", em: testProfile.email, pw: "correct horse battery" });
    await cdp.goto("data:text/html," + encodeURIComponent(`<form action="javascript:void(0)"><h1>Create your account</h1>
      <label for="pw">Create password</label><input id="pw" type="password" autocomplete="current-password"><button type="button">Continue</button></form>`));
    assert.equal(await fillSteps(signupCtx, { ...SIGNUP_RULES, submit: /^continue$/i }), "final-step");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("pw.value"), "correct horse battery");
    // Nothing on the page tells it from a sign-in form but the site file (StepRules.newPassword).
    await cdp.goto("data:text/html," + encodeURIComponent(`<form action="javascript:void(0)"><h1>Create password</h1>
      <label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password"><button type="button">Continue</button></form>`));
    assert.equal(await fillSteps(signupCtx, { ...SIGNUP_RULES, submit: /^continue$/i, newPassword: "input#pw" }), "final-step");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("pw.value"), "correct horse battery");
  });

  await check("never stops a test run on an email-first create step it filled nothing on, its form read as a sign-in form (Trust & Will)", async () => {
    // Trust & Will (recorded live, Oct 2026): "Your email" and "Continue", with the password box
    // the form shows next already in it, hidden, marked as a saved one: the form reads as a sign-in
    // form, so nothing on the page is the sign-up's to fill.
    await cdp.goto("data:text/html," + encodeURIComponent(`<h1>Create Your Account</h1><form action="javascript:void(0)">
      <label for="em">Your email</label><input id="em" type="email" name="email">
      <input id="pw" type="password" autocomplete="current-password" hidden>
      <button type="button" onclick="window.clicked = (window.clicked || 0) + 1">Continue</button></form>`));
    const reasons: string[] = [];
    const testRun = { ...ctx, profile: signupProfile, handOff: async (reason: string) => { reasons.push(reason); throw new Error("handed off"); } };
    await assert.rejects(fillSteps(testRun, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 }), /handed off/);
    assert.deepEqual(reasons, [`Nothing on this page was filled: "Your email" is in a form that reads as a sign-in form (it has a box for an existing account's password), which a sign-up never fills. Fill it in the panel, then click Continue in the sidebar.`]);
    assert.deepEqual(await cdp.evaluate("({ em: em.value, clicked: window.clicked ?? 0 })"), { em: "", clicked: 0 });
  });

  await check("never clicks Next on an email-first step it filled nothing on, its form read as a sign-in form (JamBase)", async () => {
    // JamBase (recorded live, Oct 2026): "Email *" (user_login) and "Continue", whose form holds the
    // password box a known email gets, hidden; here its Continue opens the create step whatever
    // was typed, which a test run would otherwise fill and stop on, the email never typed.
    await cdp.goto("data:text/html," + encodeURIComponent(`<form id="f" action="javascript:void(0)"><h1>Join / Log In</h1>
      <label for="em">Email *</label><input id="em" name="user_login" required>
      <input id="pw" type="password" name="user_pass" autocomplete="current-password" hidden>
      <button type="button" id="go">Continue</button></form>
      <script>go.onclick = () => { window.sent = em.value; document.body.innerHTML = '<form action="javascript:void(0)"><p>Let\\'s create your account to get started.</p>'
        + '<label for="fn">First name</label><input id="fn" required><label for="ln">Last name</label><input id="ln" required>'
        + '<label for="np">Password</label><input id="np" type="password" autocomplete="new-password" required><button type="button">Create account</button></form>'; };</script>`));
    const reasons: string[] = [];
    const testRun = { ...ctx, profile: signupProfile, handOff: async (reason: string) => { reasons.push(reason); throw new Error("handed off"); } };
    await assert.rejects(fillSteps(testRun, { next: /^continue$/i, submit: /^create account$/i, signUp: true, maxSteps: 3 }), /handed off/);
    assert.deepEqual(reasons, [`Nothing on this page was filled: "Email" is in a form that reads as a sign-in form (it has a box for an existing account's password), which a sign-up never fills. Fill it in the panel, then click Continue in the sidebar.`]);
    assert.equal(await cdp.evaluate("window.sent ?? null"), null);
  });

  await check("never stops a test run on a create step when the run filled nothing at all, its boxes none the profile answers", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<h1>Sign up</h1><form action="javascript:void(0)">
      <label for="q">Favorite band</label><input id="q" name="favorite">
      <button type="button">Create account</button></form>`));
    const reasons: string[] = [];
    const testRun = { ...ctx, profile: signupProfile, handOff: async (reason: string) => { reasons.push(reason); throw new Error("handed off"); } };
    await assert.rejects(fillSteps(testRun, SIGNUP_RULES), /handed off/);
    assert.deepEqual(reasons, [`Nothing on this page was filled: none of its boxes ("Favorite band") is one your profile answers. Fill it in the panel, then click Continue in the sidebar.`]);
  });

  await check("hands a refused sign-up back to the user instead of calling it sent", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace(
      'f.addEventListener("submit", () => { window.created++;',
      'f.addEventListener("submit", () => { window.created++; em.setAttribute("aria-invalid", "true"); return;',
    )));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.equal(await cdp.evaluate("window.created"), 1);
    assert.deepEqual(reasons, [`The site hasn't created the account yet. Fix anything it highlighted and click "Create Account" in the panel yourself, then click Continue in the sidebar.`]);
  });

  await check("fails a sign-up whose site draws its create form anew, empty, with each click, after three clicks", async () => {
    // As a React form mounted again: new ids (useId's) each time, so the form reads as new each
    // time, and nothing said. The run once clicked it again for every pass it had, minutes on end.
    await cdp.goto("data:text/html," + encodeURIComponent(`<h1>Create an account</h1><div id="root"></div><script>
      window.created = 0;
      let n = 0;
      function draw() {
        n++;
        root.innerHTML = \`<form id="f" action="javascript:void(0)">
          <label for="fn-\${n}">First name</label><input id="fn-\${n}" name="firstName" required>
          <label for="em-\${n}">Email address</label><input id="em-\${n}" name="email" type="email" required>
          <label for="pw-\${n}">Create a password</label><input id="pw-\${n}" name="password" type="password" required>
          <button>Create Account</button></form>\`;
        f.addEventListener("submit", () => { window.created++; draw(); });
      }
      draw();
    </script>`));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    await assert.rejects(fillSteps(signupCtx, SIGNUP_RULES), /^Error: The site kept showing its create page after 3 clicks on "Create Account", so the account wasn't made$/);
    assert.equal(await cdp.evaluate("window.created"), 3);
    assert.deepEqual(reasons, []);
  });

  await check("stops a sign-up as an existing account when the site says so beside the form it keeps showing (Furniture Row)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<div id="msg"></div>` + SIGNUP_FORM.replace(
      'f.addEventListener("submit", () => { window.created++;',
      'f.addEventListener("submit", () => { window.created++; msg.innerHTML = "<p role=alert>A user already exists with the given Username and Email. Forgot your Username/Password?</p>"; return;',
    )));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, { ...SIGNUP_RULES, form: "form" }), "existing-account");
    assert.deepEqual(reasons, []);
  });

  await check("counts a sign-up made where the site says so over the form it keeps showing (Bulk Reef Supply, AccuRadio, Parking Access)", async () => {
    for (const message of ["Thank you for registering with Example.", "Success! Sign up complete. Welcome!", "Success! Your account has been created."]) {
      await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace(
        'f.addEventListener("submit", () => { window.created++;',
        `f.addEventListener("submit", () => { window.created++; f.insertAdjacentHTML("afterbegin", "<p role=alert>${message}</p>"); return;`,
      )));
      const reasons: string[] = [];
      const logs: string[] = [];
      const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, log: (line: string) => void logs.push(line), handOff: async (reason: string) => void reasons.push(reason) };
      assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted", message);
      assert.equal(await cdp.evaluate("window.created"), 1);
      assert.deepEqual(reasons, [], message);
      assert.ok(logs.some((l) => l.includes(`the site made the account (it says: "${message}")`)), logs.join(" / "));
    }
  });

  await check("counts a sign-up made where the site's own wording for it shows over the form it keeps showing (Pinterest's onboarding)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace(
      'f.addEventListener("submit", () => { window.created++;',
      'f.addEventListener("submit", () => { window.created++; f.insertAdjacentHTML("afterbegin", "<h2>Nice to meet you! What\'s your name?</h2>"); return;',
    )));
    const reasons: string[] = [];
    const logs: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, log: (line: string) => void logs.push(line), handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, { ...SIGNUP_RULES, madeText: /\bnice to meet you!/i }), "submitted");
    assert.equal(await cdp.evaluate("window.created"), 1);
    assert.deepEqual(reasons, []);
    assert.ok(logs.some((l) => l.includes(`the site made the account (it says: "Nice to meet you!")`)), logs.join(" / "));
  });

  await check("opens the link a sign-up emails and sets the password on the page it opens (TASCAM)", async () => {
    const page = "data:text/html," + encodeURIComponent(`<h1>Set Password</h1>
      <form id="f" action="javascript:void(0)">
        <label for="p1">New password</label><input id="p1" type="password" required>
        <label for="p2">Confirm password</label><input id="p2" type="password" required>
        <button type="submit">Set Password</button>
      </form>
      <script>window.set = 0; f.addEventListener("submit", () => { if (p1.value && p1.value === p2.value) { window.set++; document.body.innerHTML = "<h1>Your password is set</h1>"; } });</script>`);
    const email = { kind: "link" as const, read: async () => ({ found: page }) };
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, email, handOff: async () => {} };
    assert.equal(await followEmailedLink(signupCtx, /^set password$/i), PASSWORD_SET);
    assert.equal(await cdp.evaluate("window.set"), 1);
  });

  await check("sets the saved password, not the site's generated one, on WordPress's set-password page (#pass1 revealed)", async () => {
    // As wp-login.php?action=rp: user-profile.js shows the generated password in pass1 as text.
    const page = "data:text/html," + encodeURIComponent(`<form name="resetpassform" id="f" action="javascript:void(0)">
        <label for="pass1">New password</label>
        <input type="password" data-reveal="1" data-pw="Generated-Kx81!zq" name="pass1" id="pass1" class="input password-input" value="" autocomplete="new-password">
        <button type="button" class="wp-hide-pw" aria-label="Hide password">Hide</button>
        <input type="submit" id="wp-submit" value="Save Password">
      </form>
      <script>window.saved = null; pass1.value = pass1.dataset.pw; pass1.type = "text";
        f.addEventListener("submit", () => { window.saved = pass1.value; document.body.innerHTML = "<p>Your password has been reset.</p>"; });</script>`);
    const email = { kind: "link" as const, read: async () => ({ found: page }) };
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, email, handOff: async () => {} };
    assert.equal(await followEmailedLink(signupCtx, /^(save|reset) password$/i), PASSWORD_SET);
    assert.equal(await cdp.evaluate("window.saved"), signupProfile.accountPassword);
  });

  await check("stops a sign-up whose create button the site answers with an existing account (Best Buy, Azamara, Costa, Dell)", async () => {
    for (const reply of ["An account with this email already exists. Please sign in or use a different email address.", "We found some errors. A user with this Primary email already exists", "This email address appears to be associated with an existing account. If the email address is indeed yours, request a new password.", "The email address you have entered is already registered with Dell. Please sign in with password or OTP."]) {
      await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace(
        'f.addEventListener("submit", () => { window.created++;',
        `f.addEventListener("submit", () => { window.created++; f.insertAdjacentHTML("afterbegin", "<p role=alert>${reply}</p>"); return;`,
      )));
      const reasons: string[] = [];
      const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
      assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "existing-account", reply);
      assert.deepEqual(reasons, []);
    }
  });

  {
    // The form posts to the site's own API, which turns it down; the page shows nothing about it.
    const replySession = session.fromPartition("site-replies-e2e");
    let reply = { status: 400, body: "" };
    replySession.protocol.handle("https", (request) => new URL(request.url).pathname === "/api/register"
      ? new Response(reply.body, { status: reply.status, headers: { "content-type": "application/json" } })
      : new Response(SIGNUP_FORM.replace(
        'f.addEventListener("submit", () => { window.created++;',
        'f.addEventListener("submit", () => { window.created++; fetch("/api/register", { method: "POST", body: JSON.stringify({ email: em.value }) }); return;',
      ), { headers: { "content-type": "text/html; charset=utf-8" } }));
    const replyWin = new BrowserWindow({ show: false, width: 1000, height: 900, webPreferences: { sandbox: true, contextIsolation: true, session: replySession } });
    const cases: Array<[string, { status: number; body: string }, string, RegExp | null]> = [
      ["a field it refuses (Crate & Barrel)", { status: 400, body: JSON.stringify({ errors: [{ field: "phone", message: "Please enter a valid phone number." }], email: testProfile.email }) }, "submitted", /^The site hasn't created the account yet\. It answered: "Please enter a valid phone number\." Fix anything/],
      ["a failed CAPTCHA (OXO)", { status: 200, body: JSON.stringify({ success: false, message: "reCAPTCHA verification failed" }) }, "parked", /down as a bot check \(it answered: "reCAPTCHA verification failed"\)/],
      ["a bot manager's bare 403 (Ashley)", { status: 403, body: "" }, "parked", /down as a bot check \(it answered: "a bare 403"\)/],
      ["a bot manager's Access Denied (Choice Hotels)", { status: 403, body: JSON.stringify({ errors: [{ message: "Access Denied" }] }) }, "parked", /down as a bot check \(it answered: "Access Denied"\)/],
      ["an existing account", { status: 409, body: JSON.stringify({ error: "An account with this email address already exists." }) }, "existing-account", null],
      ["an existing account by its user id (Universal Studios Hollywood)", { status: 409, body: JSON.stringify({ error: "Conflict", message: "An account with that user id already exists" }) }, "existing-account", null],
      ["an existing account, in Laravel's words (Black Bear Diner)", { status: 422, body: JSON.stringify({ message: "The email has already been taken.", errors: { email: ["The email has already been taken."] } }) }, "existing-account", null],
      ["an existing account by its email or phone (Papa Murphy's)", { status: 401, body: JSON.stringify({ code: "account.uniqueness_conflict", message: "There’s already an account associated with this email address or phone number." }) }, "existing-account", null],
      ["an existing account by its username and email (Furniture Row)", { status: 409, body: JSON.stringify({ code: "COR-007", message: "A user already exists with the given Username and Email." }) }, "existing-account", null],
      ["an existing account, its email already there (Parking Access)", { status: 400, body: JSON.stringify({ message: "Error! Email address already exists. Enter another email address or login to access your account." }) }, "existing-account", null],
      ["a field it refuses by its name (World Market, on SFCC)", { status: 200, body: JSON.stringify({ action: "Account-SubmitRegistration", fields: { dwfrm_profile_customer_phone: "This phone number is already in use." }, aFieldErrors: [] }) }, "submitted", /^The site hasn't created the account yet\. It answered: "This phone number is already in use\." Fix anything/],
      ["the new account in its reply, the form still showing (Furniture Row)", { status: 200, body: JSON.stringify({ customer: { id: 4021, login: "x", registrationDate: "2026-10-12" } }) }, "submitted", null],
      ["201 Created with the new user's id (Ocean State Job Lot)", { status: 201, body: JSON.stringify({ customerAccount: { userId: 7 }, accessToken: "t", userId: 7 }) }, "submitted", null],
      ["a reply that names nothing made", { status: 200, body: JSON.stringify({ data: {}, meta: { feedback: [] } }) }, "submitted", /^The site hasn't created the account yet\. Fix anything/],
    ];
    for (const [what, answer, outcome, said] of cases) {
      await check(`says what the site's reply to the create button said, when the page stays put: ${what}`, async () => {
        reply = answer;
        const replyCdp = new Cdp(replyWin.webContents, new AbortController().signal);
        replyCdp.attach();
        const watch = watchReplies(replyWin.webContents);
        try {
          await replyCdp.goto("https://www.example.test/register");
          const reasons: string[] = [];
          const logs: string[] = [];
          const run: AdapterContext = {
            ...ctx, cdp: replyCdp, profile: signupProfile, allowSubmit: true, replies: (at) => watch.since(at), log: (line) => void logs.push(line),
            handOff: async (reason) => {
              reasons.push(reason);
              if (/bot check/.test(reason)) throw new Error("parked");
            },
          };
          const got = await fillSteps(run, SIGNUP_RULES).catch((err: Error) => (err.message === "parked" ? "parked" : Promise.reject(err)));
          assert.equal(got, outcome);
          if (said) assert.match(reasons[0] ?? "", said);
          else assert.deepEqual(reasons, []);
          // The log names the request and what its reply said, never the email it echoes.
          assert.ok(logs.some((l) => l.includes(`"Create Account" with POST www.example.test/api/register ${answer.status}`)), logs.join(" / "));
          assert.ok(!logs.join(" ").includes(testProfile.email));
        } finally {
          watch.stop();
          replyCdp.detach();
        }
      });
    }
    replyWin.destroy();
    replySession.protocol.unhandle("https");
  }

  await check("hands off a sign-up whose create button the site answers with Access Denied (Dillard's)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace(
      'f.addEventListener("submit", () => { window.created++;',
      'f.addEventListener("submit", () => { window.created++; document.title = "Access Denied"; document.body.innerHTML = "<h1>Access Denied</h1><p>You don\'t have permission to access this server.</p>"; return;',
    )));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => {
      reasons.push(reason);
      throw new Error("parked");
    } };
    await assert.rejects(fillSteps(signupCtx, SIGNUP_RULES), /parked/);
    assert.match(reasons[0] ?? "", /Access Denied page, so the account wasn't created/);
  });

  await check("leaves a sticky header that a scrolled box slides under alone (Frontgate)", async () => {
    // The header's promo strip has a cross of its own; it is not a pop-up over the form.
    const header = `<header style="position:sticky;top:0;height:120px;background:#eee;z-index:2"><p>Free shipping today <button aria-label="Close" onclick="window.promoClosed = true">X</button></p></header>`;
    await cdp.goto("data:text/html," + encodeURIComponent(`${header}<div style="height:40px"></div>${SIGNUP_FORM}<div style="height:2000px"></div><script>scrollTo(0, 60)</script>`));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.equal(await cdp.evaluate("!!window.promoClosed"), false);
  });

  await check("closes Attentive's text-offers frame that takes the focus from a sign-up's form, then fills it (La-Z-Boy)", async () => {
    // The frame opens over the page and takes the focus; Escape in it closes it, as it does live.
    const frame = `<iframe id="attentive_creative" style="position:fixed;inset:0;width:100%;height:100%;border:0" srcdoc="<input id=phone autofocus><script>phone.focus(); addEventListener('keydown', (e) => e.key === 'Escape' && parent.postMessage('close', '*'))</script>"></iframe>
      <script>addEventListener("message", () => document.getElementById("attentive_creative").remove()); setTimeout(() => document.getElementById("attentive_creative").focus(), 300)</script>`;
    await cdp.goto("data:text/html," + encodeURIComponent(`${SIGNUP_FORM}${frame}`));
    await cdp.sleep(800);
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.created"), 1);
  });

  await check("types a phone box's number key by key, for a mask that counts only typed digits (Caesars, Michaels)", async () => {
    // The mask keeps the digits it saw typed; the site checks those, not the box, once it is sent.
    const phone = `<label for="ph">Phone number</label><input id="ph" name="phone" type="tel" required>
      <script>window.digits = ""; ph.addEventListener("keydown", (e) => { if (/^\\d$/.test(e.key)) window.digits += e.key; else if (e.key === "Backspace") window.digits = window.digits.slice(0, -1); });</script>`;
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM
      .replace('<button id="create">', `${phone}<button id="create">`)
      .replace('f.addEventListener("submit", () => { window.created++;', 'f.addEventListener("submit", () => { if (window.digits.length !== 10) { ph.setAttribute("aria-invalid", "true"); return; } window.created++;')));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.created"), 1);
  });

  await check("closes a cookie banner over the link and button a site clicks to reach its form (Sally Beauty, Samsung)", async () => {
    const banner = `<div id="onetrust-banner-sdk" style="position:fixed;left:0;right:0;top:0;height:200px;background:#eee">Cookies <button aria-label="Close" onclick="this.parentElement.remove()">X</button></div>`;
    await cdp.goto("data:text/html," + encodeURIComponent(`${banner}<p style="margin-top:80px"><a href="#register" onclick="window.linked = true">Create account</a> <button onclick="window.pressed = true">Sign in</button></p>`));
    await clickLink(cdp, /^create account$/i);
    await clickButton(cdp, /^sign in$/i);
    assert.deepEqual(await cdp.evaluate("[!!window.linked, !!window.pressed, !!document.getElementById('onetrust-banner-sdk')]"), [true, true, false]);
  });

  await check("types a phone number slower into a mask that drops keys typed too fast (Teva)", async () => {
    // Keeps a digit only once 100 ms have passed since the last it kept, and no pasted text.
    const phone = `<label for="ph">* Phone Number</label><input id="ph" name="phone" type="tel">
      <script>let last = 0; ph.addEventListener("beforeinput", (e) => { if (!e.data) return; const now = performance.now(); if (e.data.length > 1 || now - last < 100) e.preventDefault(); else last = now; });</script>`;
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM
      .replace('<button id="create">', `${phone}<button id="create">`)
      .replace('f.addEventListener("submit", () => { window.created++;', 'f.addEventListener("submit", () => { if (ph.value.length !== 10) return; window.created++;')));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.equal(await cdp.evaluate("window.created"), 1);
  });

  await check("closes Attentive's text-offers frame without pressing Escape on the page's own dialog as the frame fades (Yankee Candle)", async () => {
    // The form is in a dialog that closes on Escape; the frame closes on its first Escape and
    // stays laid out, out of reach of the focus, for two seconds as it fades.
    await cdp.goto("data:text/html," + encodeURIComponent(`<div id="dlg" role="dialog"><label for="fn">First name</label><input id="fn"></div>
      <iframe id="attentive_creative" style="position:fixed;inset:0;width:100%;height:100%;border:0" srcdoc="<input id=phone autofocus><script>phone.focus(); addEventListener('keydown', (e) => e.key === 'Escape' && parent.postMessage('close', '*'))</script>"></iframe>
      <script>
        addEventListener("keydown", (e) => { if (e.key === "Escape") dlg.remove(); });
        addEventListener("message", () => { const f = document.getElementById("attentive_creative"); f.inert = true; f.blur(); document.body.focus(); f.style.opacity = "0"; setTimeout(() => f.remove(), 2000); });
        setTimeout(() => document.getElementById("attentive_creative").focus(), 300);
      </script>`));
    assert.equal(await closeOfferPopup(ctx, 5000), true);
    await cdp.sleep(2500);
    assert.equal(await cdp.evaluate("!!document.getElementById('dlg')"), true);
    assert.equal(await cdp.evaluate("!!document.getElementById('attentive_creative')"), false);
  });

  await check("leaves Attentive's small teaser bubble alone, pressing no Escape on the page's dialog (Yankee Candle)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<div id="dlg" role="dialog"><label for="fn">First name</label><input id="fn"><button autofocus>Create Account</button></div>
      <div style="position:fixed;left:0;bottom:0;width:100vw;height:0"><iframe id="attentive_creative" style="width:186px;height:60px;border:0" srcdoc="<p>15% off</p>"></iframe></div>
      <script>addEventListener("keydown", (e) => { if (e.key === "Escape") dlg.remove(); });</script>`));
    await closeOfferPopup(ctx, 2000);
    assert.equal(await cdp.evaluate("!!document.getElementById('dlg')"), true);
  });

  await check("closes Attentive's text-offers frame that opens partway through a form and takes the focus, then answers again (Aeropostale)", async () => {
    // The frame opens once the first box is typed into.
    const frame = `<script>let opened = false; fn.addEventListener("input", () => { if (opened) return; opened = true;
        document.body.insertAdjacentHTML("beforeend", '<iframe id="attentive_creative" style="position:fixed;inset:0;width:100%;height:100%;border:0" srcdoc="<input id=phone><script>addEventListener(\\'keydown\\', (e) => e.key === \\'Escape\\' && parent.postMessage(\\'close\\', \\'*\\'))<\\/script>"></iframe>');
        const f = document.getElementById("attentive_creative"); f.addEventListener("load", () => f.contentWindow.phone.focus()); });
      addEventListener("message", () => document.getElementById("attentive_creative").remove());</script>`;
    await cdp.goto("data:text/html," + encodeURIComponent(`${SIGNUP_FORM}${frame}`));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.created"), 1);
  });

  await check("closes Attentive's text-offers frame that opens over the create button, then creates the account (La-Z-Boy)", async () => {
    // The frame opens once the terms box is ticked, the last before the button is clicked.
    const frame = `<script>let opened = false; terms.addEventListener("change", () => { if (opened) return; opened = true;
        document.body.insertAdjacentHTML("beforeend", '<iframe id="attentive_creative" style="position:fixed;inset:0;width:100%;height:100%;border:0" srcdoc="<script>addEventListener(\\'keydown\\', (e) => e.key === \\'Escape\\' && parent.postMessage(\\'close\\', \\'*\\'))<\\/script>"></iframe>'); });
      addEventListener("message", () => document.getElementById("attentive_creative").remove());</script>`;
    await cdp.goto("data:text/html," + encodeURIComponent(`${SIGNUP_FORM}${frame}`));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.equal(await cdp.evaluate("window.created"), 1);
  });

  await check("leaves a sign-up dialog over the page's own boxes open (Costa)", async () => {
    // The page's search box sits under the dialog, which has a cross of its own.
    const form = SIGNUP_FORM.replace('<form', '<div id="dialog" style="position:fixed;inset:0;background:#fff;overflow:auto"><button aria-label="Close" onclick="dialog.remove()">X</button><form').replace("</form>", "</form></div>");
    await cdp.goto("data:text/html," + encodeURIComponent(`<input aria-label="Search" style="position:absolute;top:40px;left:40px">${form}`));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.equal(await cdp.evaluate("window.created"), 1);
  });

  await check("closes a banner covering a sign-up's create button, then creates the account (Calphalon, Aeropostale)", async () => {
    // A cookie banner fixed over the bottom of the window, where the button is, with a cross that
    // closes it beside "Manage Preferences"; and a spin-the-wheel offer over the page.
    // Each is laid over the button alone, so the rest of the form fills as usual.
    const over = `<script>const r = create.getBoundingClientRect(); const c = document.getElementById("cover"); Object.assign(c.style, { position: "fixed", left: "0", right: "0", top: (r.top - 10) + "px", height: (r.height + 20) + "px", background: "#eee" });</script>`;
    for (const cover of [
      `<div id="cover" class="cookie-banner">We use cookies. <button>Manage Preferences</button> <button aria-label="Close" onclick="this.parentElement.remove()">\u00d7</button></div>${over}`,
      `<div id="cover" class="spin-wheel-popup"><button>SPIN</button> <span class="modal-close" role="button" style="display:inline-block;width:24px;height:24px" onclick="this.parentElement.remove()"></span></div>${over}`,
    ]) {
      await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace("</form>", `</form>${cover}`)));
      const reasons: string[] = [];
      const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
      assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
      assert.deepEqual(reasons, []);
      assert.equal(await cdp.evaluate("window.created"), 1);
    }
  });

  await check("hides an ad or banner over the create button that has no way to close it, else clicks it by script, then creates the account (Memphis Flyer, SharkNinja, Staples)", async () => {
    const at = (style: string) => `<script>const r = create.getBoundingClientRect(); const c = document.getElementById("cover"); Object.assign(c.style, { left: "0", width: "100%", top: (r.top - 10 + scrollY) + "px", height: (r.height + 20) + "px", border: "0", background: "#eee", zIndex: "9", ${style} });</script>`;
    for (const [what, cover, log] of [
      ["an ad's frame laid over it", `<iframe id="cover" class="ad-slot" srcdoc="<p>Advertisement</p>"></iframe>${at('position: "absolute"')}`, /^Hid an ad or banner/],
      ["a fixed banner with no close button", `<div id="cover" class="exponea-banner">Get 10% off today</div>${at('position: "fixed", top: "0"')}`, /^Hid an ad or banner/],
      ["a box of the page laid over it", `<div id="cover">Chat with us</div>${at('position: "absolute"')}`, /^Clicked the form's button by script/],
    ] as const) {
      await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace("</form>", `</form>${cover}`)));
      // The fixed banner sits where the button is once the page has scrolled to it.
      await cdp.evaluate(`void (create.scrollIntoView({ block: "center", behavior: "instant" }), document.getElementById("cover").style.position === "fixed" && Object.assign(document.getElementById("cover").style, { top: (create.getBoundingClientRect().top - 10) + "px" }))`);
      const reasons: string[] = [];
      const logs: string[] = [];
      const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, log: (m: string) => void logs.push(m), handOff: async (reason: string) => void reasons.push(reason) };
      assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted", what);
      assert.deepEqual(reasons, [], what);
      assert.equal(await cdp.evaluate("window.created"), 1, what);
      assert.ok(logs.some((l) => log.test(l)), `${what}: ${logs.join(" | ")}`);
    }
  }, 180_000);

  await check("sends a CleanTalk page's form no sooner than 10 s after it loaded, and none once CleanTalk listed the profile's address (Kew Labs, Chaffree)", async () => {
    const cleantalk = SIGNUP_FORM.replace("</form>", `<input type="hidden" name="ct_checkjs" value="0"></form><script>window.loadedAt = performance.now();</script>`).replace("window.created++;", "window.created++; window.sentAt = performance.now();");
    await cdp.goto("data:text/html," + encodeURIComponent(cleantalk));
    const logs: string[] = [];
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, log: (m: string) => void logs.push(m), handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.equal(await cdp.evaluate("window.created"), 1);
    assert.ok((await cdp.evaluate<number>("window.sentAt")) >= 10_000, "sent 10 s or more after the page loaded");
    assert.ok(logs.some((l) => /waiting \d+ s, as CleanTalk refuses a form sent too soon/.test(l)), logs.join(" | "));
    assert.deepEqual(reasons, []);
    // Listed: the form is filled but never sent, the run stopped with why.
    await cdp.goto("data:text/html," + encodeURIComponent(cleantalk));
    const stop = new Error("parked");
    const parked: string[] = [];
    const listedCtx = { ...signupCtx, cleantalkListed: () => "Chaffree", handOff: async (reason: string) => {
      parked.push(reason);
      throw stop;
    } };
    await assert.rejects(fillSteps(listedCtx, SIGNUP_RULES), stop);
    assert.equal(await cdp.evaluate("window.created"), 0);
    assert.match(parked[0] ?? "", /^CleanTalk, the anti-spam service this site uses, lists this profile's email address as a spam sender \(Chaffree said "Sender blacklisted"\)/);
  }, 180_000);

  await check("never hides nor clicks past a bot check's box over a button (Aerin's PerimeterX frame)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<button id="go" onclick="window.clicked = true">Continue</button>
      <div id="px-captcha" style="position:fixed;left:0;top:0;width:100%;height:100%;background:#fff"><iframe title="Human verification challenge" style="width:300px;height:100px;border:0"></iframe></div>`));
    await assert.rejects(clickPastCovers(cdp, "#go"), /off screen or covered/);
    assert.equal(await cdp.evaluate("window.clicked || false"), false);
    assert.equal(await cdp.evaluate(`getComputedStyle(document.getElementById("px-captcha")).visibility`), "visible");
  });

  {
    // The notice and the survey are laid over the button alone, the offer over the whole form.
    const over = `<script>const r = create.getBoundingClientRect(); const c = document.getElementById("cover"); Object.assign(c.style, { position: "fixed", left: "0", right: "0", top: (r.top - 10) + "px", height: (r.height + 20) + "px", background: "#eee" });</script>`;
    const names = ["Rooms To Go", "TrustArc", "Venetian", "Norwegian", "Bloomingdale's"];
    for (const [i, cover] of [
      // Rooms To Go: a cookie notice with only "OK" and "Cookie Settings".
      `<div id="cover" class="onetrust-banner">We use cookies and similar technologies. <button onclick="this.parentElement.remove()">OK</button> <button>Cookie Settings</button></div>${over}`,
      // TrustArc's cookie bar, declined with its "Required Only".
      `<div id="cover" class="truste-consent-track">This site uses cookies. <button onclick="window.accepted = true">Accept Cookies</button> <button onclick="this.parentElement.remove()">Required Only</button></div>${over}`,
      // Venetian: TrustArc's bar with only "CONTINUE TO SITE" and "MANAGE PREFERENCES".
      `<div id="cover" class="truste-consent-track">This website uses cookies, pixels, and similar technologies. <button onclick="this.parentElement.remove()">CONTINUE TO SITE</button> <button>MANAGE PREFERENCES</button></div>${over}`,
      // Norwegian: a survey invitation over the form, answered "No".
      `<div id="cover" role="dialog">Will you help us by completing a short survey? <button>YES</button> <button onclick="this.parentElement.remove()">NO</button></div>${over}`,
      // Bloomingdale's: an email offer over the whole form, with an email box of its own.
      `<div role="dialog" style="position:fixed;inset:0;background:#fff"><button aria-label="Close" onclick="this.parentElement.remove()">X</button><p>Get 15% off when you sign up for emails.</p><input type="email" placeholder="Enter email address here"><button>Subscribe now</button></div>`,
    ].entries()) {
      await check(`closes a cookie notice, a survey or an email offer over a sign-up's form, then creates the account (${names[i]})`, async () => {
      await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace("</form>", `</form>${cover}`)));
      const reasons: string[] = [];
      const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
      assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
      assert.deepEqual(reasons, []);
      assert.equal(await cdp.evaluate("window.created"), 1);
      assert.equal(await cdp.evaluate("!!window.accepted"), false);
      });
    }
  }

  await check("closes an email offer that opens as the form is filled, over its create button, then creates the account (Star Furniture)", async () => {
    const offer = `<div class="modal-popup" role="dialog" aria-modal="true" style="position:fixed;inset:0;background:#fff"><button aria-label="Close" onclick="this.parentElement.remove()">X</button><p>Register to win a $1,000 gift certificate</p><input type="email" placeholder="Email"><button>Register to Win</button></div>`;
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace("</form>", `</form><script>terms.addEventListener("change", () => setTimeout(() => document.body.insertAdjacentHTML("beforeend", ${JSON.stringify(offer)}), 50), { once: true });</script>`)));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.created"), 1);
  });

  await check("hands a sign-up's required question to the user, then creates the account", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace(
      '<button id="create">',
      '<label for="pet">Favorite pet name</label><input id="pet" name="pet" required><button id="create">',
    )));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => {
      reasons.push(reason);
      await cdp.fill("#pet", "Rex");
    } };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.deepEqual(reasons, ["It needs Favorite pet name filled in. Then click Continue in the sidebar."]);
    assert.equal(await cdp.evaluate("window.created"), 1);
  });

  // Sephora's shape: a dialog asks for the email, Continue shows the rest, "Join Now" creates the
  // account (agreeing to the terms by the click: no terms box). Birthday is a Month and a Day dropdown.
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const EMAIL_FIRST_SIGNUP = `
    <label for="news">Sign up for Sephora Emails</label><input id="news" name="email" type="email" required><button>Sign Up</button>
    <div role="dialog" aria-modal="true">
      <form id="f" action="javascript:void(0)">
        <label for="em">Email Address</label><input id="em" name="email" type="email" required>
        <div id="more" hidden>
          <label for="fn">First Name</label><input id="fn" name="firstName" required>
          <label for="ln">Last Name</label><input id="ln" name="lastName" required>
          <label for="pw">Password (6 to 12 characters)</label><input id="pw" name="password" type="password" required>
          <label for="ph">Phone Number</label><input id="ph" name="mobilePhone" type="tel">
          <label><input type="checkbox" id="texts" name="isMarketingEnabled"> Sign me up for Sephora marketing text alerts.</label>
          <fieldset><p>Enter your birthday to receive a free gift every year.</p>
            <select id="mo" name="biRegMonth" autocomplete="bday-month" required><option></option><option></option>${months.map((m) => `<option>${m}</option>`).join("")}</select><label for="mo">Month</label>
            <select id="dy" name="biRegDay" autocomplete="bday-day" required><option></option><option></option>${Array.from({ length: 31 }, (_, i) => `<option>${i + 1}</option>`).join("")}</select><label for="dy">Day</label>
          </fieldset>
          <label for="zip">ZIP/Postal Code (optional)</label><input id="zip" name="zipCode">
          <label><input type="checkbox" id="ssi" name="isSSIEnabled"> Keep me signed in</label>
          <p>By clicking "Join Now" you agree to TERMS OF USE and BEAUTY INSIDER TERMS.</p>
          <button id="join" disabled>Join Now</button>
        </div>
        <button type="button" id="cont">Continue</button>
      </form>
    </div>
    <script>
      window.created = 0;
      cont.addEventListener("click", () => { more.hidden = false; cont.remove(); });
      f.addEventListener("input", () => { join.disabled = !(fn.value && ln.value && pw.value && mo.selectedIndex > 1 && dy.selectedIndex > 1); });
      f.addEventListener("change", () => f.dispatchEvent(new Event("input")));
      f.addEventListener("submit", () => {
        window.sent = { em: em.value, fn: fn.value, pw: pw.value, mo: mo.value, dy: dy.value, texts: texts.checked, ssi: ssi.checked };
        window.created++;
      });
    </script>`;
  const EMAIL_FIRST_RULES: StepRules = { next: /^continue$/i, submit: /^join now$/i, signUp: true };

  await check("walks an email-first sign-up, picks the birthday month and day, and stops on Join Now in a test run (Sephora)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(EMAIL_FIRST_SIGNUP));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, EMAIL_FIRST_RULES), "final-step");
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate("({ created: window.created, mo: mo.value, dy: dy.value, texts: texts.checked, ssi: ssi.checked, join: join.disabled })"), {
      created: 0, mo: "January", dy: "15", texts: false, ssi: false, join: false,
    });
    await cdp.goto("data:text/html," + encodeURIComponent(EMAIL_FIRST_SIGNUP));
    assert.equal(await fillSteps({ ...signupCtx, allowSubmit: true }, EMAIL_FIRST_RULES), "submitted");
    assert.deepEqual(await cdp.evaluate("({ created: window.created, sent: window.sent })"), {
      created: 1,
      sent: { em: "test@example.com", fn: "Zelinda", pw: "correct horse battery", mo: "January", dy: "15", texts: false, ssi: false },
    });
  });

  await check("a sign-up test run whose create button stays greyed out hands off rather than reporting ready", async () => {
    // The site wants something the filler can't see (here, the birthday has no autocomplete tokens or wording).
    await cdp.goto("data:text/html," + encodeURIComponent(EMAIL_FIRST_SIGNUP.replace(/ autocomplete="bday-(month|day)" required/g, "")));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, handOff: async (reason: string) => void reasons.push(reason) };
    await assert.rejects(fillSteps(signupCtx, { ...EMAIL_FIRST_RULES, maxSteps: 1 }), /more pages than expected/);
    assert.equal(reasons[0], '"Join Now" is still greyed out, so the site wants something else on this page. Fill it in the panel, then click Continue in the sidebar.');
    assert.equal(await cdp.evaluate("window.created"), 0);
  });

  // Royal Caribbean's recorded page shape: a sign-in form whose "Create an account" swaps in the
  // sign-up form. Its web components keep the birthday month and day only once each dropdown is
  // left, label the three parts under one "Date of birth" label tied to none of them, and hide
  // the terms checkbox's input over a styled box. Its create button reads "Continue".
  const ROYAL_CARIBBEAN = `
    <div id="app">
      <label for="si-em">Email Address</label><input id="si-em" name="email" type="email" required>
      <label for="si-pw">Password</label><input id="si-pw" name="password" type="password" required>
      <button type="button">Sign in</button>
      <button type="button" id="create-link">Create an account</button>
    </div>
    <script>
      const option = (v) => "<option>" + v + "</option>";
      customElements.define("rc-date", class extends HTMLElement {
        connectedCallback() {
          const root = this.attachShadow({ mode: "open" });
          const months = ["January", "February", "March"].map(option).join("");
          const days = Array.from({ length: 31 }, (_, i) => option(i + 1)).join("");
          root.innerHTML = '<div class="input-text"><div class="group"><div class="selects">' +
            '<select id="input-select-month" name="input-select-month" aria-label="Month" required><option value="" disabled selected hidden>Month</option>' + months + '</select>' +
            '<select id="input-select-day" name="input-select-day" aria-label="Day" required><option value="" disabled selected hidden>Day</option>' + days + '</select></div>' +
            '<input id="input-text-year" name="input-text-year" type="number" aria-label="Year" placeholder="Year" required></div>' +
            '<label for="input-text">Date of birth</label></div>';
          window.dob = {};
          for (const [id, part] of [["input-select-month", "month"], ["input-select-day", "day"], ["input-text-year", "year"]]) {
            root.getElementById(id).addEventListener("blur", (e) => { window.dob[part] = e.target.value; });
          }
        }
      });
      customElements.define("rc-check", class extends HTMLElement {
        connectedCallback() {
          const root = this.attachShadow({ mode: "open" });
          const name = this.getAttribute("name");
          root.innerHTML = '<style>.box{display:flex;align-items:center}input{position:absolute;opacity:0;margin:0;min-width:22px;min-height:22px}span{min-width:22px;min-height:22px;border:1px solid}</style>' +
            '<div class="box"><input type="checkbox" role="checkbox"><span></span><label for="input-checkbox"><slot></slot></label></div>';
          const input = root.querySelector("input");
          input.setAttribute("aria-label", name);
          input.name = name;
          this.input = input;
        }
      });
      window.created = 0;
      document.getElementById("create-link").addEventListener("click", () => {
        app.innerHTML = '<form id="f" action="javascript:void(0)">' +
          '<label for="fn">First name/Given name</label><input id="fn" name="firstname" required>' +
          '<label for="ln">Last name/Surname</label><input id="ln" name="lastname" required>' +
          '<rc-date></rc-date>' +
          '<select id="country" name="input-select-country" aria-label="Country/Region of residence" required><option value="" disabled selected hidden>Country/Region of residence</option>' +
            ["US Minor Out Island", "United States", "Canada"].map(option).join("") + '</select>' +
          '<label for="em">Email address</label><input id="em" name="emailaddress" type="email" required>' +
          '<label for="pw">Create new password</label><input id="pw" name="newpassword" type="password" required>' +
          '<select id="sq" name="input-select-undefined" aria-label="Select one security question" required><option value="" disabled selected hidden>Select one security question</option>' +
            ["What was the name of your first pet?", "What elementary school did you go to?"].map(option).join("") + '</select>' +
          '<label for="sa">Answer</label><input id="sa" name="securityanswer" required>' +
          '<rc-check id="offers" name="I would like to receive special offers, travel tips, and insider information by email.">I would like to receive special offers, travel tips, and insider information by email.</rc-check>' +
          '<rc-check id="terms" name="I have read and agree to the Terms of Use and Privacy Policy">I have read and agree to the Terms of Use and Privacy Policy</rc-check>' +
          '<button id="create">Continue</button></form>';
        f.addEventListener("submit", () => {
          window.created++;
          window.sent = { fn: fn.value, dob: window.dob, country: country.value, em: em.value, pw: pw.value, sq: sq.value, sa: sa.value, offers: offers.input.checked, terms: terms.input.checked };
          app.innerHTML = "<p>Join our loyalty program</p>";
        });
      });
    </script>`;

  await check("fills Royal Caribbean's sign-up: birthday parts, country, terms; hands it the security question, then creates the account", async () => {
    const reasons: string[] = [];
    const pickSecurityQuestion = async (reason: string) => {
      reasons.push(reason);
      await cdp.select("#sq", "What was the name of your first pet?");
      await cdp.fill("#sa", "Rex");
    };
    // A test run stops on Continue once the user has answered the security question.
    await cdp.goto("data:text/html," + encodeURIComponent(ROYAL_CARIBBEAN));
    assert.equal(await royalCaribbean.fill({ ...ctx, profile: signupProfile, handOff: pickSecurityQuestion }), "final-step");
    assert.deepEqual(reasons, ["It needs Select one security question and Answer filled in. Then click Continue in the sidebar."]);
    assert.deepEqual(await cdp.evaluate("({ created: window.created, dob: window.dob, offers: offers.input.checked, terms: terms.input.checked })"), {
      created: 0, dob: { month: "January", day: "15", year: "1990" }, offers: false, terms: true,
    });
    // A real run creates it.
    reasons.length = 0;
    await cdp.goto("data:text/html," + encodeURIComponent(ROYAL_CARIBBEAN));
    assert.equal(await royalCaribbean.fill({ ...ctx, profile: signupProfile, allowSubmit: true, handOff: pickSecurityQuestion }), "submitted");
    assert.equal(reasons.length, 1);
    assert.deepEqual(await cdp.evaluate("({ created: window.created, sent: window.sent })"), {
      created: 1,
      sent: {
        fn: "Zelinda", dob: { month: "January", day: "15", year: "1990" }, country: "United States", em: "test@example.com",
        pw: "correct horse battery", sq: "What was the name of your first pet?", sa: "Rex", offers: false, terms: true,
      },
    });
  });

  await check("a sign-up test run hands off a greyed-out create button rather than calling it ready", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace('<button id="create">', '<button id="create" disabled>')));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, handOff: async (reason: string) => {
      reasons.push(reason);
      throw new Error("handed off"); // as a test run does
    } };
    await assert.rejects(fillSteps(signupCtx, SIGNUP_RULES), /handed off/);
    assert.deepEqual(reasons, [
      '"Create Account" is still greyed out, so the site wants something else on this page. Your profile has no answer for: ' +
        "I agree to receive calls and text messages at the number provided. Fill it in the panel, then click Continue in the sidebar.",
    ]);
    assert.equal(await cdp.evaluate("window.created"), 0);
  });

  // Target's email-first page, as recorded: Continue leads a new email to the create form and a
  // known one to "Sign in to your account" (passkey, code or password).
  const targetPage = (known: boolean) => `
    <h1>Sign in or create account</h1>
    <p>By continuing, you agree to Target's terms and privacy policy</p>
    <div id="step">
      <label for="username">Email or mobile phone</label><input id="username" name="username" autocomplete="username webauthn" required>
      <button id="go">Continue</button>
    </div>
    <label><input type="checkbox" name="keepMeSignedIn" id="kmsi"> Keep me signed in</label>
    <script>
      window.created = 0; window.clicked = [];
      go.addEventListener("click", () => {
        step.innerHTML = ${known}
          ? '<h1>Sign in to your account</h1><button>Edit</button><button>Use a passkey Face ID, fingerprint, PIN</button><button>Get a code</button>' +
            '<label for="pw">Password</label><input id="pw" name="password" type="password"><button>Enter your password</button>'
          : '<h1>Create your account</h1><form id="f" action="javascript:void(0)">' +
            '<label for="fn">First name</label><input id="fn" name="firstname" required>' +
            '<label for="ln">Last name</label><input id="ln" name="lastname" required>' +
            '<label for="ph">Mobile phone number (optional)</label><input id="ph" name="phone" type="tel">' +
            '<label for="pw">Create password</label><input id="pw" name="password" type="password" required>' +
            '<button id="create">Create account</button></form>';
        step.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => window.clicked.push(b.innerText)));
        document.getElementById("f")?.addEventListener("submit", () => window.created++);
      });
    </script>`;
  const READ_TARGET = `({ created: window.created, clicked: window.clicked, kmsi: kmsi.checked,
    fn: document.getElementById("fn")?.value ?? null, ph: document.getElementById("ph")?.value ?? null, pw: document.getElementById("pw").value })`;

  await check("walks Target's email-first sign-up to its create form and stops on Create account in a test run", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(targetPage(false)));
    const reasons: string[] = [];
    assert.equal(await target.fill({ ...ctx, profile: signupProfile, handOff: async (reason: string) => void reasons.push(reason) }), "final-step");
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate(READ_TARGET), {
      created: 0, clicked: [], kmsi: false, fn: "Zelinda", ph: "2065550100", pw: "correct horse battery",
    });
  });

  await check("stops a sign-up whose email already has an account, typing nothing into its sign-in page (Target)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(targetPage(true)));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await target.fill(signupCtx), "existing-account");
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate(READ_TARGET), { created: 0, clicked: [], kmsi: false, fn: null, ph: null, pw: "" });
  });

  await check("stops a sign-up on the site's signed-in account page, filling nothing (American Eagle)", async () => {
    await cdp.goto(fixture);
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    const before = await cdp.evaluate<string>(`JSON.stringify([...document.querySelectorAll("input, select")].map((el) => el.type === "checkbox" || el.type === "radio" ? el.checked : el.value))`);
    assert.equal(await fillSteps(signupCtx, { ...RULES, signUp: true, signedInAt: /\/test\/fixture\.html$/ }), "existing-account");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate<string>(`JSON.stringify([...document.querySelectorAll("input, select")].map((el) => el.type === "checkbox" || el.type === "radio" ? el.checked : el.value))`), before);
  });

  await check("counts a sign-up whose emailed code opens the new account, signed in, as sent, filling nothing there (e.l.f.)", async () => {
    await cdp.goto(pathToFileURL(path.join(__dirname, "..", "test", "code-step.html")).href);
    const reasons: string[] = [];
    const email = { kind: "code" as const, read: async () => ({ found: "482913" }) };
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, email, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, { ...RULES, next: /^continue$/i, submit: /^create account$/i, signUp: true, signedInAt: /\/test\/account\.html$/ }), "submitted");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.newsTouched"), false);
  });

  await check("a Shopify store's sign-up counts the store's home page after the code as signed in, filling nothing there (Fenty Beauty)", async () => {
    // The store's /account sends a visitor to the email page on its account host; the code signs
    // the new account in and opens the store's home page, whose footer has a newsletter box.
    const pages: Record<string, string> = {
      "/authentication/login": `<h1>Sign in or create an account</h1>
        <form action="/authentication/code" onsubmit="window.parent.sent = (window.parent.sent || 0) + 1">
          <label for="em">Email</label><input id="em" name="email" type="email" required>
          <label><input type="checkbox" id="news" checked> Email me with news and offers</label>
          <button type="button">Continue with</button><button type="submit">Continue</button><button type="submit" hidden>Submit</button>
        </form>`,
      "/authentication/code": `<h1>Enter code</h1><form action="https://www.shop.test/"><label for="code">6-digit code</label><input id="code" name="code" autocomplete="one-time-code"><button hidden>Submit</button></form>
        <script>code.addEventListener("input", () => code.value.length === 6 && code.form.submit());</script>`,
      "/": `<h1>Welcome to the store</h1><footer><form><label for="nl">Email</label><input id="nl" type="email"><button>Sign up</button></form></footer>`,
    };
    const shopSession = session.fromPartition("shopify-store-e2e");
    shopSession.protocol.handle("https", (request) => {
      const url = new URL(request.url);
      if (url.host === "www.shop.test" && url.pathname === "/account") return Response.redirect("https://account.shop.test/authentication/login", 302);
      return new Response(pages[url.pathname] ?? "", { headers: { "content-type": "text/html; charset=utf-8" } });
    });
    const shopWin = new BrowserWindow({ show: false, width: 1000, height: 900, webPreferences: { sandbox: true, contextIsolation: true, session: shopSession } });
    try {
      const store = shopifyAccountsSignup("shop-signup", "Example Store", "shop.test", "account.shop.test");
      const shopCdp = new Cdp(shopWin.webContents, new AbortController().signal, (url) => new URL(url).hostname.endsWith("shop.test"));
      shopCdp.attach();
      await shopCdp.goto(store.startUrl);
      const reasons: string[] = [];
      const email = { kind: "code" as const, read: async () => ({ found: "482913" }) };
      const run: AdapterContext = { ...ctx, cdp: shopCdp, profile: signupProfile, allowSubmit: true, email, handOff: async (reason) => void reasons.push(reason) };
      assert.equal(await store.fill(run), "submitted");
      assert.deepEqual(reasons, []);
      assert.equal(await shopCdp.evaluate("location.href"), "https://www.shop.test/?code=482913");
      assert.equal(await shopCdp.evaluate("nl.value"), "");
      shopCdp.detach();
    } finally {
      shopWin.destroy();
      shopSession.protocol.unhandle("https");
    }
  });

  await check("a Shopify store's sign-up waits for its icon Continue to get its name back as the form redraws (AGOLDE, Alex and Ani, Altra)", async () => {
    // The Continue arrow is named only by its aria-label, which it loses for a while whenever the
    // form changes (typing the email, unticking the box); the hidden Submit does nothing.
    const pages: Record<string, string> = {
      "/authentication/login": `<h1>Sign in or create an account</h1>
        <form action="/authentication/code" id="f">
          <label for="em">Email</label><input id="em" name="email" type="email" required>
          <label><input type="checkbox" id="news" checked> Email me with news and offers</label>
          <button type="button">Continue with</button><button type="submit" id="go" aria-label="Continue"><svg width="16" height="16"></svg></button>
          <button type="button" aria-hidden="true" tabindex="-1">Submit</button>
        </form>
        <script>let t; const redraw = () => { go.removeAttribute("aria-label"); clearTimeout(t); t = setTimeout(() => go.setAttribute("aria-label", "Continue"), 1500); };
          f.addEventListener("input", redraw); f.addEventListener("change", redraw);</script>`,
      "/authentication/code": `<h1>Enter code</h1><form action="https://account.shop.test/orders"><label for="code">6-digit code</label><input id="code" name="code" autocomplete="one-time-code"><button hidden>Submit</button></form>
        <script>code.addEventListener("input", () => code.value.length === 6 && code.form.submit());</script>`,
      "/orders": `<h1>Orders</h1>`,
    };
    const shopSession = session.fromPartition("shopify-icon-e2e");
    shopSession.protocol.handle("https", (request) => {
      const url = new URL(request.url);
      if (url.host === "www.shop.test" && url.pathname === "/account") return Response.redirect("https://account.shop.test/authentication/login", 302);
      return new Response(pages[url.pathname] ?? "", { headers: { "content-type": "text/html; charset=utf-8" } });
    });
    const shopWin = new BrowserWindow({ show: false, width: 1000, height: 900, webPreferences: { sandbox: true, contextIsolation: true, session: shopSession } });
    try {
      const store = shopifyAccountsSignup("shop-signup", "Example Store", "shop.test", "account.shop.test");
      const shopCdp = new Cdp(shopWin.webContents, new AbortController().signal, (url) => new URL(url).hostname.endsWith("shop.test"));
      shopCdp.attach();
      await shopCdp.goto(store.startUrl);
      const reasons: string[] = [];
      const email = { kind: "code" as const, read: async () => ({ found: "482913" }) };
      const run: AdapterContext = { ...ctx, cdp: shopCdp, profile: signupProfile, allowSubmit: true, email, handOff: async (reason) => { reasons.push(reason); throw new Error("handed off"); } };
      assert.equal(await store.fill(run), "submitted");
      assert.deepEqual(reasons, []);
      assert.equal(await shopCdp.evaluate("location.pathname"), "/orders");
      shopCdp.detach();
    } finally {
      shopWin.destroy();
      shopSession.protocol.unhandle("https");
    }
  });

  /**
   * A Magento store at www.mage.test, as Luma draws it: the create form posting to createpost, and
   * the footer's newsletter form. `known` emails are sent back to the form with Magento's message,
   * drawn a moment after the page loads as Hyvä draws it; `signedIn` sends the create page on to
   * the account, whose page carries the create form hidden in a sign-in pop-up, as Bulk Reef Supply's does. What was posted is kept in `posted`.
   */
  const magentoStore = (opts: { known?: boolean; signedIn?: boolean; captcha?: boolean; lumaTerms?: boolean; unconfirmed?: boolean } = {}) => {
    const posted: Record<string, string>[] = [];
    const resent: Record<string, string>[] = [];
    let notConfirmed = false;
    let refused = false;
    const message = opts.captcha ? "Incorrect CAPTCHA" : "There is already an account with this email address. If you are sure that it is your email address, click here to get your password and access your account.";
    const create = () => `<h1>Create New Customer Account</h1><div class="messages" id="msgs"></div>
      <form class="form create account form-create-account" action="https://www.mage.test/customer/account/createpost/" method="post" id="form-validate">
        <label for="firstname">First Name</label><input id="firstname" name="firstname" required>
        <label for="lastname">Last Name</label><input id="lastname" name="lastname" required>
        <label><input type="checkbox" name="is_subscribed" value="1" checked> Sign Up for Newsletter</label>
        <label><input type="checkbox" name="assistance_allowed_checkbox" value="1"> Allow remote shopping assistance</label>
        <label for="email_address">Email</label><input type="email" id="email_address" name="email" required>
        <label for="password">Password</label><input type="password" id="password" name="password" required autocomplete="off">
        <label for="password-confirmation">Confirm Password</label><input type="password" id="password-confirmation" name="password_confirmation" required autocomplete="off">
        ${opts.lumaTerms ? `<div class="field required"><input type="checkbox" id="age-check" name="age_check" value="1" data-validate="{required:true}"><label for="age-check">I am over the age of 13 and agree to the store's rules.</label></div>` : ""}
        ${refused && opts.captcha ? `<label for="captcha_user_create">Please type the letters and numbers below</label><input id="captcha_user_create" name="captcha[user_create]" required><img alt="captcha">` : ""}
        <button type="submit" class="action submit primary" title="Create an Account"><span>Create an Account</span></button>
      </form>
      <footer><form action="https://www.mage.test/newsletter/subscriber/new/" method="post"><label for="nl">Sign Up for Our Newsletter:</label><input id="nl" type="email" name="email"><button>Subscribe</button></form></footer>
      ${refused ? `<script>setTimeout(() => { msgs.innerHTML = '<div role="alert" class="message-error error message"><div>${message}</div></div>'; }, 1500);</script>` : ""}`;
    const handle = async (request: Request) => {
      const url = new URL(request.url);
      if (url.pathname === "/customer/account/create/" && opts.signedIn) return Response.redirect("https://www.mage.test/customer/account/", 302);
      if (url.pathname === "/customer/account/confirmation/" && request.method === "POST") {
        resent.push(Object.fromEntries(new URLSearchParams(await request.text())));
        notConfirmed = !opts.unconfirmed;
        return Response.redirect(`https://www.mage.test/customer/account/${opts.unconfirmed ? "login/" : "confirmation/"}`, 302);
      }
      if (url.pathname === "/customer/account/confirmation/") {
        return new Response(`<h1>Send confirmation link</h1>${notConfirmed ? '<div class="message error"><div>This email does not require confirmation.</div></div>' : ""}
          <form action="https://www.mage.test/customer/account/confirmation/" method="post"><p>Please enter your email below and we will send you the confirmation link.</p>
          <label for="email_address">Email</label><input type="email" id="email_address" name="email" required><button type="submit" class="action send primary"><span>Send confirmation link</span></button></form>`, { headers: { "content-type": "text/html; charset=utf-8" } });
      }
      if (url.pathname === "/customer/account/login/") return new Response(`<h1>Customer Login</h1><div class="message success"><div>Please check your email for confirmation key.</div></div>`, { headers: { "content-type": "text/html; charset=utf-8" } });
      if (url.pathname === "/customer/account/createpost/") {
        posted.push(Object.fromEntries(new URLSearchParams(await request.text())));
        refused = !!(opts.known || opts.captcha);
        return Response.redirect(`https://www.mage.test/customer/account/${refused ? "create/" : ""}`, 302);
      }
      const page = url.pathname === "/customer/account/create/" ? create()
        : url.pathname === "/customer/account/" ? `<h1>My Account</h1><div class="messages"><div role="alert" class="message-success success message"><div>Thank you for registering with Main Website Store.</div></div></div><a href="/customer/account/logout/">Sign Out</a>
          <div hidden><form action="https://www.mage.test/customer/account/createpost/" method="post"><label for="pe">Email</label><input id="pe" type="email" name="email"><label for="pp">Password</label><input id="pp" type="password" name="password"><button>Create an Account</button></form></div>` : "";
      return new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } });
    };
    return { posted, resent, handle };
  };

  /** Runs a family's adapter in a window of its own whose https requests `handle` answers, with Gmail and the user standing by. */
  const inStore = async (partition: string, host: string, handle: (request: Request) => Promise<Response>, body: (cdp: Cdp, run: AdapterContext, reasons: string[]) => Promise<void>) => {
    const storeSession = session.fromPartition(partition);
    storeSession.protocol.handle("https", handle);
    const storeWin = new BrowserWindow({ show: false, width: 1000, height: 900, webPreferences: { sandbox: true, contextIsolation: true, session: storeSession } });
    try {
      const storeCdp = new Cdp(storeWin.webContents, new AbortController().signal, (url) => new URL(url).hostname.endsWith(host));
      storeCdp.attach();
      const reasons: string[] = [];
      const run: AdapterContext = { ...ctx, cdp: storeCdp, profile: signupProfile, allowSubmit: true, handOff: async (reason) => { reasons.push(reason); throw new Error(`handed off: ${reason}`); } };
      await body(storeCdp, run, reasons);
      storeCdp.detach();
    } finally {
      storeWin.destroy();
      storeSession.protocol.unhandle("https");
    }
  };

  await check("a Magento store's sign-up fills its create form, unticks its newsletter, and ends on the account page (Magento family)", async () => {
    const store = magentoStore();
    await inStore("magento-new-e2e", "mage.test", store.handle, async (storeCdp, run, reasons) => {
      const adapter = magentoSignup("mage-signup", "Example Magento", "https://www.mage.test/customer/account/create/");
      assert.deepEqual(adapter.allowedDomains, ["mage.test"]);
      await storeCdp.goto(adapter.startUrl);
      assert.equal(await adapter.fill(run), "submitted");
      assert.deepEqual(reasons, []);
      assert.equal(await storeCdp.evaluate("location.pathname"), "/customer/account/");
      assert.equal(store.posted.length, 1);
      const sent = store.posted[0]!;
      assert.deepEqual([sent.firstname, sent.email, sent.password, sent.password_confirmation, sent.is_subscribed, sent.assistance_allowed_checkbox],
        ["Zelinda", "test@example.com", "correct horse battery", "correct horse battery", undefined, undefined]);
    });
  });

  await check("a Magento store's sign-up hands over a box Luma's validation requires but no question knows, rather than leaving it (Magento family: Minnetonka)", async () => {
    // Luma marks the box required only in its data-validate rules, so fillSteps alone leaves it.
    const plain = magentoStore({ lumaTerms: true });
    await inStore("magento-luma-plain-e2e", "mage.test", plain.handle, async (storeCdp, run) => {
      await storeCdp.goto("https://www.mage.test/customer/account/create/");
      assert.equal(await fillSteps({ ...run, allowSubmit: false }, { next: /(?!)/, submit: /^create (an )?account$/i, signUp: true, form: 'form[action*="/account/createpost"]', maxSteps: 2 }), "final-step");
    });
    const store = magentoStore({ lumaTerms: true });
    await inStore("magento-luma-e2e", "mage.test", store.handle, async (storeCdp, run, reasons) => {
      const adapter = magentoSignup("mage-signup", "Example Magento", "https://www.mage.test/customer/account/create/");
      await storeCdp.goto(adapter.startUrl);
      await assert.rejects(adapter.fill({ ...run, allowSubmit: false }), /handed off/);
      assert.match(reasons[0] ?? "", /\bI am over the age of 13 and agree to the store's rules filled in\b/);
    });
  });

  await check("a Magento store's sign-up is an existing account when the store sends the form back saying the email has one (Magento family)", async () => {
    const store = magentoStore({ known: true });
    await inStore("magento-known-e2e", "mage.test", store.handle, async (storeCdp, run, reasons) => {
      const adapter = magentoSignup("mage-signup", "Example Magento", "https://www.mage.test/customer/account/create/");
      await storeCdp.goto(adapter.startUrl);
      assert.equal(await adapter.fill(run), "existing-account");
      assert.deepEqual(reasons, []);
      assert.equal(store.posted.length, 1);
    });
  });

  await check("a Magento store that confirms accounts by link sends a new link for an account still waiting for one, and calls a confirmed one existing (Magento family: arena)", async () => {
    for (const unconfirmed of [true, false]) {
      const store = magentoStore({ known: true, unconfirmed });
      await inStore(`magento-confirm-${unconfirmed}-e2e`, "mage.test", store.handle, async (storeCdp, run, reasons) => {
        const adapter = magentoSignup("mage-signup", "Example Magento", "https://www.mage.test/customer/account/create/", { confirmLink: true });
        assert.deepEqual(adapter.emailed, { from: ["mage.test"], link: "mage.test" });
        await storeCdp.goto(adapter.startUrl);
        assert.equal(await adapter.fill(run), unconfirmed ? "submitted" : "existing-account");
        assert.deepEqual([reasons, store.posted.length, store.resent.map((r) => r.email)], [[], 1, ["test@example.com"]]);
      });
    }
  });

  await check("a Magento store's sign-up hands the user a form the store sends back with its CAPTCHA box now drawn, not calling it created (Magento family)", async () => {
    // Magento draws its own CAPTCHA box after failed tries: the page is no longer the one sent, but
    // its create form still shows at its address, so fillSteps alone hands it to the user with
    // what the store says, never calling the account created.
    const plain = magentoStore({ captcha: true });
    await inStore("magento-captcha-plain-e2e", "mage.test", plain.handle, async (storeCdp, run, reasons) => {
      await storeCdp.goto("https://www.mage.test/customer/account/create/");
      await assert.rejects(fillSteps(run, { next: /(?!)/, submit: /^create (an )?account$/i, signUp: true, form: 'form[action*="/account/createpost"]', maxSteps: 2 }), /handed off/);
      assert.match(reasons[0] ?? "", /^The site hasn't created the account yet\. It says: "Incorrect CAPTCHA"/);
    });
    const store = magentoStore({ captcha: true });
    await inStore("magento-captcha-e2e", "mage.test", store.handle, async (storeCdp, run, reasons) => {
      const adapter = magentoSignup("mage-signup", "Example Magento", "https://www.mage.test/customer/account/create/");
      await storeCdp.goto(adapter.startUrl);
      await assert.rejects(adapter.fill(run), /handed off/);
      assert.deepEqual(reasons, [`The site hasn't created the account yet. It says: "Incorrect CAPTCHA" Fix anything it highlighted and click "Create an Account" in the panel yourself, then click Continue in the sidebar.`]);
    });
  });

  await check("a Magento store's sign-up in a browser signed in to the store is an existing account, filling nothing (Magento family)", async () => {
    const store = magentoStore({ signedIn: true });
    await inStore("magento-signed-in-e2e", "mage.test", store.handle, async (storeCdp, run, reasons) => {
      const adapter = magentoSignup("mage-signup", "Example Magento", "https://www.mage.test/customer/account/create/");
      await storeCdp.goto(adapter.startUrl);
      assert.equal(await adapter.fill(run), "existing-account");
      assert.deepEqual([reasons, store.posted], [[], []]);
    });
  });

  /**
   * A Salesforce Commerce Cloud store at www.sfcc.test, as the Storefront Reference Architecture
   * draws its login page: a sign-in form, and a "Create Account" tab showing the create form,
   * which its script sends. `known` emails get SFRA's error under the email box, which leaves the
   * form's page as it was; other emails go on to the account page. What was sent is kept in `sent`.
   */
  const sfccStore = (opts: { known?: boolean; recaptchaFail?: boolean } = {}) => {
    const sent: Record<string, string>[] = [];
    const login = `<ul class="nav nav-tabs"><li><a class="nav-link login" href="#login">Login</a></li><li><a class="nav-link register" href="#register" onclick="event.preventDefault(); login.hidden = true; register.hidden = false">Create Account</a></li></ul>
      <div id="login"><form class="login" name="login-form" onsubmit="return false"><label for="le">Email</label><input id="le" name="loginEmail" type="email" required>
        <label for="lp">Password</label><input id="lp" name="loginPassword" type="password" autocomplete="current-password" required><button type="submit">Login</button></form></div>
      <div id="register" hidden><form class="registration" name="dwfrm_profile" id="reg" novalidate>
        <label for="fn">First Name</label><input id="fn" name="dwfrm_profile_customer_firstname" required>
        <label for="ln">Last Name</label><input id="ln" name="dwfrm_profile_customer_lastname" required>
        <label for="em">Email</label><input id="em" name="dwfrm_profile_customer_email" type="email" required aria-describedby="emErr"><div class="invalid-feedback" id="emErr"></div>
        <label for="em2">Confirm Email</label><input id="em2" name="dwfrm_profile_customer_emailconfirm" type="email" required>
        <label for="pw">Password</label><input id="pw" name="dwfrm_profile_login_password" type="password" required autocomplete="new-password">
        <label for="pw2">Confirm Password</label><input id="pw2" name="dwfrm_profile_login_passwordconfirm" type="password" required autocomplete="new-password">
        <label><input type="checkbox" name="dwfrm_profile_customer_addtoemaillist" checked> Add me to the email list</label>
        <button type="submit">Create Account</button></form></div>
      <script>reg.addEventListener("submit", async (e) => {
        e.preventDefault();
        const reply = await (await fetch("https://www.sfcc.test/Account-SubmitRegistration", { method: "POST", body: new URLSearchParams(new FormData(reg)) })).json();
        if (reply.success) location.href = reply.redirectUrl;
        else { emErr.textContent = reply.error; em.classList.add("is-invalid"); em.setAttribute("aria-invalid", "true"); }
      });</script>`;
    const handle = async (request: Request) => {
      const url = new URL(request.url);
      if (url.pathname === "/Account-SubmitRegistration") {
        sent.push(Object.fromEntries(new URLSearchParams(await request.text())));
        const reply = opts.known ? { success: false, error: "This email address is already in use." }
          : { success: true, redirectUrl: `https://www.sfcc.test/${opts.recaptchaFail ? "on/demandware.store/Sites-Test-Site/en_US/Recaptcha-Fail" : "account"}` };
        return new Response(JSON.stringify(reply), { headers: { "content-type": "application/json" } });
      }
      const page = url.pathname === "/login" ? login : url.pathname === "/account" ? `<h1>My Account</h1><a href="/logout">Logout</a>`
        : url.pathname.endsWith("/Recaptcha-Fail") ? `<h1>Invalid form submission</h1><a href="/">CONTINUE SHOPPING</a>` : "";
      return new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } });
    };
    return { sent, handle };
  };

  await check("an SFCC store's sign-up opens its register tab, fills the create form but not the sign-in one, and ends on the account page (SFCC family)", async () => {
    const store = sfccStore();
    await inStore("sfcc-new-e2e", "sfcc.test", store.handle, async (storeCdp, run, reasons) => {
      const adapter = sfccSignup("sfcc-signup", "Example SFCC", "https://www.sfcc.test/login", { tab: { link: /^create account$/i } });
      assert.deepEqual(adapter.allowedDomains, ["sfcc.test"]);
      await storeCdp.goto(adapter.startUrl);
      assert.equal(await adapter.fill(run), "submitted");
      assert.deepEqual(reasons, []);
      assert.equal(await storeCdp.evaluate("location.pathname"), "/account");
      assert.equal(store.sent.length, 1);
      const sent = store.sent[0]!;
      assert.deepEqual([sent.dwfrm_profile_customer_firstname, sent.dwfrm_profile_customer_email, sent.dwfrm_profile_customer_emailconfirm, sent.dwfrm_profile_login_password, sent.dwfrm_profile_customer_addtoemaillist],
        ["Zelinda", "test@example.com", "test@example.com", "correct horse battery", undefined]);
    });
  });

  await check("an SFCC store's sign-up that its reCAPTCHA sends to Recaptcha-Fail goes to the user, not counted as made (SFCC family: Ben Bridge, Deseret Book, Mechanix, Christy Sports)", async () => {
    // Recorded live (Oct 2026): the create button's reply sends the browser to .../Recaptcha-Fail,
    // "Invalid form submission", which fillSteps alone takes for the account page.
    const plain = sfccStore({ recaptchaFail: true });
    await inStore("sfcc-recaptcha-plain-e2e", "sfcc.test", plain.handle, async (storeCdp, run) => {
      await storeCdp.goto("https://www.sfcc.test/login");
      await storeCdp.evaluate("login.hidden = true; register.hidden = false");
      assert.equal(await fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form[name="dwfrm_profile"]', maxSteps: 2 }), "submitted");
    });
    const store = sfccStore({ recaptchaFail: true });
    await inStore("sfcc-recaptcha-e2e", "sfcc.test", store.handle, async (storeCdp, run, reasons) => {
      const adapter = sfccSignup("sfcc-signup", "Example SFCC", "https://www.sfcc.test/login", { tab: { link: /^create account$/i } });
      await storeCdp.goto(adapter.startUrl);
      await assert.rejects(adapter.fill(run), /handed off/);
      assert.match(reasons[0] ?? "", /^The site turned the form down as a bot check/);
    });
  });

  await check("an SFCC store's sign-up is an existing account when the store's reply says the email is in use (SFCC family)", async () => {
    const store = sfccStore({ known: true });
    await inStore("sfcc-known-e2e", "sfcc.test", store.handle, async (storeCdp, run, reasons) => {
      const adapter = sfccSignup("sfcc-signup", "Example SFCC", "https://www.sfcc.test/login", { tab: { link: /^create account$/i } });
      await storeCdp.goto(adapter.startUrl);
      assert.equal(await adapter.fill(run), "existing-account");
      assert.deepEqual(reasons, []);
      assert.equal(store.sent.length, 1);
    });
  });

  await check("an SFCC store's sign-up is an existing account when the page it reloads says the email is already taken (SFCC family: Colony Brands, FullBeauty Brands)", async () => {
    // Recorded live (Oct 2026): SiteGenesis stores post the form and draw the page again with the
    // message over it: Country Door's "Email Address already taken. Does not match password",
    // FullBeauty's "Email Already Taken.".
    for (const said of ["Email Address already taken. Does not match password", "Email Already Taken."]) {
      const form = (error: string) => `<form name="dwfrm_profile" id="RegistrationForm" method="post" action="/co/create-account/">
        ${error ? `<div class="error-form">${error}</div>` : ""}
        <label for="fn">First Name</label><input id="fn" name="dwfrm_profile_customer_firstname" required>
        <label for="ln">Last Name</label><input id="ln" name="dwfrm_profile_customer_lastname" required>
        <label for="em">Email</label><input id="em" name="dwfrm_profile_customer_email" type="email" required>
        <label for="pw">Password</label><input id="pw" name="dwfrm_profile_login_password" type="password" required autocomplete="new-password">
        <label for="pw2">Confirm Password</label><input id="pw2" name="dwfrm_profile_login_passwordconfirm" type="password" required autocomplete="new-password">
        <button type="submit">Create Account</button></form>`;
      const handle = async (request: Request) => {
        const posted = request.method === "POST";
        return new Response(form(posted ? said : ""), { headers: { "content-type": "text/html; charset=utf-8" } });
      };
      await inStore("sfcc-taken-e2e", "sfcc.test", handle, async (storeCdp, run, reasons) => {
        const adapter = sfccSignup("sfcc-signup", "Example SFCC", "https://www.sfcc.test/a/create-my-account/");
        await storeCdp.goto(adapter.startUrl);
        assert.equal(await adapter.fill(run), "existing-account", said);
        assert.deepEqual(reasons, []);
      });
    }
  });

  await check("a Newspack site's sign-up waits for its reader script to open the dialog, closing the Campaigns prompt that opens first (Newspack family: Cardinal News)", async () => {
    // As observed: the dialog's markup is in the page unseen until the reader script starts,
    // seconds after the page; a prompt opens then, as nothing else is open; #register_modal
    // opens nothing, and the header's account link opens the dialog once the script runs.
    const page = `<style>
        .newspack-reader-auth-modal { position: fixed; inset: 0; display: flex; visibility: hidden; }
        .newspack-reader-auth-modal[data-state="open"] { visibility: visible; }
        .newspack-lightbox { position: fixed; inset: 0; z-index: 10; display: flex; background: #fff; }
        .hidden { display: none !important; }
      </style>
      <header><a href="/my-account/" data-newspack-reader-account-link><span class="newspack-reader__account-link__label">Sign In</span></a></header>
      <main><h1>Example News</h1><p>Today's stories.</p></main>
      <div class="newspack-ui newspack-ui__modal-container newspack-reader-auth-modal"><div class="newspack-ui__modal" role="dialog" aria-modal="true">
        <h2>Sign in or register</h2>
        <form data-newspack-recaptcha="newspack_register"><label for="npe">Email address</label><input id="npe" name="npe" type="email"><button type="submit">Continue</button></form>
      </div></div>
      <div id="campaign" class="newspack-popup-container newspack-lightbox newspack-popup hidden" tabindex="0">
        <p>Get our free newsletter</p><label for="pe">Email</label><input id="pe" type="email"><button>Subscribe</button>
        <button class="newspack-lightbox__close" aria-label="Close">Close</button>
      </div>
      <script>
        const modal = document.querySelector(".newspack-reader-auth-modal");
        const overlays = [];
        const remove = (id) => overlays.splice(overlays.indexOf(id), 1);
        setTimeout(() => {
          window.newspack_ras_config = { verify_new_reader_accounts: true };
          window.newspackReaderActivation = { overlays: { get: () => overlays, add: (id) => (overlays.push(id), id), remove } };
          if (!overlays.length) { campaign.classList.remove("hidden"); campaign.focus(); overlays.push("campaign"); }
          document.querySelector("[data-newspack-reader-account-link]").addEventListener("click", (e) => { e.preventDefault(); modal.setAttribute("data-state", "open"); overlays.push("auth-modal"); });
        }, 3000);
        campaign.querySelector(".newspack-lightbox__close").addEventListener("click", () => { campaign.classList.add("hidden"); remove("campaign"); });
        document.querySelector("form").addEventListener("submit", (e) => {
          e.preventDefault();
          fetch("/register/", { method: "POST", body: npe.value }).then(() => {
            modal.removeAttribute("data-state"); remove("auth-modal");
            document.querySelector(".newspack-reader__account-link__label").textContent = "My Account";
          });
        });
      </script>`;
    const registered: string[] = [];
    const handle = async (request: Request) => {
      if (new URL(request.url).pathname === "/register/") registered.push(await request.text());
      return new Response(new URL(request.url).pathname === "/" ? page : "<h1>My Account</h1>", { headers: { "content-type": "text/html; charset=utf-8" } });
    };
    await inStore("newspack-late-e2e", "news.test", handle, async (siteCdp, run, reasons) => {
      const adapter = newspackSignup("news-signup", "Example News", "www.news.test", "news.test");
      await siteCdp.goto(adapter.startUrl);
      assert.equal(await adapter.fill(run), "submitted");
      assert.deepEqual(reasons, []);
      assert.deepEqual(registered, [testProfile.email]);
      assert.equal(await siteCdp.evaluate(`document.querySelector(".newspack-reader__account-link__label").textContent`), "My Account");
    });
  });

  await check("answers a card-kind question with no preference, or Building credit where the site offers no such choice (Bank of America)", async () => {
    for (const [options, want] of [[["Cash back", "Travel", "No preference"], "No preference"], [["Cash back", "Travel", "Building credit"], "Building credit"]] as const) {
      await cdp.goto("data:text/html," + encodeURIComponent(`
        <label for="kind">What kind of card are you interested in?</label><select id="kind" required><option value="">Select one</option>${options.map((o) => `<option>${o}</option>`).join("")}</select>
        <button>Submit</button>`));
      const reasons: string[] = [];
      assert.equal(await fillSteps({ ...ctx, profile: { ...testProfile, cardPreference: "no-preference" }, handOff: async (reason: string) => void reasons.push(reason) }, { ...RULES, next: /(?!)/ }), "final-step");
      assert.deepEqual(reasons, []);
      assert.equal(await cdp.evaluate("kind.value"), want);
    }
  });

  await check("says what the page announces when its Next doesn't move on (Regions)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<h1>Your address</h1><div role="alert" id="al"></div>
      <label for="st">Street address</label><input id="st" name="street">
      <button onclick="al.textContent = 'At this time, we can only open an account for residents who live in a state where Example Bank has branches.'">Next</button>`));
    const reasons: string[] = [];
    await fillSteps({ ...ctx, handOff: async (reason: string) => { reasons.push(reason); throw new Error("parked"); } }, RULES).catch((err: Error) => { if (err.message !== "parked") throw err; });
    assert.deepEqual(reasons, [`The site didn't move on. It says: "At this time, we can only open an account for residents who live in a state where Example Bank has branches." Fix anything it highlighted, then click Continue in the sidebar.`]);
  });

  await check("says what an email-first page announces when its Continue doesn't move on (Lululemon)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<h1>Sign in or create an account</h1><div role="alert" id="al"></div>
      <label for="em">Email address</label><input id="em" name="username" type="email" oninput="window.keys = (window.keys || 0) + 1">
      <button onclick="al.textContent = 'Oops! Looks like something went wrong. Please refresh the page and try again.'">Continue</button>`));
    const reasons: string[] = [];
    const got = await enterEmail({ ...ctx, profile: signupProfile, handOff: async (reason: string) => void reasons.push(reason) }, {
      email: 'input[name="username"]', button: /^continue$/i, newEmail: /become a member/i, knownEmail: /enter your password/i,
    }, 3000);
    assert.equal(got, "new");
    assert.deepEqual(reasons, [`The site didn't move on from its email step. It says: "Oops! Looks like something went wrong. Please refresh the page and try again." Go on to its create-account form in the panel, then click Continue in the sidebar.`]);
    // Typed a key at a time.
    assert.equal(await cdp.evaluate("window.keys"), signupProfile.email.length);
  });

  await check("counts a sign-up whose start page shows the user signed in, with no way to its form, as an existing account (Dell, Grailed)", async () => {
    const site = { kind: "signup" as const, id: "x-signup", name: "X", startUrl: "https://x.test/", allowedDomains: ["x.test"], fill: async (run: AdapterContext) => { await clickLink(run.cdp, /^create account$/i, 1500); return "submitted" as const; } };
    for (const [page, signedIn] of [[`<p>Hi, ${testProfile.firstName}</p><a href="#">Orders</a>`, true], [`<a href="#">My account</a><button>Sign Out</button>`, true], [`<a href="#">Sign in</a>`, false]] as const) {
      await cdp.goto("data:text/html," + encodeURIComponent(page));
      if (signedIn) assert.equal(await fillOrSignedIn(site, ctx), "existing-account", page);
      else await assert.rejects(fillOrSignedIn(site, ctx), /Couldn't find the/, page);
    }
  });

  await check("clicks a link or button the page draws anew as it is found (Norwegian Cruise Line, O'Reilly)", async () => {
    // The menu is replaced, link and all, every 10 ms for a while.
    await cdp.goto("data:text/html," + encodeURIComponent(`<nav id="nav"></nav><script>
      let n = 0; const draw = () => { nav.innerHTML = '<a href="#" onclick="window.linked = true">Log In</a><button onclick="window.pressed = true">Register</button>'; if (++n < 150) setTimeout(draw, 10); }; draw();
    </script>`));
    await clickLink(cdp, /^log ?in$/i, 5000);
    await clickButton(cdp, /^register$/i, 5000);
    assert.deepEqual(await cdp.evaluate("[!!window.linked, !!window.pressed]"), [true, true]);
  });

  await check("switches off a OneTrust cookie category whose switch is folded out of sight (MGM)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<div id="onetrust-banner-sdk">We use cookies <button id="onetrust-pc-btn-handler" onclick="document.getElementById('onetrust-pc-sdk').hidden = false">Cookie Settings</button></div>
      <div id="onetrust-pc-sdk" hidden><details><summary>Performance</summary><input type="checkbox" class="category-switch-handler" id="ot-group-id-C0002" checked><label for="ot-group-id-C0002">Performance</label></details>
      <button class="save-preference-btn-handler" onclick="window.saved = document.getElementById('ot-group-id-C0002').checked ? 'on' : 'off'">Confirm My Choices</button></div>`));
    await declineCookies(cdp, { oneTrust: true });
    assert.equal(await cdp.evaluate("window.saved"), "off");
  });

  await check("answers a OneTrust banner by its ids, whatever its preference center's save button reads (Holland America, WeatherTech)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<div id="onetrust-banner-sdk">We use cookies <button id="onetrust-accept-btn-handler">Accept All</button> <button id="onetrust-pc-btn-handler" onclick="document.getElementById('onetrust-pc-sdk').hidden = false">Cookie Settings</button></div>
      <div id="onetrust-pc-sdk" hidden><input type="checkbox" class="category-switch-handler" id="ot-group-id-C0004" checked><label for="ot-group-id-C0004">Targeting</label>
      <button class="save-preference-btn-handler" onclick="window.saved = document.getElementById('ot-group-id-C0004').checked ? 'on' : 'off'">Allow Selection</button></div>`));
    await declineCookies(cdp);
    assert.equal(await cdp.evaluate("window.saved"), "off");
  });

  await check("answers an Osano banner by its class names, whatever its buttons read (Holland America)", async () => {
    // Its dialog fades in: "hidden" to the eye a moment while its buttons are already there.
    await cdp.goto("data:text/html," + encodeURIComponent(`<div class="osano-cm-dialog" style="visibility:hidden">We use cookies <button class="osano-cm-accept-all">Accept All</button> <button class="osano-cm-manage" onclick="drawer.hidden = false">Manage Preferences</button></div>
      <script>setTimeout(() => { document.querySelector(".osano-cm-dialog").style.visibility = "visible"; }, 600);</script>
      <div id="drawer" hidden><input type="checkbox" class="osano-cm-toggle__input" id="mk" checked><label for="mk">Marketing</label>
      <button class="osano-cm-save" onclick="window.saved = mk.checked ? 'on' : 'off'">Save</button></div>`));
    await declineCookies(cdp);
    assert.equal(await cdp.evaluate("window.saved"), "off");
  });

  await check("types a phone number's bare digits into a roomy box that refuses separators (JetBlue, Caesars)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<label for="ph">Phone Number</label><input id="ph" type="tel" maxlength="20" name="phone">
      <button>Submit</button>
      <script>ph.addEventListener("blur", () => ph.setAttribute("aria-invalid", String(!/^\\d{10}$/.test(ph.value))));</script>`));
    const reasons: string[] = [];
    assert.equal(await fillSteps({ ...ctx, handOff: async (reason: string) => void reasons.push(reason) }, { ...RULES, next: /(?!)/ }), "final-step");
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate("[ph.value, ph.getAttribute('aria-invalid')]"), [testProfile.phone, "false"]);
  });

  await check("picks a title from a text box that opens a list of options (Cunard)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<div style="position:relative"><input type="text" placeholder="Select title or start typing" name="title" aria-haspopup="listbox" aria-controls="title-dropdown">
      <ul id="title-dropdown" role="listbox" hidden>${["Mr.", "Mrs.", "Miss", "Ms.", "Dr."].map((t, i) => `<li id="o${i}" role="option" aria-selected="false">${t}</li>`).join("")}</ul></div>
      <label for="fn">First name</label><input id="fn" name="firstName"><button>Continue</button>
      <script>
        const box = document.querySelector("[name=title]"), list = document.getElementById("title-dropdown");
        box.addEventListener("click", () => { list.hidden = false; });
        list.addEventListener("click", (e) => { const o = e.target.closest("[role=option]"); if (o) { box.value = o.textContent; list.hidden = true; } });
      </script>`));
    const reasons: string[] = [];
    assert.equal(await fillSteps({ ...ctx, profile: { ...testProfile, namePrefix: "mr" }, handOff: async (reason: string) => void reasons.push(reason) }, { ...RULES, next: /(?!)/, submit: /^continue$/i }), "final-step");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("document.querySelector('[name=title]').value"), "Mr.");
  });

  await check("fills a form beside a cookie bar that calls itself modal (Raymour & Flanigan)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM + `<div id="onetrust-banner-sdk" aria-modal="true" role="dialog" style="position:fixed;left:0;right:0;bottom:0;height:120px;background:#eee">We use cookies. <button>Accept All Cookies</button> <button>Cookies Settings</button></div>`));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.created"), 1);
  });

  await check("fills boxes the site flags invalid from the start until the whole form is in (Raymour & Flanigan)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace(/<input id="(fn|ln|em)"/g, '<input aria-invalid="true" id="$1"') + `<script>
      const boxes = [fn, ln, em]; const judge = () => { const whole = [fn, ln, em, pw].every((b) => b.value); for (const b of boxes) b.setAttribute("aria-invalid", String(!whole)); };
      for (const b of [fn, ln, em, pw]) b.addEventListener("blur", judge);
    </script>`));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "submitted");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.created"), 1);
  });

  await check("fills a phone box the site flags invalid while empty, in the format its mask gives it (O'Reilly)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<label for="ph">Phone Number*</label><input id="ph" type="tel" name="phoneNumber" aria-invalid="true" aria-required="true">
      <button>Submit</button>
      <script>ph.addEventListener("input", () => { const d = ph.value.replace(/\\D/g, "").slice(0, 10); ph.value = d.length > 6 ? "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6) : d; });</script>`));
    const reasons: string[] = [];
    assert.equal(await fillSteps({ ...ctx, handOff: async (reason: string) => void reasons.push(reason) }, { ...RULES, next: /(?!)/ }), "final-step");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("ph.value.replace(/\\D/g, '')"), testProfile.phone);
  });

  await check("never closes a sign-up dialog of one email box and its Continue as if it were an offer (Sephora)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<p>Beauty Insider</p><label for="nl">Sign up for Sephora Emails</label><input id="nl" type="email"><button>Sign Up</button>
      <div role="dialog" aria-modal="true" style="position:fixed;inset:0;background:#fff"><button aria-label="Close" onclick="this.parentElement.remove()">X</button>
        <h2>Create an Account</h2><label for="em">Email Address</label><input id="em" type="email"><button onclick="window.continued = em.value">Continue</button></div>`));
    const reasons: string[] = [];
    await fillSteps({ ...ctx, profile: signupProfile, handOff: async (reason: string) => { reasons.push(reason); throw new Error("parked"); } }, { next: /^continue$/i, submit: /^join now$/i, signUp: true, maxSteps: 2 }).catch(() => "");
    assert.equal(await cdp.evaluate("window.continued"), signupProfile.email);
    assert.equal(await cdp.evaluate("nl.value"), "");
  });

  await check("knows AWS WAF's blank challenge page as a check of the browser (Backcountry)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<head><script>window.gokuProps = {}</script><script src="https://abc.us-west-1.token.awswaf.com/abc/def/ghi/challenge.js"></script></head><body><div id="challenge-container"></div></body>`));
    assert.equal(await blockerShowing(cdp), "a check of your browser");
  });

  await check("unticks a marketing box drawn by an svg laid over its see-through input (Duluth Trading)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(SIGNUP_FORM.replace('<label><input type="checkbox" id="offers" name="offers"> Email me special offers</label>',
      `<div style="position:relative;width:20px;height:20px;display:inline-block"><input type="checkbox" id="offers" aria-label="I'm interested in receiving email deals" checked style="position:absolute;inset:0;margin:0;opacity:0;width:20px;height:20px"><span style="position:absolute;inset:0" onclick="offers.click()"><svg width="20" height="20"><rect width="20" height="20"/></svg></span></div>`)));
    const reasons: string[] = [];
    const signupCtx = { ...ctx, profile: signupProfile, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(signupCtx, SIGNUP_RULES), "final-step");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("offers.checked"), false);
  });

  await check("waits for a State list the site fills in after the page shows (Bank of America)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <label for="st">State</label><select id="st" name="state" required><option value="">Select one</option></select>
      <button>Submit</button>
      <script>setTimeout(() => st.insertAdjacentHTML("beforeend", '<option value="AL">Alabama</option><option value="WA">Washington</option>'), 1500)</script>`));
    const reasons: string[] = [];
    assert.equal(await fillSteps({ ...ctx, handOff: async (reason: string) => void reasons.push(reason) }, { ...RULES, next: /(?!)/ }), "final-step");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("st.value"), "WA");
  });

  await check("gives up on a page that never loads rather than wait out the run (Oceania), but uses one drawn in full but for a picture (World Market)", async () => {
    const slowSession = session.fromPartition("slow-load-e2e");
    // Answers nothing, ever, as a site that doesn't respond.
    slowSession.protocol.handle("https", () => new Promise<Response>(() => {}));
    const slowWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, session: slowSession } });
    const loadMs = Cdp.loadMs;
    Cdp.loadMs = 3000;
    try {
      const slowCdp = new Cdp(slowWin.webContents, new AbortController().signal);
      slowCdp.attach();
      const started = Date.now();
      await assert.rejects(slowCdp.goto("https://never.test/"), (err: Error & { code?: string }) => err.code === "LOAD_TIMEOUT" && /didn't load in 3 s/.test(err.message));
      assert.ok(Date.now() - started < 10_000);
      // A page drawn in full but for one picture that never comes (World Market's sign-in page)
      // is used as it shows.
      slowSession.protocol.unhandle("https");
      slowSession.protocol.handle("https", (request) => new URL(request.url).pathname === "/login"
        ? Promise.resolve(new Response(`<h1>Sign in</h1><p>${"Sign in to your account to see your orders and saved items. ".repeat(3)}</p><label>Email<input id="em"></label><img src="https://shop.test/never.png">`, { headers: { "content-type": "text/html" } }))
        : new Promise<Response>(() => {}));
      await slowCdp.goto("https://shop.test/login");
      assert.equal(await slowCdp.evaluate("!!document.getElementById('em')"), true);
    } finally {
      Cdp.loadMs = loadMs;
      slowWin.destroy();
      slowSession.protocol.unhandle("https");
    }
  });

  await check("opens a start page that a redirect replaces while it loads", async () => {
    await cdp.goto(pathToFileURL(path.join(__dirname, "..", "test", "redirect.html")).href);
    await cdp.waitUntil(`location.hash === "#landed"`, 5000);
    // The page that took over is fully loaded, so the next page opens normally.
    await cdp.goto("data:text/html,<p>next</p>");
  });

  await check("ignores an unrendered CAPTCHA frame and an invisible reCAPTCHA's badge but hands off a visible one", async () => {
    // Citi loads a zero-size reCAPTCHA frame on every page for background scoring; Avant shows
    // an invisible reCAPTCHA's 256x60 badge, whose frame says size=invisible.
    const page = (style: string, src = "recaptcha") => "data:text/html," + encodeURIComponent(`<p>Form</p><iframe style="${style}" src="data:text/html,${src}"></iframe>`);
    const reasons: string[] = [];
    const guardCtx = { ...ctx, handOff: async (reason: string) => void reasons.push(reason) };
    for (const style of ["width:0;height:0;border:0", "display:none", "visibility:hidden"]) {
      await cdp.goto(page(style));
      await handOffIfBlocked(guardCtx);
    }
    await cdp.goto(page("width:256px;height:60px", "recaptcha/enterprise/anchor?ar=1&size=invisible&anchor-ms=20000"));
    await handOffIfBlocked(guardCtx);
    assert.deepEqual(reasons, []);
    await cdp.goto(page("width:304px;height:78px"));
    await handOffIfBlocked(guardCtx);
    assert.equal(reasons.length, 1);
    assert.match(reasons[0] ?? "", /CAPTCHA/);
  });

  await check("fills a form hosted in a same-origin iframe the outer page scrolls", async () => {
    // Barclays (observed live): the form is an iframe sized to its content, so the
    // outer page does the scrolling, and the iframe sits below the page's banner.
    const form = `<label for="fn">Legal first name</label><input id="fn">
      <div style="height:1400px"></div>
      <label for="ln">Legal last name</label><input id="ln">
      <button onclick="parent.submitted = true">Submit</button>`;
    await cdp.goto("data:text/html," + encodeURIComponent(`<div style="height:600px">See if you pre-qualify</div>
      <iframe id="f" style="width:600px;height:1600px;border:4px solid" srcdoc="${form.replace(/"/g, "&quot;")}"></iframe>`));
    handOffs.length = 0;
    const framed = { ...ctx, cdp: cdp.inFrame(/^about:srcdoc$/) };
    assert.equal(await fillSteps(framed, { ...RULES, submit: /^submit$/i }), "final-step");
    assert.deepEqual(
      await framed.cdp.evaluate(`({ fn: fn.value, ln: ln.value, submitted: !!parent.submitted })`),
      { fn: "Zelinda", ln: "Quarrington", submitted: false },
    );
    assert.deepEqual(handOffs, []);
  });

  await check("fills a form in a cross-origin frame, nested too, and never one outside the allowed domains (Disney)", async () => {
    // Disney's MyDisney form is a frame from cdn.registerdisney.go.com, in its own process: its
    // window can't see where the page puts it. Here once straight in the page, below the fold,
    // and once inside another site's frame.
    const form = `<meta charset="utf-8"><div style="height:900px">MyDisney</div><form onsubmit="return false">
      <label for="fn">First name</label><input id="fn" name="firstName">
      <label for="ln">Last name</label><input id="ln" name="lastName">
      <label for="em">Email</label><input id="em" type="email">
      <label><input type="checkbox" id="tos" required> I agree to the Terms of Use</label>
      <button type="submit" onclick="window.clicked = true">Create Account</button></form>`;
    const pages: Record<string, string> = {
      "www.a.test": `<div style="height:1200px">Walt Disney World</div><iframe style="width:800px;height:900px;border:5px solid" src="https://cdn.b.test/frame"></iframe>`,
      "www.n.test": `<div style="height:300px">Top</div><iframe style="width:800px;height:800px;border:5px solid" src="https://mid.m.test/"></iframe>`,
      "mid.m.test": `<div style="height:200px">Wrapper</div><iframe style="width:700px;height:600px;border:3px solid" src="https://login.b.test/form"></iframe>`,
    };
    const frameSession = session.fromPartition("cross-origin-frame-e2e");
    frameSession.protocol.handle("https", (request) => new Response(pages[new URL(request.url).hostname] ?? form, { headers: { "content-type": "text/html; charset=utf-8" } }));
    const frameWin = new BrowserWindow({ show: false, width: 1000, height: 800, webPreferences: { sandbox: true, contextIsolation: true, session: frameSession } });
    const inDomains = (domains: string[]) => (url: string) => domains.some((d) => new URL(url).hostname.endsWith(`.${d}`));
    try {
      for (const start of ["https://www.a.test/", "https://www.n.test/"]) {
        const pageCdp = new Cdp(frameWin.webContents, new AbortController().signal, inDomains(["a.test", "b.test", "m.test", "n.test"]));
        pageCdp.attach();
        await pageCdp.goto(start);
        const framed = { ...ctx, cdp: pageCdp.inFrame(/^https:\/\/[a-z]+\.b\.test\//), allowSubmit: false };
        handOffs.length = 0;
        assert.equal(await fillSteps(framed, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 }), "final-step");
        assert.deepEqual(
          await framed.cdp.evaluate(`({ fn: fn.value, ln: ln.value, em: em.value, tos: tos.checked, clicked: !!window.clicked })`),
          { fn: "Zelinda", ln: "Quarrington", em: testProfile.email, tos: true, clicked: false },
        );
        assert.deepEqual(handOffs, []);
        // Outside the site's allowed domains, the frame is never read.
        const outside = new Cdp(frameWin.webContents, new AbortController().signal, inDomains(["a.test", "m.test", "n.test"]));
        await assert.rejects(outside.inFrame(/^https:\/\/[a-z]+\.b\.test\//).evaluate("1"), /outside its allowed domains/);
        pageCdp.detach();
      }
    } finally {
      frameWin.destroy();
      frameSession.protocol.unhandle("https");
    }
  });

  await check("answers Carvana-style toggle-button choices in a radiogroup", async () => {
    // Carvana's "How long have you been with your current employer?" (from its own code):
    // a radiogroup labelled by a <p>, whose options are buttons with aria-pressed.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <p id="len">How long have you been with your current employer?</p>
      <div role="radiogroup" aria-labelledby="len" aria-required="true">
        ${["Less than 1 year", "1-2 years", "2-5 years", "5+ years"].map((t) => `<div role="button" aria-pressed="false" tabindex="0">${t}</div>`).join("")}
      </div>
      <button id="next">Next</button><button>Get my terms</button>
      <script>
        document.querySelectorAll("[aria-pressed]").forEach((b) => b.addEventListener("click", () =>
          document.querySelectorAll("[aria-pressed]").forEach((o) => o.setAttribute("aria-pressed", String(o === b)))));
        next.addEventListener("click", () => {
          window.picked = document.querySelector("[aria-pressed=true]")?.innerText;
          if (window.picked) document.body.innerHTML = "<p>Review</p><button>Get my terms</button>";
        });
      </script>`));
    handOffs.length = 0;
    assert.equal(await fillSteps(ctx, { ...RULES, submit: /get (my )?terms/i }), "final-step");
    assert.equal(await cdp.evaluate<string>("window.picked"), "2-5 years");
    assert.deepEqual(handOffs, []);
  });

  await check("types into a masked date field that ignores pasted text (Home Depot)", async () => {
    // Home Depot's Date of Birth (observed live): pasted text leaves it empty; it takes
    // key presses, digits only, and adds its own slashes.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <label for="d">Date of Birth</label><input id="d" placeholder="MM/DD/YYYY" required>
      <button>Check my eligibility</button>
      <script>
        let lastKey = "";
        d.addEventListener("keydown", (e) => { lastKey = e.key; if (!/^\\d$/.test(e.key) && e.key !== "Backspace") e.preventDefault(); });
        // Only text that a key press just produced gets in: pasted text is refused.
        d.addEventListener("beforeinput", (e) => { if (e.inputType === "insertText" && e.data !== lastKey) e.preventDefault(); lastKey = ""; });
        d.addEventListener("input", () => {
          const v = d.value.replace(/\\D/g, "").slice(0, 8);
          d.value = [v.slice(0, 2), v.slice(2, 4), v.slice(4)].filter(Boolean).join("/");
        });
      </script>`));
    handOffs.length = 0;
    assert.equal(await fillSteps(ctx, RULES), "final-step");
    assert.equal(await cdp.evaluate<string>("d.value"), "01/15/1990");
    assert.deepEqual(handOffs, []);
  });

  await check("picks from a constantly redrawn lookup by keyboard without submitting the form (Barclays)", async () => {
    // Barclays (observed live): the suggestion list redraws so often a click can't land, and the
    // whole application is one <form>, where an unhandled Enter would submit it.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <form id="f" action="javascript:void(0)">
        <label for="a">Address line 1</label><input id="a" role="combobox" aria-autocomplete="list" aria-controls="list" required>
        <div id="list" role="listbox"></div>
        <button type="submit">Submit</button>
      </form>
      <script>
        window.submitted = false;
        f.addEventListener("submit", () => { window.submitted = true; });
        let active = -1, items = [];
        const draw = () => {
          list.innerHTML = items.map((t, i) => '<div role="option" id="s' + i + '" aria-selected="' + (i === active) + '">' + t + '</div>').join("");
          a.setAttribute("aria-activedescendant", active >= 0 ? "s" + active : "");
        };
        a.addEventListener("keyup", (e) => {
          if (e.key.length === 1 || e.key === "Backspace") { items = a.value.length < 3 ? [] : [a.value + ", Portland, OR, USA", a.value + ", Seattle, WA, USA"]; active = -1; }
        });
        setInterval(draw, 40); // redraw constantly: elements never survive long enough to click
        a.addEventListener("keydown", (e) => {
          if (e.key === "ArrowDown") { active = Math.min(active + 1, items.length - 1); draw(); }
          if (e.key === "Enter" && active >= 0) { a.value = items[active]; items = []; active = -1; draw(); window.picked = a.value; } // no preventDefault, like a careless widget
        });
      </script>`));
    handOffs.length = 0;
    assert.equal(await fillSteps({ ...ctx, profile: { ...testProfile, addressLine2: "" } }, RULES), "final-step");
    assert.equal(await cdp.evaluate<string>("window.picked"), "1 Main St, Seattle, WA, USA");
    assert.equal(await cdp.evaluate<boolean>("window.submitted"), false);
  });

  // Hand-offs recorded without the stand-in user answering, for pages with no #mmn box.
  const noUser = { ...ctx, profile: { ...testProfile, addressLine2: "" }, handOff: async (reason: string) => { handOffs.push(reason); } };

  await check("asks a lookup again when a late answer to a shorter query replaces its list (Barclays)", async () => {
    // Barclays (observed live): every key press sends a query and answers come back out of
    // order, so the list often ends up answering "12 M" rather than the whole street: five
    // other streets with our house number. Asking again for the whole street lists ours.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <form id="f" action="javascript:void(0)">
        <label for="a">Address line 1</label><input id="a" role="combobox" aria-autocomplete="list" aria-controls="list" aria-expanded="false" autocomplete="off" required>
        <ul id="list" role="listbox"></ul>
        <button type="submit">Submit</button>
      </form>
      <script>
        window.submitted = false;
        f.addEventListener("submit", () => { window.submitted = true; });
        // The service answers with its first five matches.
        const known = ["1 Madison Ave New York, NY 10010", "1 Magnolia Dr Austin, TX 78701", "1 Maple Ave Portland, OR 97201",
          "1 Market St San Francisco, CA 94105", "1 Marina Blvd Miami, FL 33131", "1 Main St Seattle, WA 98101", "1 Main St Boise, ID 83702"];
        const show = (q) => {
          const found = known.filter((k) => k.toLowerCase().startsWith(q.toLowerCase())).slice(0, 5);
          list.innerHTML = found.map((t) => '<li role="option"><span>' + t + '</span></li>').join("");
          a.setAttribute("aria-expanded", String(found.length > 0));
          for (const li of list.children) li.addEventListener("click", () => { window.picked = li.innerText; list.innerHTML = ""; a.setAttribute("aria-expanded", "false"); });
        };
        a.addEventListener("input", () => {
          const q = a.value;
          // The answer to the first three characters is slow, so it arrives last.
          if (q.length >= 3) setTimeout(() => show(q), q.length === 3 ? 200 : 60);
        });
      </script>`));
    handOffs.length = 0;
    assert.equal(await fillSteps(noUser, RULES), "final-step");
    assert.equal(await cdp.evaluate<string>("window.picked"), "1 Main St Seattle, WA 98101");
    assert.deepEqual(handOffs, []);
    assert.equal(await cdp.evaluate<boolean>("window.submitted"), false);
  });

  await check("clicks a suggestion list that repositions itself after a scroll (Carvana)", async () => {
    // Carvana (observed live): the form is a fixed dialog over a page that scrolls, and the
    // address list sits on the page, put back under the box whenever the page scrolls.
    // Scrolling to the suggestion first moved it, and the press then missed it.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <div style="height: 3000px">Financing</div>
      <div style="position: fixed; inset: 0; padding: 560px 40px 0; background: #fff">
        <label for="a">Home address</label><input id="a" name="address.street" role="combobox" aria-autocomplete="list" aria-controls="pop">
        <div style="height: 80px"></div>
        <label for="c">City</label><input id="c" name="address.city"><label for="z">ZIP code</label><input id="z" name="address.zip">
        <button>Get my terms</button>
      </div>
      <div id="pop" role="listbox" style="position: absolute; z-index: 1; background: #eee"></div>
      <script>
        const place = () => { const r = a.getBoundingClientRect(); pop.style.top = (r.bottom + scrollY) + "px"; pop.style.left = (r.left + scrollX) + "px"; };
        addEventListener("scroll", () => setTimeout(place, 0));
        a.addEventListener("keyup", () => {
          pop.innerHTML = a.value.length < 3 ? "" : '<div role="option" style="padding: 12px">' + a.value + ', Seattle, WA 98101</div>';
          place();
          // The list stays open after a pick.
          pop.firstChild?.addEventListener("click", (e) => { window.picked = e.currentTarget.innerText; c.value = "Seattle"; z.value = "98101"; });
        });
      </script>`));
    handOffs.length = 0;
    assert.equal(await fillSteps(noUser, { ...RULES, submit: /^get my terms$/i }), "final-step");
    assert.equal(await cdp.evaluate<string>("window.picked"), "1 Main St, Seattle, WA 98101");
    assert.deepEqual(handOffs, []);
  });

  await check("picks by keyboard when the list, not the box, names the highlighted suggestion (Carvana)", async () => {
    // Carvana (observed live): arrowing down sets aria-activedescendant on the list, while
    // the box has none and the option keeps aria-selected="false".
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <label for="a">Home address</label><input id="a" name="address.street" role="combobox" aria-autocomplete="list">
      <div id="pop" role="listbox"></div>
      <label for="c">City</label><input id="c" name="address.city"><label for="z">ZIP code</label><input id="z" name="address.zip">
      <button>Get my terms</button>
      <script>
        a.addEventListener("keyup", (e) => {
          if (e.key.length !== 1) return;
          pop.removeAttribute("aria-activedescendant");
          // A click on the option does nothing here: only the keyboard picks.
          pop.innerHTML = a.value.length < 3 ? "" : '<div role="option" id="o0" aria-selected="false">' + a.value + ', Seattle, WA 98101</div>';
        });
        a.addEventListener("keydown", (e) => {
          if (e.key === "ArrowDown" && pop.firstChild) pop.setAttribute("aria-activedescendant", "o0");
          if (e.key === "Enter" && pop.getAttribute("aria-activedescendant")) { window.picked = o0.innerText; c.value = "Seattle"; z.value = "98101"; }
        });
      </script>`));
    handOffs.length = 0;
    assert.equal(await fillSteps(noUser, { ...RULES, submit: /^get my terms$/i }), "final-step");
    assert.equal(await cdp.evaluate<string>("window.picked"), "1 Main St, Seattle, WA 98101");
    assert.deepEqual(handOffs, []);
  });

  await check("scrolls to a Next button that a scrolling dialog clips (Carvana)", async () => {
    // Carvana (observed live): on the income step, Next sits below the visible part of the
    // dialog's scrolling body, so a press where it is lands on the page behind the dialog.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <div style="position: fixed; top: 0; left: 0; width: 600px; height: 300px; overflow: auto; background: #fff">
        <label for="fn">First name</label><input id="fn">
        <div style="height: 360px"></div>
        <button id="next">Next</button>
        <div style="height: 400px"></div>
      </div>
      <script>next.addEventListener("click", () => { document.body.innerHTML = "<p>Review</p><button>Submit</button>"; window.advanced = true; });</script>`));
    handOffs.length = 0;
    assert.equal(await fillSteps(noUser, { ...RULES, maxSteps: 2 }), "final-step");
    assert.equal(await cdp.evaluate<boolean>("!!window.advanced"), true);
    assert.deepEqual(handOffs, []);
  });

  await check("hands an account sign-in step to the user (Carvana)", async () => {
    // Carvana (observed live): after income it asks for an email to sign in or create an
    // account, with CONTINUE and CONTINUE WITH GOOGLE; only the user should do that.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <label for="e">Email</label><input id="e" type="email">
      <button id="c">CONTINUE</button><button>CONTINUE WITH GOOGLE</button>
      <script>c.addEventListener("click", () => { window.continued = true; });</script>`));
    const reasons: string[] = [];
    const wallCtx = { ...ctx, handOff: async (reason: string) => {
      reasons.push(reason);
      await cdp.evaluate(`document.body.innerHTML = "<p>Terms</p><button>Get my terms</button>"`);
    } };
    assert.equal(await fillSteps(wallCtx, { ...RULES, submit: /^get (my )?terms$/i }), "final-step");
    assert.equal(reasons.length, 1);
    assert.match(reasons[0] ?? "", /sign in or create an account/);
    assert.equal(await cdp.evaluate<boolean>("!!window.continued"), false);
  });

  await check("reads an open dialog, not the marketing copy behind it, for results (Carvana)", async () => {
    // Carvana (observed live): the account step is a dialog over the Financing page, whose copy
    // says "in less than 5 minutes you're pre-qualified!"; that is not a results page.
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <h1>Financing</h1><p>Answer a few questions and in less than 5 minutes you're pre-qualified! No hit to your credit.</p>
      <div role="dialog" aria-modal="true">
        <label for="e">Email</label><input id="e" type="email">
        <button id="c">CONTINUE</button><button>CONTINUE WITH GOOGLE</button>
      </div>`));
    const reasons: string[] = [];
    const dialogCtx = { ...ctx, handOff: async (reason: string) => {
      reasons.push(reason);
      await cdp.evaluate(`document.querySelector("[role=dialog]").innerHTML = "<p>Review</p><button>Get my terms</button>"`);
    } };
    assert.equal(await fillSteps(dialogCtx, { ...RULES, submit: /^get (my )?terms$/i }), "final-step");
    assert.equal(reasons.length, 1);
    assert.match(reasons[0] ?? "", /sign in or create an account/);
  });

  await check("creates the account on an opted-in site with the saved password (Carvana)", async () => {
    // Carvana (per the user): email with CONTINUE / CONTINUE WITH GOOGLE, then a password, then submit.
    await cdp.goto("data:text/html," + encodeURIComponent(`<div id="page"></div>
      <script>
        const pages = [
          '<label for="e">Email</label><input id="e" type="email"><button id="go">CONTINUE</button><button id="g">CONTINUE WITH GOOGLE</button>',
          '<label for="p">Create a password</label><input id="p" type="password"><label for="p2">Confirm password</label><input id="p2" type="password"><button id="go">CONTINUE</button>',
          '<p>Review</p><button>Submit app</button>',
        ];
        let n = 0;
        const show = () => {
          page.innerHTML = pages[n];
          document.getElementById("go")?.addEventListener("click", () => {
            if (n === 0) window.email = e.value;
            if (n === 1) window.passwordsMatch = p.value === p2.value && p.value === "correct horse battery";
            n++; show();
          });
          document.getElementById("g")?.addEventListener("click", () => { window.google = true; });
        };
        show();
      </script>`));
    handOffs.length = 0;
    const withPassword = { ...ctx, profile: { ...testProfile, accountPassword: "correct horse battery" } };
    const rules = { ...RULES, submit: /^submit( (my )?app(lication)?)?$/i, account: /^(continue|create (my |an )?account|sign up)$/i };
    assert.equal(await fillSteps(withPassword, rules), "final-step");
    assert.deepEqual(handOffs, []);
    assert.equal(await cdp.evaluate<string>("window.email"), "test@example.com");
    assert.equal(await cdp.evaluate<boolean>("window.passwordsMatch"), true);
    assert.equal(await cdp.evaluate<boolean>("!!window.google"), false);
  });

  await check("walks Upgrade's recorded flow and stops at Check Your Rate on the account step", async () => {
    // Upgrade's personal loan funnel as recorded live (Oct 2026): loan choices and personal
    // details, then income, then "Create an Account" with the agreements and the submit button.
    await cdp.goto("data:text/html," + encodeURIComponent(`<meta charset="utf-8"><div id="page"></div>
      <p>Checking your rate won’t impact your credit score.*</p>
      <script>
        const pages = [
          '<h1>Let\\'s get started with some basic information</h1>' +
            '<label for="amt">Loan amount ($1,000 to $75,000)</label><input id="amt" name="desiredAmount" inputmode="numeric">' +
            '<div id="pl">Loan purpose</div><div id="purpose" role="combobox" tabindex="0" aria-labelledby="pl"><span class="placeholder"></span></div>' +
            '<label for="fn">First name</label><input id="fn" name="borrowerFirstName">' +
            '<label for="ln">Last name</label><input id="ln" name="borrowerLastName">' +
            '<label for="st">Home address (APT#, Unit, Suite, Etc.)</label><input id="st" name="borrowerStreet" role="combobox" aria-autocomplete="list"><ul id="list" role="listbox"></ul>' +
            '<label for="c">City</label><input id="c" name="borrowerCity"><label for="s">State</label><input id="s" name="borrowerState">' +
            '<label for="z">ZIP code</label><input id="z" name="borrowerZipCode">' +
            '<label for="d">Date of birth (MM/DD/YYYY)</label><input id="d" name="borrowerDateOfBirth">' +
            '<fieldset><legend>Primary Phone Number</legend>' +
            '<input id="p1" name="borrowerPhoneNumber" aria-label="Primary Phone Number area code" maxlength="3" required>' +
            '<input id="p2" name="borrowerPhoneNumber" aria-label="Primary Phone Number first 3 digits" maxlength="3" required>' +
            '<input id="p3" name="borrowerPhoneNumber" aria-label="Primary Phone Number last 4 digits" maxlength="4" required></fieldset>' +
            '<button>Add mobile phone (Optional)</button><button id="go">Continue</button>',
          '<label for="inc">$ Individual Annual Income</label><input id="inc" name="borrowerIncome">' +
            '<label for="add">$ Additional Annual Income (Optional)</label><input id="add" name="borrowerAdditionalIncome">' +
            '<button id="go">Continue</button>',
          '<p>Last step before you get your rate</p><h2>Create an Account</h2>' +
            '<label for="em">Email Address</label><input id="em" name="username" type="email">' +
            '<label for="pw">Password</label><input id="pw" name="password" type="password">' +
            '<label><input type="checkbox" id="agree" name="agreements"> I have read and agree to the ESIGN Act Consent, Terms of Use, Credit Profile Authorization, Privacy Policy, and I authorize Upgrade to verify my income.</label>' +
            '<button>Terms of Use</button><button id="rate" onclick="window.submitted = true">Check Your Rate</button>',
        ];
        window.seen = {};
        let n = 0;
        const show = () => {
          page.innerHTML = pages[n];
          if (n === 0) st.addEventListener("keyup", () => {
            list.innerHTML = st.value.length < 3 ? "" : '<li role="option">' + st.value + ', Seattle, WA, USA</li>';
            list.querySelector("li")?.addEventListener("click", (e) => { st.value = e.target.innerText; list.innerHTML = ""; c.value = "Seattle"; s.value = "WA"; z.value = "98101"; });
          });
          document.getElementById("go")?.addEventListener("click", () => {
            if (n === 0) {
              if (!amt.value || purpose.querySelector(".placeholder")) return;
              Object.assign(window.seen, { amt: amt.value, phone: [p1.value, p2.value, p3.value], street: st.value, dob: d.value });
            }
            if (n === 1) Object.assign(window.seen, { inc: inc.value, add: add.value });
            n++; show();
          });
        };
        show();
      </script>`));
    const reasons: string[] = [];
    const upgradeCtx = {
      ...ctx,
      profile: { ...testProfile, addressLine2: "", accountPassword: "correct horse battery" },
      handOff: async (reason: string) => {
        reasons.push(reason);
        // Stand in for the user choosing how much to borrow and what for (the first hand-off).
        if (reasons.length > 1) return;
        await cdp.fill("#amt", "10000");
        await cdp.evaluate(`purpose.innerHTML = "<span>Debt Consolidation</span>"`);
      },
    };
    await requireSoftPullDisclosure(cdp, upgradeLoan); // the page's curly apostrophe
    assert.equal(await upgradeLoan.fill(upgradeCtx), "final-step");
    assert.deepEqual(reasons, [
      "Enter the loan amount and purpose you want in the panel, then click Continue in the sidebar.",
      "It needs I have read and agree to the ESIGN Act Consent, Terms of Use, Credit Profile Authorization, Privacy (...) filled in. Then click Continue in the sidebar.",
    ]);
    assert.deepEqual(await cdp.evaluate("window.seen"), {
      amt: "10000", phone: ["206", "555", "0100"], street: "1 Main St, Seattle, WA, USA", dob: "01/15/1990", inc: "85000", add: "",
    });
    assert.deepEqual(
      await cdp.evaluate(`({ em: em.value, pw: pw.value, agree: agree.checked, submitted: !!window.submitted })`),
      { em: "test@example.com", pw: "correct horse battery", agree: false, submitted: false },
    );
  });

  await check("hands a code box the site doesn't mark up to the user, never the saved password (Upgrade)", async () => {
    // Upgrade (observed live): an emailed passcode, one box per digit, plain text inputs.
    await cdp.goto("data:text/html," + encodeURIComponent(`<p>Enter the code we sent you</p>
      <input name="passcode" aria-label="passcode input digit 1" inputmode="numeric" maxlength="1">
      <input name="passcode" aria-label="passcode input digit 2" inputmode="numeric" maxlength="1">`));
    const reasons: string[] = [];
    await handOffIfBlocked({ ...ctx, handOff: async (reason: string) => void reasons.push(reason) });
    assert.equal(reasons.length, 1);
    assert.match(reasons[0] ?? "", /verification code/);
  });

  await check("types an emailed code one character per box into boxes that set no length (Booking.com)", async () => {
    // Booking.com (observed live): six one-time-code boxes with no maxlength, each moving the
    // focus on once it holds a character, and a "Verify email" that sends them.
    await cdp.goto("data:text/html," + encodeURIComponent(`<form onsubmit="event.preventDefault(); window.sent = [...document.querySelectorAll('[name^=code_]')].map((b) => b.value).join(''); document.body.innerHTML = '<p>Welcome</p>'">
      <p>We sent a verification code to your email. Enter this code to continue.</p>
      ${[0, 1, 2, 3, 4, 5].map((i) => `<input type="text" name="code_${i}" autocomplete="one-time-code" aria-label="Enter verification code character ${i + 1} of 6">`).join("")}
      <button>Verify email</button></form>
      <script>
        const boxes = [...document.querySelectorAll("[name^=code_]")];
        boxes.forEach((box, i) => box.addEventListener("input", () => { box.value = box.value.slice(-1); if (box.value) boxes[i + 1]?.focus(); }));
      </script>`));
    const reasons: string[] = [];
    const email = { kind: "code" as const, confirm: /^verify email$/i, read: async () => ({ found: "4KQZ7B" }) };
    await handOffIfBlocked({ ...ctx, email, handOff: async (reason: string) => void reasons.push(reason) });
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.sent"), "4KQZ7B");
  });

  await check("sends a typed code with the button beside its box where the declared button's words aren't on the page (Eventbrite)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<form onsubmit="event.preventDefault(); window.sent = otp.value; document.body.innerHTML = '<p>Let us set up your account</p>'">
      <p>Check your email for a code</p><label for="otp">Enter code</label><input id="otp" autocomplete="one-time-code">
      <button>Verify</button></form><button type="button">Resend code</button>`));
    const reasons: string[] = [];
    const email = { kind: "code" as const, confirm: /^submit$/i, read: async () => ({ found: "604918" }) };
    await handOffIfBlocked({ ...ctx, email, handOff: async (reason: string) => void reasons.push(reason) });
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.sent"), "604918");
  });

  await check("finds and types an emailed code into boxes labelled only \"Digit 1 of 6\" (Harris Teeter)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<form onsubmit="event.preventDefault(); window.sent = [...document.querySelectorAll('input')].map((b) => b.value).join(''); document.body.innerHTML = '<p>Welcome</p>'">
      <p>We have sent a code to your email that expires in 20 minutes. Please enter it below.</p>
      ${[1, 2, 3, 4, 5, 6].map((i) => `<input type="text" inputmode="numeric" maxlength="1" name="otpDigit${i}" aria-label="Digit ${i} of 6">`).join("")}
      <button>Verify Code</button></form>
      <script>
        const boxes = [...document.querySelectorAll("input")];
        boxes.forEach((box, i) => box.addEventListener("input", () => { if (box.value) boxes[i + 1]?.focus(); }));
      </script>`));
    const reasons: string[] = [];
    const email = { kind: "code" as const, confirm: /^verify code$/i, read: async () => ({ found: "604918" }) };
    await handOffIfBlocked({ ...ctx, email, handOff: async (reason: string) => void reasons.push(reason) });
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.sent"), "604918");
  });

  await check("sends a typed code with a web component's button whose wording comes through a slot (Etsy)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<div data-access-gateway-email-confirmation>
      <p>Enter the code we emailed you.</p><label for="otp">Verification code</label><input id="otp" autocomplete="one-time-code">
      <x-button>Verify</x-button></div><p>Resend code in 42s</p>
      <script>
        customElements.define("x-button", class extends HTMLElement {
          constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = "<button><slot></slot></button>"; this.shadowRoot.querySelector("button").addEventListener("click", () => { window.sent = otp.value; }); }
        });
      </script>`));
    const reasons: string[] = [];
    const email = { kind: "code" as const, read: async () => ({ found: "482913" }) };
    await handOffIfBlocked({ ...ctx, email, handOff: async (reason: string) => void reasons.push(reason) }, [{ selector: "[data-access-gateway-email-confirmation]", what: "the code Example emailed you", emailed: true }]);
    assert.equal(await cdp.evaluate("window.sent"), "482913");
  });

  /**
   * A create form whose button opens the site's code step at the same address (Musely's, recorded
   * live in Oct 2026: "Continue" then a code it emails): `step` is the code step's markup, whose
   * script calls `verified()` once the code is sent, and `account` what that shows.
   */
  const codeStepSignup = (step: string) => `<h1>Sign up</h1><form id="f" action="javascript:void(0)">
      <label for="fn">First name</label><input id="fn" required><label for="ln">Last name</label><input id="ln" required>
      <label for="em">Email</label><input id="em" type="email" required>
      <label for="pw">Password</label><input id="pw" type="password" autocomplete="new-password" required>
      <label for="pw2">Confirm password</label><input id="pw2" type="password" autocomplete="new-password" required>
      <button type="button" id="go">Continue</button></form>
      <script>
        const verified = () => { window.verified = code.value; document.body.innerHTML = '<h1>Welcome to your account</h1><a href="#">Your skin profile</a>'; };
        go.onclick = () => { document.body.innerHTML = ${JSON.stringify(step)}; for (const s of document.body.querySelectorAll("script")) { const n = document.createElement("script"); n.textContent = s.textContent; s.replaceWith(n); } };
      </script>`;
  const CODE_STEP_RULES: StepRules = { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 3 };

  await check("sends an emailed code typed into a code step of its own with its form's button, and counts it sent once the step goes (Musely)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(codeStepSignup(`<form action="javascript:void(0)" onsubmit="verified()">
      <p>We emailed you a code.</p><label for="code">Verification code</label><input id="code" autocomplete="one-time-code"><button>Verify</button></form>`)));
    const reasons: string[] = [];
    const email = { kind: "code" as const, read: async () => ({ found: "482913" }) };
    const run = { ...ctx, profile: signupProfile, allowSubmit: true, email, handOff: async (reason: string) => { reasons.push(reason); throw new Error("handed off"); } };
    assert.equal(await fillSteps(run, CODE_STEP_RULES), "submitted");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.verified"), "482913");
  });

  await check("sends an emailed code typed into a code step with no button by pressing Enter (Musely)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(codeStepSignup(`<form action="javascript:void(0)" onsubmit="verified()">
      <p>We emailed you a code.</p><label for="code">Verification code</label><input id="code" autocomplete="one-time-code"></form>`)));
    const reasons: string[] = [];
    const email = { kind: "code" as const, read: async () => ({ found: "482913" }) };
    const run = { ...ctx, profile: signupProfile, allowSubmit: true, email, handOff: async (reason: string) => { reasons.push(reason); throw new Error("handed off"); } };
    assert.equal(await fillSteps(run, CODE_STEP_RULES), "submitted");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.verified"), "482913");
  });

  await check("never calls a sign-up sent while its code step stays, the code typed and sent (Musely)", async () => {
    // Its Verify does nothing the run can see: the page stays on the code step, with no account.
    await cdp.goto("data:text/html," + encodeURIComponent(codeStepSignup(`<form action="javascript:void(0)" onsubmit="window.tries = (window.tries || 0) + 1">
      <p>We emailed you a code.</p><label for="code">Verification code</label><input id="code" autocomplete="one-time-code"><button>Verify</button></form>`)));
    const reasons: string[] = [];
    const email = { kind: "code" as const, read: async () => ({ found: "482913" }) };
    const run = { ...ctx, profile: signupProfile, allowSubmit: true, email, handOff: async (reason: string) => { reasons.push(reason); throw new Error("handed off"); } };
    await assert.rejects(fillSteps(run, CODE_STEP_RULES), /handed off/);
    assert.deepEqual(reasons, ["I typed the code from your email and sent it, but the site still shows its code step, so the account isn't made. The site is asking for a verification code. Complete it in the panel, then click Continue in the sidebar."]);
    assert.deepEqual(await cdp.evaluate("({ tries: window.tries, verified: window.verified ?? null })"), { tries: 1, verified: null });
    // Where the user said they were done but the step still shows (or no code was typed at all), it
    // isn't sent either: the run fails, saying so.
    await cdp.goto("data:text/html," + encodeURIComponent(codeStepSignup(`<form action="javascript:void(0)">
      <p>We emailed you a code.</p><label for="code">Verification code</label><input id="code" autocomplete="one-time-code"><button>Verify</button></form>`)));
    reasons.length = 0;
    const attended = { ...ctx, profile: signupProfile, allowSubmit: true, handOff: async (reason: string) => { reasons.push(reason); await cdp.fill("#code", "000000"); } };
    await assert.rejects(fillSteps(attended, CODE_STEP_RULES), /^Error: The site still shows its code step, so the account wasn't made$/);
    assert.equal(reasons.length, 2);
    assert.equal(reasons[1], "The site still shows its code step, so the account isn't made until its code is sent. Send it with the site's button in the panel, then click Continue in the sidebar.");
  });

  await check("types an emailed code into a box of the create form itself and goes on filling it, its create button sending the code (Nike)", async () => {
    // Nike's join form shows its emailed code's box among the boxes it still asks for: the code goes
    // in with the rest, by "Create Account".
    await cdp.goto("data:text/html," + encodeURIComponent(`<h1>Now let's make you a Member.</h1><form id="f" action="javascript:void(0)">
      <label for="code">Code</label><input id="code" name="verificationCode" autocomplete="one-time-code">
      <label for="fn">First name</label><input id="fn" required><label for="ln">Last name</label><input id="ln" required>
      <label for="pw">Password</label><input id="pw" type="password" autocomplete="new-password" required>
      <button type="button" id="go">Create Account</button></form>
      <script>go.onclick = () => { window.sent = { code: code.value, fn: fn.value }; document.body.innerHTML = "<h1>Welcome</h1>"; };</script>`));
    const reasons: string[] = [];
    const email = { kind: "code" as const, read: async () => ({ found: "48291375" }) };
    const run = { ...ctx, profile: signupProfile, allowSubmit: true, email, handOff: async (reason: string) => { reasons.push(reason); throw new Error("handed off"); } };
    assert.equal(await fillSteps(run, SIGNUP_RULES), "submitted");
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate("window.sent"), { code: "48291375", fn: testProfile.firstName });
  });

  await check("verifies an emailed code with the site's declared button, the code's box and button then gone, and goes on to create (Azure AD B2C: MSC, Costco)", async () => {
    // Azure AD B2C's email verification: "Send verification code", then the code box and "Verify
    // code", both hidden once the code is verified ("E-mail address verified. You can now continue.").
    await cdp.goto("data:text/html," + encodeURIComponent(`<form id="f" action="javascript:void(0)">
      <label for="email">Email Address</label><input id="email" type="email" required>
      <button type="button" id="send">Send verification code</button>
      <div id="ver" hidden><label for="vc">Verification code</label><input id="vc" autocomplete="one-time-code"><button type="button" id="verify">Verify code</button></div>
      <p id="ok" hidden>E-mail address verified. You can now continue.</p>
      <label for="np">New Password</label><input id="np" type="password" autocomplete="new-password" required>
      <label for="cp">Confirm New Password</label><input id="cp" type="password" autocomplete="new-password" required>
      <button type="button" id="create">Create</button></form>
      <script>
        send.onclick = () => { ver.hidden = false; send.hidden = true; };
        verify.onclick = () => { if (vc.value === "604918") { window.verified = true; ver.hidden = true; ok.hidden = false; } };
        create.onclick = () => { window.created = window.verified === true; document.body.innerHTML = "<h1>Welcome</h1>"; };
      </script>`));
    const reasons: string[] = [];
    const email = { kind: "code" as const, confirm: /^verify code$/i, read: async () => ({ found: "604918" }) };
    const run = { ...ctx, profile: signupProfile, allowSubmit: true, email, handOff: async (reason: string) => { reasons.push(reason); throw new Error("handed off"); } };
    assert.equal(await fillSteps(run, { next: /^send verification code$/i, submit: /^create$/i, signUp: true, maxSteps: 3 }), "submitted");
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.created"), true);
  });

  await check("tells a web component's host of a dropdown picked and a box typed in its shadow root, as a person's input does (American Airlines)", async () => {
    // American Airlines' enrollment (recorded live, Oct 2026): React keeps the form's state from
    // each adc-select host's input event, which reaches it only composed out of its shadow root,
    // and the date of birth from the adc-date-input host's keyup alone. Its create button sends
    // that state, so a pick or a date the page never heard of comes back "Gender is required".
    await cdp.goto("data:text/html," + encodeURIComponent(`<div id="form">
      <x-text name="firstName" label="First name"></x-text>
      <x-date name="dob" label="Date of birth"></x-date>
      <x-select name="gender" label="Gender" options="Select your gender|Male (M)|Female (F)"></x-select>
      <x-select name="country" label="Country / region" options="Select a country/region|United States|Canada"></x-select>
      <button type="button" id="create">Create account</button></div>
      <script>
        window.state = {};
        const shadow = (el, html) => { el.attachShadow({ mode: "open" }).innerHTML = html; return el.shadowRoot; };
        customElements.define("x-text", class extends HTMLElement {
          connectedCallback() { shadow(this, '<label for="i">' + this.getAttribute("label") + '</label><input id="i" type="text">'); }
        });
        customElements.define("x-date", class extends HTMLElement {
          connectedCallback() { shadow(this, '<label for="d">' + this.getAttribute("label") + '</label><input id="d" type="text" placeholder="mm/dd/yyyy">'); }
        });
        customElements.define("x-select", class extends HTMLElement {
          connectedCallback() {
            const options = this.getAttribute("options").split("|").map((o, i) => '<option value="' + (i ? o : "") + '">' + o + '</option>').join("");
            shadow(this, '<label for="s">' + this.getAttribute("label") + '</label><select id="s" required>' + options + '</select>');
          }
          get value() { return this.shadowRoot.querySelector("select").value; }
        });
        document.querySelectorAll("x-select").forEach((host) => host.addEventListener("input", () => { state[host.getAttribute("name")] = host.value; }));
        document.querySelector("x-date").addEventListener("keyup", (e) => { state.dob = e.currentTarget.shadowRoot.querySelector("input").value; });
      </script>`));
    const reasons: string[] = [];
    const run = { ...ctx, profile: { ...signupProfile, gender: "male" as const }, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 }), "final-step");
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate("window.state"), { dob: "01/15/1990", gender: "Male (M)", country: "United States" });
  });

  await check("reads a step again when the site draws its boxes anew as a list is picked, and answers every box (Delta)", async () => {
    // Delta's "Contact Info" (recorded live, Oct 2026): picking the country, or the state, draws
    // every box of the step anew a moment later, keeping what was typed in its form's model.
    await cdp.goto("data:text/html," + encodeURIComponent(`<h2>Contact Info</h2><div id="step"></div><button type="button">Next</button>
      <script>
        window.model = { country: "", line1: "", city: "", state: "", zip: "" };
        window.draws = 0;
        const draw = () => {
          draws++;
          step.innerHTML = '<label for="c">Country/Region</label><select id="c"><option value="">Select One</option><option>Canada</option><option>United States</option></select>'
            + '<label for="a">Address Line 1</label><input id="a" type="text"><label for="t">City</label><input id="t" type="text">'
            + (model.country === "United States" ? '<label for="s">State/Province</label><select id="s"><option value="">Select One</option><option value="OR">Oregon</option><option value="WA">Washington</option></select>' : "")
            + '<label for="z">Postal Code</label><input id="z" type="text">';
          c.value = model.country; a.value = model.line1; t.value = model.city; z.value = model.zip;
          if (window.s) s.value = model.state;
          c.addEventListener("change", () => { model.country = c.value; setTimeout(draw, 300); });
          if (window.s) s.addEventListener("change", () => { model.state = s.value; setTimeout(draw, 300); });
          for (const [box, k] of [[a, "line1"], [t, "city"], [z, "zip"]]) box.addEventListener("input", () => { model[k] = box.value; });
        };
        draw();
      </script>`));
    const reasons: string[] = [];
    const started = Date.now();
    assert.equal(await fillSteps({ ...ctx, profile: signupProfile, handOff: async (reason: string) => void reasons.push(reason) }, { next: /(?!)/, submit: /^next$/i, signUp: true, maxSteps: 2 }), "final-step");
    assert.deepEqual(await cdp.evaluate("window.model"), { country: "United States", line1: "1 Main St", city: "Seattle", state: "WA", zip: "98101" });
    assert.deepEqual(reasons, []);
    // No box waited for in vain: each redraw is read again at once.
    assert.ok(Date.now() - started < 20_000, `took ${Date.now() - started} ms`);
  });

  await check("clicks a box once more when the page takes the focus back from it as it finishes drawing (Levi's)", async () => {
    // Levi's sign-up (Auth0, Oct 2026): on a first visit its email box loses the focus to the
    // page itself as the page finishes loading, just as it is clicked.
    await cdp.goto("data:text/html," + encodeURIComponent(`<label for="email">Email address</label><input id="email" name="email" type="email">
      <script>
        let first = true;
        email.addEventListener("focus", () => { if (first) { first = false; email.blur(); } });
      </script>`));
    await cdp.fill('input[name="email"]', "test@example.com");
    assert.equal(await cdp.evaluate(`document.querySelector('input[name="email"]').value`), "test@example.com");
  });

  await check("closes SecuredVisit's email lightbox over Garnet Hill's form by the cross in its corner, inside its frame", async () => {
    // Garnet Hill (recorded live, Oct 2026): an 800 by 500 frame from api.securedvisit.com, its
    // close a 60 by 61 cross 15 from the right and 17 from the top, over the registration form.
    const cross = `<button style="position:absolute;left:725px;top:17px;width:60px;height:61px" aria-label="Close Dialog" onclick="parent.postMessage('closed', '*')">x</button>`;
    await cdp.goto("data:text/html," + encodeURIComponent(`<form class="t-registration" onsubmit="return false">
        <label for="e">Email Address</label><input id="e" type="email"><label for="logonPassword">Password</label><input id="logonPassword" type="password">
        <button type="button" onclick="this.form.innerHTML = '<h2>Account Information</h2><label for=f>First Name</label><input id=f><button type=button>Save</button>'">Continue</button></form>
      <div class="fcopt-offer" style="position:fixed;left:20px;top:40px"><iframe src="about:blank#securedvisit.com/lightbox" style="width:800px;height:500px;border:0;display:block"></iframe></div>
      <script>
        document.querySelector("iframe").srcdoc = ${JSON.stringify(cross)};
        addEventListener("message", (e) => { if (e.data === "closed") document.querySelector(".fcopt-offer").remove(); });
      </script>`));
    const reasons: string[] = [];
    await garnetHill.fill({ ...ctx, profile: signupProfile, handOff: async (reason: string) => void reasons.push(reason) });
    assert.equal(await cdp.evaluate("!!document.querySelector('.fcopt-offer')"), false);
    assert.ok(!reasons.some((r) => /pop-up covers/.test(r)), reasons.join(" | "));
  });

  await check("ends a sign-up as an existing account when the site's own dialog says so over the form's button (Michaels)", async () => {
    // Michaels (recorded live, Oct 2026): typing a phone number it knows opens "Verify your
    // account", outside the form and over it, and the form's Continue goes.
    await cdp.goto("data:text/html," + encodeURIComponent(`<form id="f" onsubmit="return false"><label for="em">Email</label><input id="em" type="email" name="email">
        <label for="ph">Phone Number</label><input id="ph" type="tel" name="phoneNumber"><button id="go">Continue</button></form>
      <script>
        ph.addEventListener("input", () => {
          if (ph.value.replace(/\D/g, "").length < 10 || document.getElementById("dlg")) return;
          go.remove();
          document.body.insertAdjacentHTML("beforeend", '<div id="dlg" role="dialog" aria-modal="true" style="position:fixed;inset:0;background:#fff"><h2>Verify your account</h2><p>We found an existing account. Verify your account to sign in.</p><button>Send Verification Email</button></div>');
        });
      </script>`));
    const reasons: string[] = [];
    const run = { ...ctx, profile: signupProfile, handOff: async (reason: string) => void reasons.push(reason) };
    assert.equal(await fillSteps(run, { next: /(?!)/, submit: /^continue$/i, signUp: true, form: "#f", existingAccount: /\bwe found an existing account\b/i, maxSteps: 2 }), "existing-account");
    assert.deepEqual(reasons, []);
  });

  await check("types an emailed code into one-digit boxes that keep only keys 0 to 9 by their keyCode (Harris Teeter)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<form onsubmit="event.preventDefault(); window.sent = [...document.querySelectorAll('input')].map((b) => b.value).join(''); document.body.innerHTML = '<p>Welcome</p>'">
      <p>We have sent a code to your email. Please enter it below.</p>
      ${[1, 2, 3, 4, 5, 6].map((i) => `<input type="text" inputmode="numeric" maxlength="1" name="otpDigit${i}" aria-label="Digit ${i} of 6">`).join("")}
      <button>Verify Code</button></form>
      <script>
        const boxes = [...document.querySelectorAll("input")];
        boxes.forEach((box, i) => box.addEventListener("keydown", (e) => {
          if (e.keyCode === 8) return;
          e.preventDefault();
          if (e.keyCode >= 48 && e.keyCode <= 57) { box.value = String.fromCharCode(e.keyCode); boxes[i + 1]?.focus(); }
        }));
      </script>`));
    const reasons: string[] = [];
    const email = { kind: "code" as const, confirm: /^verify code$/i, read: async () => ({ found: "604918" }) };
    await handOffIfBlocked({ ...ctx, email, handOff: async (reason: string) => void reasons.push(reason) });
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.sent"), "604918");
  });

  await check("takes a step's code boxes the code's way, from Gmail, never as questions for the user (Harris Teeter)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<h1>Step 2 of 8</h1><form id="f" onsubmit="event.preventDefault(); window.sent = [...document.querySelectorAll('[name^=otp]')].map((b) => b.value).join(''); document.body.innerHTML = '<p>Welcome</p>'">
      <p>We have sent a code to your email. Please enter it below.</p>
      ${[1, 2, 3, 4, 5, 6].map((i) => `<input type="text" inputmode="numeric" maxlength="1" name="otpDigit${i}" aria-label="Digit ${i} of 6" required>`).join("")}
      <button>Verify Code</button></form>`));
    const reasons: string[] = [];
    const email = { kind: "code" as const, confirm: /^verify code$/i, read: async () => ({ found: "604918" }) };
    await fillSteps({ ...ctx, profile: signupProfile, email, handOff: async (reason: string) => void reasons.push(reason) }, { next: /^verify code$/i, submit: /^create account$/i, signUp: true, maxSteps: 2 }).catch(() => "");
    assert.ok(!reasons.some((r) => /It needs Digit/.test(r)), reasons.join(" / "));
    assert.equal(await cdp.evaluate("window.sent"), "604918");
  });

  await check("types an emailed code one digit per box where only the first box is marked one-time-code (Harris Teeter)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<form name="one-time-code" onsubmit="event.preventDefault()"><h1>Verify Your Email Address</h1>
      <p>We have sent a code to your email that expires in 20 minutes. Please enter it below.</p>
      ${[1, 2, 3, 4, 5, 6].map((i) => `<input type="number" aria-label="Digit ${i} of 6" inputmode="decimal" id="otc-${i}" ${i === 1 ? 'autocomplete="one-time-code"' : 'min="0" max="9" maxlength="1"'} required>`).join("")}
      </form>
      <script>
        const boxes = [...document.querySelectorAll("input")];
        boxes.forEach((box, i) => box.addEventListener("input", () => { if (box.value.length > 1) box.value = box.value.slice(0, 1); if (box.value) boxes[i + 1]?.focus(); if (boxes.every((b) => b.value)) { window.sent = boxes.map((b) => b.value).join(""); document.body.innerHTML = "<p>Welcome</p>"; } }));
      </script>`));
    const reasons: string[] = [];
    const email = { kind: "code" as const, read: async () => ({ found: "604918" }) };
    await handOffIfBlocked({ ...ctx, email, handOff: async (reason: string) => void reasons.push(reason) });
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.sent"), "604918");
  });

  await check("types an emailed code into split boxes of one character that move on by keydown", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<form onsubmit="event.preventDefault(); window.sent = [...document.querySelectorAll('input')].map((b) => b.value).join(''); document.body.innerHTML = '<p>Welcome</p>'">
      <p>Enter the verification code we emailed you.</p>
      ${[1, 2, 3, 4, 5, 6].map((i) => `<input type="text" inputmode="numeric" maxlength="1" aria-label="Verification code digit ${i}">`).join("")}
      <button>Verify</button></form>
      <script>
        const boxes = [...document.querySelectorAll("input")];
        boxes.forEach((box, i) => box.addEventListener("keydown", (e) => {
          if (e.key === "Backspace" && !box.value) { e.preventDefault(); if (boxes[i - 1]) { boxes[i - 1].value = ""; boxes[i - 1].focus(); } return; }
          if (!/^\\d$/.test(e.key)) return;
          e.preventDefault(); box.value = e.key; boxes[i + 1]?.focus();
        }));
      </script>`));
    const reasons: string[] = [];
    const email = { kind: "code" as const, confirm: /^verify$/i, read: async () => ({ found: "482913" }) };
    await handOffIfBlocked({ ...ctx, email, handOff: async (reason: string) => void reasons.push(reason) });
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.sent"), "482913");
  });

  await check("sends a typed emailed code with its form's own button when the site declares none (Etsy)", async () => {
    // Etsy's code step stays on the page, its box filled, until the code is sent.
    // Its box and its button sit apart, in no form, the button outside even the step's own element.
    await cdp.goto("data:text/html," + encodeURIComponent(`<div data-email-confirmation><h1>Confirm your email</h1>
      <div><div><div><label for="code">Your 6-digit code</label><input id="code" inputmode="numeric" autocomplete="one-time-code"></div></div></div>
      <p>Resend code in 43s</p></div>
      <div><button onclick="window.sent = code.value; document.body.innerHTML = '<p>Welcome</p>'">Submit</button></div>
      <button>Sign in</button>`));
    const reasons: string[] = [];
    const email = { kind: "code" as const, read: async () => ({ found: "482913" }) };
    const blockers = [{ selector: "[data-email-confirmation]", what: "the code Etsy emailed you", emailed: true }];
    await handOffIfBlocked({ ...ctx, email, handOff: async (reason: string) => void reasons.push(reason) }, blockers);
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.sent"), "482913");
  });

  await check("takes a code box the site clears as it accepts the code as sent, not refused (Harris Teeter)", async () => {
    // Once the sixth digit is in, the site checks the code, empties the box and moves on a moment later.
    await cdp.goto("data:text/html," + encodeURIComponent(`<p>We have sent a code to your email. Please enter it below.</p>
      <label for="code">Verification code</label><input id="code" autocomplete="one-time-code">
      <script>window.sends = 0; code.addEventListener("input", () => { if (code.value.length !== 6) return; window.sends++; window.sent = code.value; code.value = ""; setTimeout(() => (document.body.innerHTML = "<p>Welcome</p>"), 600); });</script>`));
    const reasons: string[] = [];
    const email = { kind: "code" as const, read: async () => ({ found: "604918" }) };
    await handOffIfBlocked({ ...ctx, email, handOff: async (reason: string) => void reasons.push(reason) });
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.sent"), "604918");
    // Typed once: a second try would send the code again.
    assert.equal(await cdp.evaluate("window.sends"), 1);
  });

  await check("types an emailed code again, slower, into a single box that dropped keys typed too fast", async () => {
    // A masked box that keeps a key only once 100 ms have passed since the last it kept.
    await cdp.goto("data:text/html," + encodeURIComponent(`<form onsubmit="event.preventDefault(); window.sent = otp.value; document.body.innerHTML = '<p>Welcome</p>'">
      <label for="otp">Verification code</label><input id="otp" autocomplete="one-time-code">
      <button>Confirm</button></form>
      <script>
        let kept = "", last = 0;
        otp.addEventListener("input", () => {
          const now = performance.now();
          if (otp.value.length > kept.length && now - last < 100) otp.value = kept;
          else { kept = otp.value; last = now; }
        });
      </script>`));
    const reasons: string[] = [];
    const email = { kind: "code" as const, confirm: /^confirm$/i, read: async () => ({ found: "77310" }) };
    await handOffIfBlocked({ ...ctx, email, handOff: async (reason: string) => void reasons.push(reason) });
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.sent"), "77310");
  });

  await check("leaves filled boxes alone once the site masks and relabels them (Carnival, Mission Lane)", async () => {
    // Observed live: on leaving a box, Carnival shows its email as "j•••e@example.com" and its
    // label gains a checkmark; Mission Lane shows the SSN as "***-**-6789".
    await cdp.goto("data:text/html," + encodeURIComponent(`<meta charset="utf-8">
      <label for="em" id="eml">Email</label><input id="em" name="email">
      <label for="ss" id="ssl">SSN or ITIN</label><input id="ss" name="ssn">
      <button>Submit</button>
      <script>
        window.typed = {};
        const mask = (input, label, hide) => input.addEventListener("blur", () => {
          if (!input.value || /[•*]/.test(input.value)) return;
          window.typed[input.id] = (window.typed[input.id] || 0) + 1;
          input.value = hide(input.value);
          label.textContent += " ✓";
        });
        mask(em, eml, (v) => v[0] + "•".repeat(v.indexOf("@") - 2) + v.slice(v.indexOf("@") - 1));
        mask(ss, ssl, (v) => "***-**-" + v.replace(/\D/g, "").slice(5));
      </script>`));
    handOffs.length = 0;
    assert.equal(await fillSteps(ctx, { ...RULES, next: /(?!)/ }), "final-step");
    assert.deepEqual(handOffs, []);
    assert.deepEqual(await cdp.evaluate("window.typed"), { em: 1, ss: 1 });
  });

  await check("formats an SSN for a field that expects dashes (Home Depot)", async () => {
    // Home Depot (observed live): maxlength 11, its mask adds dashes only as keys are pressed,
    // and Continue rejects bare digits with "Try again using a valid 9-digit Social Security Number".
    await cdp.goto("data:text/html," + encodeURIComponent(`
      <label for="s">Social Security Number</label><input id="s" maxlength="11" aria-required="true">
      <button id="go">Continue</button><button>Check my eligibility</button>
      <script>
        let lastKey = "";
        s.addEventListener("keydown", (e) => { lastKey = e.key; });
        s.addEventListener("input", (e) => {
          if (e.data !== lastKey) return; // pasted: left as is
          const d = s.value.replace(/\\D/g, "").slice(0, 9);
          s.value = [d.slice(0, 3), d.slice(3, 5), d.slice(5)].filter(Boolean).join("-");
        });
        go.addEventListener("click", () => {
          if (/^\\d{3}-\\d{2}-\\d{4}$/.test(s.value)) document.body.innerHTML = "<p>Review</p><button>Check my eligibility</button>";
          else s.setAttribute("aria-invalid", "true");
        });
      </script>`));
    handOffs.length = 0;
    assert.equal(await fillSteps(ctx, { ...RULES, next: /^continue$/i }), "final-step");
    assert.deepEqual(handOffs, []);
  });

  /**
   * Truist (observed live): one page on its "I'm not a client" tab. Suffix and State are
   * <input type="button" role="combobox"> dropdowns that show the choice as their value and,
   * while open, lay a transparent backdrop over the page (Angular CDK's) that a click closes.
   * The street is Google's lookup: no label element, only aria-placeholder="Street", and only
   * Google's "pac-target-input" class says it is a lookup. The soft pull authorization is a
   * plain checkbox, and the form's submit says only "Continue". State lists only the states
   * Truist serves.
   */
  const truistPage = (states: string[]) => `
    <p>Once you complete the form, we'll run a soft pull of your credit--with no impact to your credit score.</p>
    <button type="button">I'm not a client</button><button type="button">I'm a client</button>
    <form id="f" action="javascript:void(0)">
      ${[["fn", "First name"], ["mn", "Middle name (optional)"], ["ln", "Last name"]].map(([id, l]) => `<label for="${id}">${l}</label><input id="${id}" type="text">`).join("")}
      ${[["sfx", "Suffix (optional)", ["Jr", "Sr", "III"]], ["st", "State", states]].map(([id, l, options]) => `
        <div class="select"><label id="${id}-label" for="${id}">${l}</label>
          <input id="${id}" type="button" role="combobox" aria-expanded="false" aria-labelledby="${id}-label" autocomplete="off" value="">
          <div id="${id}-panel" class="panel" hidden>${(options as string[]).map((o) => `<div role="option">${o}</div>`).join("")}</div></div>`).join("")}
      <div><div><span>Street (No PO Boxes)</span></div>
        <input id="a1" type="text" aria-required="true" aria-placeholder="Street" required onpaste="return false" placeholder="Enter a location" autocomplete="off" class="tru-core-google-autocomplete pac-target-input"></div>
      <label for="a2">Apt / Suite / Other (optional)</label><input id="a2" type="text">
      <label for="city">City</label><input id="city" type="text">
      <label for="zip">Zip code</label><input id="zip" type="text">
      <label for="dob">Date of birth</label><input id="dob" type="text" inputmode="numeric" maxlength="10">
      <label for="ssn">Social Security number (SSN)</label><input id="ssn" type="password">
      <input id="ok" type="checkbox"><label for="ok">I agree to check for available offers without impacting my credit score.</label>
      <p>By checking the box and proceeding, we will initiate a "soft pull" of your credit and this will not affect your credit score.</p>
      <button type="submit">Continue</button>
    </form>
    <div class="pac-container" hidden></div>
    <style>
      .backdrop { position: fixed; inset: 0; z-index: 10; }
      .panel { position: relative; z-index: 11; background: white; }
    </style>
    <script>
      document.querySelectorAll(".select").forEach((box) => {
        const input = box.querySelector("input"), panel = box.querySelector(".panel");
        let backdrop = null;
        const close = () => { panel.hidden = true; input.setAttribute("aria-expanded", "false"); backdrop?.remove(); backdrop = null; };
        input.addEventListener("click", () => {
          panel.hidden = false; input.setAttribute("aria-expanded", "true"); input.setAttribute("aria-controls", panel.id);
          backdrop = document.createElement("div");
          backdrop.className = "cdk-overlay-backdrop cdk-overlay-backdrop-showing backdrop";
          backdrop.addEventListener("click", close);
          document.body.append(backdrop);
        });
        panel.querySelectorAll("[role=option]").forEach((o) => o.addEventListener("click", () => { input.value = o.innerText; close(); }));
      });
      const pac = document.querySelector(".pac-container");
      a1.addEventListener("input", () => {
        pac.hidden = !/^1 Main/i.test(a1.value);
        pac.innerHTML = '<div class="pac-item"><span class="pac-item-query">1 Main St</span><span>Seattle, WA, USA</span></div>';
        pac.querySelector(".pac-item").addEventListener("mousedown", (e) => { e.preventDefault(); a1.value = "1 Main St, Seattle, WA, USA"; a1.dataset.picked = "1"; pac.hidden = true; });
      });
      document.getElementById("f").addEventListener("submit", () => { window.submitted = true; });
    </script>`;
  const READ_TRUIST = `({
    fn: fn.value, mn: mn.value, ln: ln.value, sfx: sfx.value, a1: a1.value, picked: a1.dataset.picked === "1", a2: a2.value,
    city: city.value, st: st.value, zip: zip.value, dob: dob.value.replace(/\\D/g, ""), ssn: ssn.value.replace(/\\D/g, ""),
    ok: ok.checked, backdrop: !!document.querySelector(".cdk-overlay-backdrop"), submitted: !!window.submitted,
  })`;

  await check("fills Truist's one-page form, picks its Google street and input-button State, and stops at its Continue submit", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(truistPage(["Alabama", "Florida", "Washington", "West Virginia"])));
    await requireSoftPullDisclosure(cdp, truist);
    const reasons: string[] = [];
    assert.equal(await truist.fill({ ...ctx, handOff: async (reason: string) => void reasons.push(reason) }), "final-step");
    assert.deepEqual(await cdp.evaluate(READ_TRUIST), {
      fn: "Zelinda", mn: "", ln: "Quarrington", sfx: "", a1: "1 Main St, Seattle, WA, USA", picked: true, a2: "Apt 2",
      city: "Seattle", st: "Washington", zip: "98101", dob: "01151990", ssn: "123456789",
      ok: false, backdrop: false, submitted: false,
    });
    // The authorization is the user's to give, and the next click (Continue) is their submit.
    assert.deepEqual(reasons, ["It needs I agree to check for available offers without impacting my credit score filled in. Then click Continue in the sidebar."]);
  });

  await check("closes a dropdown behind its backdrop when it doesn't list the profile's state, and says so rather than ask it as a site question (Truist)", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(truistPage(["Alabama", "Florida", "West Virginia"])));
    const reasons: string[] = [];
    const listed: string[] = [];
    assert.equal(await truist.fill({ ...ctx, handOff: async (reason: string) => void reasons.push(reason), recordQuestions: async (asked) => void listed.push(...asked.map((q) => q.question)) }), "final-step");
    assert.deepEqual(listed, []);
    const form = await cdp.evaluate<{ st: string; backdrop: boolean; zip: string; submitted: boolean }>(READ_TRUIST);
    assert.deepEqual([form.st, form.backdrop, form.zip, form.submitted], ["", false, "98101", false]);
    assert.deepEqual(reasons, ["It needs State (the site doesn't list your state, so it may not be open to where you live) and I agree to check for available offers without impacting my credit score filled in. Then click Continue in the sidebar."]);
  });

  await check("opens Ollo's pre-approval from its offer-check page, fills it and stops at Check for Pre-Approval (Merrick Bank)", async () => {
    // Merrick Bank's Ollo (recorded live, Oct 2026): ollocard.com/credit-cards/pre-qualify's
    // "Check my offer" goes through applyforollo.com/HPO000D01 to
    // apply.ollocard.com/Application/Verify?utm_source=..., which drops its query once shown. One
    // page: First Name, M.I. (Optional), Last Name, Address Line 1 and 2, City, a State <select>
    // of codes and ZIP Code, none marked required, all with short maxlengths, and the submit
    // "CHECK FOR PRE-APPROVAL", with a hidden "View My Offer" button beside it.
    const start = `<meta charset="utf-8"><p>OLLO CARD OFFER CHECK</p><h1>See your Ollo offer in about 60 seconds</h1>
      <p>No impact to your credit score</p><p>Enter a few pieces of information to see available card offers designed for you. Checking won’t affect your credit score.</p>
      <button onclick="location.href = 'https://applyforollo.com/HPO000D01'">Check my offer</button><button>Learn More</button>`;
    const link = `<script>location.replace("https://apply.ollocard.com/Application/Verify?utm_source=hpo&utm_campaign=d01")</script>`;
    const states = ["AK", "AL", "WA", "WI"].map((s) => `<option value="${s}">${s}</option>`).join("");
    const box = (name: string, label: string, max: number) => `<label for="${name}">${label}</label><input type="text" id="${name}" name="${name}" maxlength="${max}">`;
    const verify = `<meta charset="utf-8"><script>history.replaceState(null, "", "/Application/Verify"); window.submitted = false;</script>
      <h1>Find your Ollo card</h1><h2>Check if You’re Pre-Approved</h2>
      <form id="f" onsubmit="submitted = true; return false"><input type="hidden" name="__RequestVerificationToken" value="t">
        ${box("FirstName", "First Name", 11)}${box("MiddleInitial", "M.I. (Optional)", 1)}${box("LastName", "Last Name", 14)}
        ${box("AddressLine1", "Address Line 1", 26)}<label for="AddressLine2">Address Line 2 (Optional)</label><input type="text" id="AddressLine2" name="AddressLine2" maxlength="26" placeholder="Apt, suite, floor">
        ${box("City", "City", 18)}<label for="StateSelect">State</label><select id="StateSelect" name="State"><option value="">Select</option>${states}</select>
        ${box("ZipCode", "ZIP Code", 5)}
        <p>By clicking 'Check for Pre-Approval', you authorize us to obtain information from your credit report through a soft inquiry to determine offer eligibility. This will not affect your credit score.</p>
        <button type="submit">CHECK FOR PRE-APPROVAL</button><button type="button" style="display:none">View My Offer</button>
      </form>`;
    const olloSession = session.fromPartition("merrick-e2e");
    olloSession.protocol.handle("https", (request) => {
      const url = new URL(request.url);
      const html = url.hostname === "apply.ollocard.com" ? verify : url.hostname === "applyforollo.com" ? link : start;
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
    });
    const olloWin = new BrowserWindow({ show: false, width: 1000, height: 900, webPreferences: { sandbox: true, contextIsolation: true, session: olloSession } });
    const olloCdp = new Cdp(olloWin.webContents, new AbortController().signal);
    olloCdp.attach();
    try {
      const reasons: string[] = [];
      const olloShapes: PageShape[] = [];
      const olloCtx = { ...ctx, cdp: olloCdp, handOff: async (reason: string) => void reasons.push(reason), recordPage: (s: PageShape) => void olloShapes.push(s) };
      await olloCdp.goto(merrick.startUrl);
      await requireSoftPullDisclosure(olloCdp, merrick);
      assert.equal(await merrick.fill(olloCtx), "final-step");
      assert.deepEqual(reasons, []);
      assert.deepEqual(
        await olloCdp.evaluate(`Object.fromEntries([...f.elements].filter(e => e.name && e.type !== "hidden").map(e => [e.name, e.value]).concat([["submitted", submitted]]))`),
        { FirstName: "Zelinda", MiddleInitial: "", LastName: "Quarrington", AddressLine1: "1 Main St", AddressLine2: "Apt 2", City: "Seattle", State: "WA", ZipCode: "98101", submitted: false },
      );
      assert.deepEqual(olloShapes.map((s) => [s.url, s.fields.map((f) => f.matched), s.buttons]), [
        ["https://apply.ollocard.com/Application/Verify", ["firstName", "middleInitial", "lastName", "addressLine1", "addressLine2", "city", "state", "zip"], ["CHECK FOR PRE-APPROVAL"]],
      ]);
    } finally {
      olloCdp.detach();
      olloWin.destroy();
      olloSession.protocol.unhandle("https");
    }
  });

  const site = { name: "Test bank", softPullPhrases: ["no harm to your credit score"] } as Adapter;
  await check("waits for a disclosure that renders after load", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<div id="root"></div>
      <script>setTimeout(() => root.innerHTML = "See if you'll be approved with <b>no harm to your credit score</b>", 1500)</script>`));
    await requireSoftPullDisclosure(cdp, site);
  });

  await check("refuses a page without the disclosure", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<p>Apply now. This is a hard inquiry.</p>`));
    await assert.rejects(requireSoftPullDisclosure(cdp, site, 2000), /no longer shows its soft-pull disclosure/);
  });

  // A YOLO run's prequalification (ctx.prequalSubmit): its final step is submitted only where the
  // page says the check won't affect the credit score, and the page after it read for the result.
  const PREQUAL: StepRules = { next: /^next$/i, submit: /^see my offers$/i, maxSteps: 3 };
  const prequalFixture = (name: string) => pathToFileURL(path.join(__dirname, "..", "test", `prequal-${name}.html`)).href;
  const submitting = (reports: SubmitReport[]): AdapterContext => ({ ...ctx, prequalSubmit: { phrases: [], report: (r) => reports.push(r) } });
  const READ_PREQUAL = `({ fn: document.getElementById("fn")?.value ?? null, inc: document.getElementById("inc")?.value ?? null, submitted: window.submitted, text: document.body.innerText.trim() })`;

  await check("YOLO prequal: submits a final step that says checking won't affect the credit score, and reads the decline", async () => {
    const reports: SubmitReport[] = [];
    await cdp.goto(prequalFixture("soft"));
    assert.equal(await fillSteps(submitting(reports), PREQUAL), "submitted");
    assert.deepEqual(reports, [{
      sent: true,
      wording: "Checking for offers won’t affect your credit score.",
      outcome: { result: "declined", said: "Unfortunately, we don’t have an offer for you at this time." },
    }]);
    const after = await cdp.evaluate<{ submitted: boolean; text: string }>(READ_PREQUAL);
    assert.equal(after.submitted, true);
    assert.match(after.text, /^Your results/);
  });

  await check("YOLO prequal: leaves a final step that mentions a hard inquiry filled, unsubmitted, with its wording", async () => {
    const reports: SubmitReport[] = [];
    await cdp.goto(prequalFixture("hard"));
    assert.equal(await fillSteps(submitting(reports), PREQUAL), "review-before-submit");
    assert.deepEqual(reports, [{
      sent: false,
      decision: { submit: false, wording: "Submitting this request results in a hard inquiry on your credit report.", why: "it mentions a hard inquiry" },
    }]);
    const after = await cdp.evaluate<Record<string, unknown>>(READ_PREQUAL);
    assert.deepEqual([after.fn, after.inc, after.submitted], ["Zelinda", "85000", false]);
  });

  await check("YOLO prequal: leaves a final step that says nothing about the credit check filled and unsubmitted", async () => {
    const reports: SubmitReport[] = [];
    await cdp.goto(prequalFixture("none"));
    assert.equal(await fillSteps(submitting(reports), PREQUAL), "review-before-submit");
    assert.deepEqual(reports, [{ sent: false, decision: { submit: false, wording: "", why: "it doesn't say checking won't affect your credit score" } }]);
    assert.equal((await cdp.evaluate<Record<string, unknown>>(READ_PREQUAL)).submitted, false);
  });

  await check("a prequal run without prequalSubmit (a single Run) stops on the final step, even where it says no credit impact", async () => {
    await cdp.goto(prequalFixture("soft"));
    assert.equal(await fillSteps(ctx, PREQUAL), "final-step");
    const after = await cdp.evaluate<Record<string, unknown>>(READ_PREQUAL);
    assert.deepEqual([after.inc, after.submitted], ["85000", false]);
  });

  // Barclays' storefront form in its older layout (test/prequal-barclays.html): Submit waits on the
  // electronic delivery box, folded away out of sight, and says so only under it.
  const barclays = (mode = "") => `${prequalFixture("barclays")}${mode}`;
  const agreeing = { ...testProfile, agreeToTerms: "yes" as const };
  const READ_BARCLAYS = `({ submitted: window.submitted, text: document.body.innerText.trim() })`;

  await check("YOLO prequal (Barclays): ticks the delivery box while its section is folded away, submits, and reads the result", async () => {
    const reports: SubmitReport[] = [];
    await cdp.goto(barclays());
    assert.equal(await fillSteps({ ...submitting(reports), profile: agreeing }, BARCLAYS_FORM), "submitted");
    assert.deepEqual(reports.map((r) => (r.sent ? r.outcome.result : r.decision.why)), ["approved"]);
    assert.equal((await cdp.evaluate<{ submitted: boolean }>(READ_BARCLAYS)).submitted, true);
  });

  await check("YOLO prequal (Barclays): ticks the delivery box its section shows only once the credit box is ticked", async () => {
    const reports: SubmitReport[] = [];
    await cdp.goto(barclays("?opens"));
    assert.equal(await fillSteps({ ...submitting(reports), profile: agreeing }, BARCLAYS_FORM), "submitted");
    assert.deepEqual(reports.map((r) => (r.sent ? r.outcome.result : r.decision.why)), ["approved"]);
  });

  await check("a prequal Submit that stays put names the boxes the site flags, their errors read even out of sight", async () => {
    // As on 2026-11-12's catalog: the delivery box ticked only while it showed, and no question for it.
    const shownOnly: StepRules = {
      ...BARCLAYS_FORM,
      questions: BARCLAYS_QUESTIONS.filter((q) => q.id !== "paperless"),
      beforePage: async ({ cdp: page }) => {
        await page.evaluate(`(b => b && b.getClientRects().length && !b.checked && b.click())(document.getElementById("preQualElectronicDeliveryConsent"))`);
      },
    };
    const reasons: string[] = [];
    await cdp.goto(barclays());
    const stopped = { ...submitting([]), profile: agreeing, handOff: async (reason: string) => {
      reasons.push(reason);
      throw new Error("stopped");
    } };
    await assert.rejects(fillSteps(stopped, shownOnly), /stopped/);
    assert.deepEqual(reasons, [
      "The site didn't move on from \"Submit\". For \"Electronic Delivery Consent checkbox\" it says: Error: Please check the box to agree to the given acknowledgement. Fix anything it highlighted and click \"Submit\" in the panel yourself, then click Continue in the sidebar.",
    ]);
    assert.equal(needOf(reasons[0]!), "review");
    assert.equal((await cdp.evaluate<{ submitted: boolean }>(READ_BARCLAYS)).submitted, false);
  });

  await check("a page that requires the date of birth and SSN a profile has none of names them, and asks for them to be added in the profile", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<form action="javascript:void(0)">
      <label for="fn">First name</label><input id="fn" required>
      <label for="dob">Date of birth</label><input id="dob" required>
      <label for="ssn">Social Security number</label><input id="ssn" required>
      <label for="mmn">Mother's maiden name</label><input id="mmn" required>
      <button id="go" onclick="window.sent = true">Continue</button></form>`));
    const reasons: string[] = [];
    const without = { ...testProfile, ssn: "", dateOfBirth: "" };
    await fillSteps({ ...ctx, profile: without, handOff: async (reason) => {
      reasons.push(reason);
      throw new Error("stopped");
    } }, { next: /^next$/i, submit: /^continue$/i, maxSteps: 2 }).catch(() => "");
    assert.deepEqual(reasons, ["This site needs your date of birth and SSN; add them in your profile, or type them in the panel. It needs Mother's maiden name filled in. Then click Continue in the sidebar."]);
    assert.equal(needOf(reasons[0]!), "question");
    assert.equal(await cdp.evaluate<string>("fn.value"), testProfile.firstName, "the rest is filled");
    assert.equal(await cdp.evaluate<string>("dob.value + ssn.value"), "");
  });

  await check("a profile with a date of birth fills it as before", async () => {
    await cdp.goto("data:text/html," + encodeURIComponent(`<form action="javascript:void(0)">
      <label for="dob">Date of birth</label><input id="dob" required>
      <button id="go">Continue</button></form>`));
    const reasons: string[] = [];
    await fillSteps({ ...ctx, profile: { ...testProfile, ssn: "" }, handOff: async (reason) => void reasons.push(reason) }, { next: /^next$/i, submit: /^continue$/i, maxSteps: 2 });
    assert.deepEqual(reasons, []);
    assert.notEqual(await cdp.evaluate<string>("dob.value"), "");
  });

  // A hard-pull credit application (kit/application.ts, AdapterContext.hardPull): never submitted.
  const application = (last: string) => "data:text/html," + encodeURIComponent(`<title>Example Bank application</title><form action="javascript:void(0)">
    <section data-step="1"><h2>About you</h2>
      <label for="fn">First name</label><input id="fn" required><label for="ln">Last name</label><input id="ln" required>
      <button type="button" class="go">Continue</button></section>
    <section data-step="2" hidden><h2>Contact</h2>
      <label for="em">Email address</label><input id="em" type="email" required>
      <button type="button" class="go">Continue</button></section>
    <section data-step="3" hidden>${last}</section></form>
    <script>
      window.submitted = false;
      const show = (n) => document.querySelectorAll("section").forEach((s) => (s.hidden = s.dataset.step !== String(n)));
      document.querySelectorAll(".go").forEach((b, i) => b.addEventListener("click", () => show(i + 2)));
      document.querySelectorAll(".send").forEach((b) => b.addEventListener("click", () => (window.submitted = true)));
    </script>`);
  const SUBMIT_STEP = `<h2>Financial information</h2>
    <label for="ssn">Social Security number</label><input id="ssn" required>
    <label for="inc">Total annual income</label><input id="inc" required>
    <label><input type="checkbox" id="agree" required> I have read and agree to the terms and authorize a credit check</label>
    <p>By clicking Submit application, you authorize Example Bank to obtain your credit report.</p>
    <button type="button" class="send">Submit application</button>`;
  const READ_APPLICATION = `({ step: document.querySelector("section:not([hidden])")?.dataset.step, fn: fn.value, em: em.value, ssn: document.getElementById("ssn")?.value ?? null, inc: document.getElementById("inc")?.value ?? null, agree: document.getElementById("agree")?.checked ?? null, submitted: window.submitted })`;
  const quiet = { ...ctx, handOff: async () => undefined };

  await check("a hard-pull application's real run fills it up to the step that sends it and clicks nothing there: its consent box is the user's", async () => {
    await cdp.goto(application(SUBMIT_STEP));
    assert.equal(await fillApplication(quiet), "final-step");
    assert.deepEqual(await cdp.evaluate(READ_APPLICATION), { step: "3", fn: testProfile.firstName, em: testProfile.email, ssn: testProfile.ssn, inc: "85000", agree: false, submitted: false });
  });

  await check("a hard-pull application's test run stops before filling the step that sends it", async () => {
    await cdp.goto(application(SUBMIT_STEP));
    assert.equal(await fillApplication({ ...quiet, testRun: true }), "final-step");
    assert.deepEqual(await cdp.evaluate(READ_APPLICATION), { step: "3", fn: testProfile.firstName, em: testProfile.email, ssn: "", inc: "", agree: false, submitted: false });
  });

  await check("a hard-pull application is never submitted, whatever the run says: an older app's allowSubmit and prequalSubmit count for nothing", async () => {
    await cdp.goto(application(SUBMIT_STEP));
    const reports: SubmitReport[] = [];
    assert.equal(await fillApplication({ ...quiet, allowSubmit: true, prequalSubmit: { phrases: ["authorize"], report: (r) => reports.push(r) } }), "final-step");
    assert.equal(await cdp.evaluate("window.submitted"), false);
    assert.deepEqual(reports, []);
    // The kind alone (AdapterContext.hardPull), with a sign-up's rules that would click create.
    await cdp.goto(application(SUBMIT_STEP));
    assert.equal(await fillSteps({ ...quiet, hardPull: true, allowSubmit: true }, { next: /^continue$/i, submit: /^submit application$/i, signUp: true }), "final-step");
    assert.equal(await cdp.evaluate("window.submitted"), false);
  });

  await check("a hard-pull application's last step whose only button is Continue is never clicked: its wording says it sends", async () => {
    await cdp.goto(application(`<h2>Review</h2><label for="inc">Total annual income</label><input id="inc" required>
      <p>By continuing, you agree to the Card Agreement and certify that the information you provided is true.</p>
      <button type="button" class="send">Continue</button>`));
    assert.equal(await fillApplication(quiet), "final-step");
    assert.deepEqual(await cdp.evaluate(`({ step: document.querySelector("section:not([hidden])").dataset.step, inc: inc.value, submitted: window.submitted })`), { step: "3", inc: "85000", submitted: false });
  });

  finish();
});

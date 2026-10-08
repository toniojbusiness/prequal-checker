// Drives the real step filler through test/fixture.html inside Electron.
import { app, BrowserWindow } from "electron";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { requireSoftPullDisclosure } from "../src/main/adapters/guards";
import type { Adapter } from "../src/main/adapters/types";
import { fillSteps, PERSONAL_FIELDS, type PageShape, type StepRules } from "../src/main/adapters/stepFiller";
import type { AdapterContext } from "../src/main/adapters/types";
import { Cdp } from "../src/main/cdp";
import { testProfile } from "./profile";

const RULES: StepRules = {
  next: /^next$/i,
  skip: /^skip question$/i,
  submit: /check my eligibility|see my offers|submit/i,
};

const results: Array<[string, string | null]> = [];
async function check(name: string, body: () => Promise<void>): Promise<void> {
  try {
    await body();
    results.push([name, null]);
  } catch (err) {
    results.push([name, err instanceof Error ? err.message : String(err)]);
  }
}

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
    education: !!document.querySelector("[name=HIGHEST_LEVEL_OF_EDUCATION]:checked"),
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
      emp: "EMP", occ: "Software Engineer", education: false,
      inc: "85000", rent: "1800", bank: "CAS", cash: "false",
      us: "yes", other: "no", dob: "01/15/1990", ssn: "123456789", ssn2: "123456789",
      ssnauth: true, paperless: true, lang: "en",
      submitted: false,
    });
    assert.equal(handOffs.length, 1, `expected one hand-off, got ${JSON.stringify(handOffs)}`);
    assert.match(handOffs[0] ?? "", /Mother's maiden name/);
  });

  await check("answers the other choices when the profile says so", async () => {
    const other = { ...ctx, profile: { ...testProfile, preferredLanguage: "spanish" as const, bankAccounts: "none" as const, cashAdvance: "yes" as const, employmentStatus: "self-employed" as const, usCitizen: "no" as const, otherCitizenship: "yes" as const } };
    await cdp.goto(fixture);
    assert.equal(await fillSteps(other, RULES), "final-step");
    const values = await cdp.evaluate<Record<string, unknown>>(READ_FORM);
    assert.deepEqual(
      { lang: values.lang, bank: values.bank, cash: values.cash, emp: values.emp, us: values.us, other: values.other, submitted: values.submitted },
      { lang: "es", bank: "NON", cash: "true", emp: "SEP", us: "no", other: "yes", submitted: false },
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

  for (const [name, error] of results) console.log(`${error ? "FAIL" : "PASS"} ${name}${error ? `\n  ${error}` : ""}`);
  app.exit(results.some(([, e]) => e) ? 1 : 0);
});

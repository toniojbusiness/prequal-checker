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
  next: /^(next|continue)$/i,
  skip: /^skip question$/i,
  finalStep: /by (clicking|selecting|submitting|continuing)|you (authorize|agree to|consent)/i,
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

  await check("fills the 8-page flow and stops before submitting", async () => {
    await cdp.goto(pathToFileURL(path.join(__dirname, "..", "test", "fixture.html")).href);
    assert.equal(await fillSteps(ctx, RULES), "final-step");
    const values = await cdp.evaluate<Record<string, unknown>>(`({
      progress: document.getElementById("progress").textContent,
      benefits: [...document.querySelectorAll("[data-step='1'] input")].some(i => i.checked),
      fn: fn.value, mn: mn.value, ln: ln.value, sfx: sfx.value, dob: dob.value,
      a1: a1.value, a1Picked: a1.dataset.picked === "1", a2: a2.value, mailing: mailing.checked,
      em: em.value, ph: ph.value, mmn: mmn.value,
      inc: inc.value, housing: housing.dataset.value, rent: rent.value, emp: emp.value, occ: occ.value, occPicked: occ.dataset.picked === "1",
      bank: document.querySelector("[name=bank]:checked")?.value, cash: document.querySelector("[name=cash]:checked")?.value,
      citizen: document.querySelector("[name=citizen]:checked")?.value, other: other.dataset.value,
      lang: document.querySelector("[name=lang]:checked")?.value,
      ssn: ssn.value, ssnauth: ssnauth.checked, paperless: paperless.checked,
      submitted: window.submitted,
    })`);
    assert.deepEqual(values, {
      progress: "8 of 8",
      benefits: false,
      fn: "Zelinda", mn: "", ln: "Quarrington", sfx: "", dob: "01/15/1990",
      a1: "1 Main St, Seattle, WA 98101, USA", a1Picked: true, a2: "Apt 2", mailing: false,
      em: "test@example.com", ph: "2065550100", mmn: "Smith",
      inc: "85000", housing: "rent", rent: "1800", emp: "FT", occ: "Software Engineer", occPicked: true,
      bank: "cs", cash: "n", citizen: "y", other: "n", lang: "en",
      ssn: "123456789", ssnauth: true, paperless: true,
      submitted: false,
    });
    assert.equal(handOffs.length, 1, `expected one hand-off, got ${JSON.stringify(handOffs)}`);
    assert.match(handOffs[0] ?? "", /Mother's maiden name/);
  });

  await check("answers Spanish and other profile choices when chosen", async () => {
    const other = { ...ctx, profile: { ...testProfile, preferredLanguage: "spanish" as const, bankAccounts: "none" as const, cashAdvance: "yes" as const, housingStatus: "own" as const } };
    handOffs.length = 0;
    await cdp.goto(pathToFileURL(path.join(__dirname, "..", "test", "fixture.html")).href);
    assert.equal(await fillSteps(other, RULES), "final-step");
    const values = await cdp.evaluate<Record<string, unknown>>(`({
      lang: document.querySelector("[name=lang]:checked")?.value,
      bank: document.querySelector("[name=bank]:checked")?.value,
      cash: document.querySelector("[name=cash]:checked")?.value,
      housing: housing.dataset.value,
    })`);
    assert.deepEqual(values, { lang: "es", bank: "n", cash: "y", housing: "own" });
  });

  await check("recorded page shapes contain no personal data", async () => {
    const recorded = JSON.stringify(shapes);
    assert.ok(shapes.length >= 8, `expected a shape per page, got ${shapes.length}`);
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

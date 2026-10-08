// Runs the step filler against test/fixture.html inside real Electron.
import { app, BrowserWindow } from "electron";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fillSteps } from "../src/main/adapters/stepFiller";
import type { AdapterContext } from "../src/main/adapters/types";
import { Cdp } from "../src/main/cdp";
import type { Profile } from "../src/shared/types";

const profile: Profile = {
  firstName: "Test",
  lastName: "Person",
  dateOfBirth: "1990-01-15",
  ssn: "123456789",
  email: "test@example.com",
  phone: "2065550100",
  addressLine1: "1 Main St",
  addressLine2: "Apt 2",
  city: "Seattle",
  state: "WA",
  zip: "98101",
  annualIncome: 85000,
  monthlyHousingPayment: 1800,
  housingStatus: "rent",
  employmentStatus: "employed",
};

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1000, height: 800, webPreferences: { sandbox: true, contextIsolation: true } });
  const cdp = new Cdp(win.webContents, new AbortController().signal);
  const handOffs: string[] = [];
  const ctx: AdapterContext = {
    cdp,
    profile,
    log: (m) => console.log(`  ${m}`),
    handOff: async (reason) => {
      handOffs.push(reason);
      // Stand in for the user answering the field the filler doesn't know.
      await cdp.fill("#mmn", "Smith");
    },
  };
  try {
    cdp.attach();
    await cdp.goto(pathToFileURL(path.join(__dirname, "..", "test", "fixture.html")).href);
    await fillSteps(ctx, {
      next: /^(next|continue)$/i,
      skip: /^skip question$/i,
      finalStep: /by (clicking|selecting|submitting|continuing)|you (authorize|agree to|consent)/i,
    });
    const values = await cdp.evaluate<Record<string, string>>(`({
      step: document.querySelector("section:not([hidden])").dataset.step,
      fn: fn.value, ln: ln.value, dob: dob.value, em: em.value, ph: ph.value,
      a1: a1.value + (a1.dataset.picked ? " (picked)" : ""), a2: a2.value, city: city.value, st: st.value, zip: zip.value,
      housing: document.querySelector("[name=housing]:checked")?.value ?? "",
      rent: rent.value, inc: inc.value, emp: emp.value, ssn: ssn.value,
      submitted: String(window.submitted),
    })`);
    assert.deepEqual(values, {
      step: "4", fn: "Test", ln: "Person", dob: "01/15/1990", em: "test@example.com", ph: "2065550100",
      a1: "1 Main St, Seattle, WA 98101 (picked)", a2: "Apt 2", city: "Seattle", st: "WA", zip: "98101", housing: "R",
      rent: "1800", inc: "85000", emp: "Employed", ssn: "123456789", submitted: "false",
    });
    assert.equal(handOffs.length, 1, `expected one hand-off, got ${JSON.stringify(handOffs)}`);
    assert.match(handOffs[0] ?? "", /Mother's maiden name/);
    // A results page with no fields and a "Continue" button must be left alone.
    await cdp.goto("data:text/html," + encodeURIComponent(`<p>You're pre-approved!</p><button onclick="window.clicked=true">Continue</button>`));
    await fillSteps(ctx, { next: /^(next|continue)$/i, finalStep: /by clicking/i });
    assert.equal(await cdp.evaluate<boolean>("!!window.clicked"), false, "clicked Continue on a results page");

    console.log("PASS stepFiller e2e: all steps filled, unknown field handed off, final submit not clicked, results page left alone");
    app.exit(0);
  } catch (err) {
    console.error("FAIL stepFiller e2e:", err);
    app.exit(1);
  }
});

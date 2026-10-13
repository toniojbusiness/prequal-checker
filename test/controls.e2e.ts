// Controls the filler drives without any site code, inside Electron, over local pages built as the
// libraries draw them: Base UI's select (Upstart, NerdWallet), MUI's and React Aria's date fields
// (NFL, Landmark), range sliders (Achieve), a list wrapped in its label (BigCommerce's Stencil), a
// terms box the create button waits for (Unity by Hard Rock, Pet Food Express), address boxes that
// take only their own suggestions (Liberty Mutual), a typed breed lookup (Pets Best), choices drawn
// as tiles, cards, toggles or aria-labelled radios (Trupanion), a react-select list that takes no
// typing (Figo), and a Continue drawn as a div or a link.
import { app, BrowserWindow } from "electron";
import assert from "node:assert/strict";
import { fillSteps, type PageShape, type StepRules } from "../src/main/adapters/stepFiller";
import type { AdapterContext } from "../src/main/adapters/types";
import type { AskedQuestion } from "../src/main/adapters/siteAnswers";
import { Cdp } from "../src/main/cdp";
import { testProfile } from "./profile";
import { keepInBackground } from "../src/main/background";

// Never in front of what the user is doing, nor in the Dock (background.ts).
keepInBackground();

const results: Array<[string, string | null]> = [];
/** PQ_CHECK=<text>: runs only the checks whose name holds it. */
const only = process.env.PQ_CHECK;
async function check(name: string, body: () => Promise<void>): Promise<void> {
  if (only && !name.includes(only)) return;
  let error: string | null = null;
  try {
    await body();
  } catch (err) {
    error = err instanceof Error ? err.stack ?? err.message : String(err);
  }
  results.push([name, error]);
  console.log(`${error ? "FAIL" : "PASS"} ${name}${error ? `\n  ${error}` : ""}`);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const STATES: Array<[string, string]> = [["AL", "Alabama"], ["CA", "California"], ["NY", "New York"], ["OR", "Oregon"], ["TX", "Texas"], ["WA", "Washington"]];
/** Base UI's hidden input, styled as it styles it: clipped to a pixel at the window's corner. */
const HIDDEN = "clip-path:inset(50%);overflow:hidden;white-space:nowrap;border:0;padding:0;width:1px;height:1px;margin:0;position:fixed;top:0;left:0";

/**
 * A Base UI select, as base-ui.com draws it: a button (role=combobox, data-placeholder until a
 * choice) labelled by a div, then its value in a hidden input that hands the focus to the button.
 * Clicked, it lists its options (role=option) in a listbox at the end of the page, which its
 * aria-controls names while open.
 */
function baseSelect(id: string, label: string, name: string, placeholder: string, options: Array<[string, string]>, required = false): string {
  return `<div class="field"><div id="${id}-label">${label}</div>
    <button type="button" data-placeholder="" tabindex="0" id="${id}" role="combobox" aria-expanded="false" aria-haspopup="listbox" aria-labelledby="${id}-label"
      data-options='${JSON.stringify(options)}'><span data-placeholder="">${placeholder}</span><span aria-hidden="true">&#9662;</span></button>
    <input id="${id}-hidden-input" name="${name}" ${required ? "required" : ""} style="${HIDDEN}" tabindex="-1" aria-hidden="true" value=""></div>`;
}
const BASE_SELECT_SCRIPT = `<script>
  for (const trigger of document.querySelectorAll("button[role=combobox]")) {
    const input = trigger.nextElementSibling;
    const shown = trigger.querySelector("span");
    input.addEventListener("focus", () => trigger.focus());
    let popup = null;
    const close = () => { popup?.remove(); popup = null; trigger.setAttribute("aria-expanded", "false"); trigger.removeAttribute("aria-controls"); };
    trigger.addEventListener("click", () => {
      if (popup) return close();
      const r = trigger.getBoundingClientRect();
      popup = document.createElement("div");
      popup.setAttribute("role", "presentation");
      popup.style.cssText = "position:absolute;background:#fff;border:1px solid #888;z-index:5;left:" + r.left + "px;top:" + (r.bottom + scrollY) + "px";
      const list = document.createElement("div");
      list.setAttribute("role", "listbox");
      list.id = trigger.id + "-list";
      for (const [value, text] of JSON.parse(trigger.dataset.options)) {
        const option = document.createElement("div");
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", String(input.value === value));
        option.tabIndex = -1;
        option.innerHTML = "<div></div>";
        option.firstChild.textContent = text;
        option.addEventListener("click", () => {
          input.value = value;
          shown.textContent = text;
          trigger.removeAttribute("data-placeholder");
          shown.removeAttribute("data-placeholder");
          close();
        });
        list.append(option);
      }
      popup.append(list);
      document.body.append(popup);
      trigger.setAttribute("aria-expanded", "true");
      trigger.setAttribute("aria-controls", list.id);
    });
  }
</script>`;

/**
 * A date drawn as spinbuttons for its parts, typed into as MUI's and React Aria's take keys: a
 * part keeps the digits typed into it, shows them padded, and hands the focus to the next part
 * once full (or once no further digit could fit: "5" in a month); nothing is ever inserted as
 * text. The hidden input holds the date once every part has a number.
 */
const DATE_PARTS_SCRIPT = `<script>
  for (const group of document.querySelectorAll("[data-date]")) {
    const parts = [...group.querySelectorAll("[role=spinbutton]")].map(el => ({ el, len: Number(el.getAttribute("aria-valuemax")) > 31 ? 4 : 2, max: Number(el.getAttribute("aria-valuemax")), typed: "" }));
    const input = group.parentElement.querySelector("input");
    parts.forEach((p, i) => {
      p.el.addEventListener("focus", () => { p.typed = ""; });
      p.el.addEventListener("keydown", (e) => {
        if (e.key === "Tab") return;
        e.preventDefault();
        if (!/^\\d$/.test(e.key)) return;
        p.typed += e.key;
        const n = Number(p.typed);
        p.el.textContent = p.typed.padStart(p.len, "0");
        p.el.setAttribute("aria-valuenow", String(n));
        p.el.setAttribute("aria-valuetext", String(n));
        p.el.removeAttribute("data-placeholder");
        if (p.typed.length >= p.len || n * 10 > p.max) { p.typed = ""; parts[i + 1]?.el.focus(); }
        if (input) input.value = parts.every(q => q.el.hasAttribute("aria-valuenow")) ? parts.map(q => q.el.textContent).join("/") : "";
      });
    });
  }
</script>`;

/** MUI X's date field (v7's accessible DOM, as mui.com draws it): sections in a group, the value in a hidden input the label names. */
const MUI_DATE_FIELD = `
  <div class="MuiFormControl-root MuiPickersTextField-root">
    <label class="MuiFormLabel-root MuiInputLabel-root" for="dob-input" id="dob-label">Date of birth</label>
    <div aria-invalid="false" role="group" aria-labelledby="dob-label" class="MuiPickersInputBase-root" data-date>
      <div contenteditable="false" tabindex="0" class="MuiPickersSectionList-root">
        <span class="MuiPickersSectionList-section"><span aria-valuemin="1" aria-valuemax="12" aria-valuetext="Empty" aria-label="Month" tabindex="0" contenteditable="true" role="spinbutton" inputmode="numeric" id="dob-month" class="MuiPickersSectionList-sectionContent">MM</span><span>/</span></span>
        <span class="MuiPickersSectionList-section"><span aria-valuemin="1" aria-valuemax="31" aria-valuetext="Empty" aria-label="Day" tabindex="-1" contenteditable="true" role="spinbutton" inputmode="numeric" class="MuiPickersSectionList-sectionContent">DD</span><span>/</span></span>
        <span class="MuiPickersSectionList-section"><span aria-valuemin="0" aria-valuemax="9999" aria-valuetext="Empty" aria-label="Year" tabindex="-1" contenteditable="true" role="spinbutton" inputmode="numeric" class="MuiPickersSectionList-sectionContent">YYYY</span></span>
      </div>
      <input class="MuiPickersInputBase-input" id="dob-input" name="birthDate" aria-hidden="true" tabindex="-1" value="" style="${HIDDEN};position:absolute">
    </div>
  </div>`;

/** React Aria's DateField (as react-spectrum.adobe.com draws it): typed segments in a group its label names, the value in a hidden input. */
const REACT_ARIA_DATE_FIELD = `
  <div class="react-aria-DateField">
    <span class="react-aria-Label" id="bday-label">Birthday</span>
    <div role="group" aria-labelledby="bday-label" class="react-aria-DateInput" data-date>
      <span role="spinbutton" aria-valuetext="Empty" aria-valuemin="1" aria-valuemax="12" id="seg-m" aria-label="month, " aria-labelledby="seg-m bday-label" data-placeholder="true" contenteditable="true" inputmode="numeric" tabindex="0" data-type="month">mm</span><span aria-hidden="true" data-type="literal">/</span><span role="spinbutton" aria-valuetext="Empty" aria-valuemin="1" aria-valuemax="31" id="seg-d" aria-label="day, " aria-labelledby="seg-d bday-label" data-placeholder="true" contenteditable="true" inputmode="numeric" tabindex="0" data-type="day">dd</span><span aria-hidden="true" data-type="literal">/</span><span role="spinbutton" aria-valuetext="Empty" aria-valuemin="1" aria-valuemax="9999" id="seg-y" aria-label="year, " aria-labelledby="seg-y bday-label" data-placeholder="true" contenteditable="true" inputmode="numeric" tabindex="0" data-type="year">yyyy</span>
    </div>
    <input hidden name="birthday" value="">
  </div>`;

const SIGNUP: StepRules = { next: /(?!)/, submit: /^create account$/i, signUp: true };
const PREQUAL: StepRules = { next: /^continue$/i, submit: /^check my rate$/i };
const profile = { ...testProfile, accountPassword: "correct horse battery" };

app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1000, height: 900, webPreferences: { sandbox: true, contextIsolation: true } });
  const cdp = new Cdp(win.webContents, new AbortController().signal);
  cdp.attach();
  const logs: string[] = [];
  const reasons: string[] = [];
  const shapes: PageShape[] = [];
  const asked: AskedQuestion[] = [];
  const ctx: AdapterContext = {
    cdp,
    profile,
    log: (line) => void logs.push(line),
    handOff: async (reason) => void reasons.push(reason),
    recordPage: (shape) => void shapes.push(shape),
    recordQuestions: async (questions) => void asked.push(...questions),
  };
  const open = async (body: string) => {
    logs.length = 0;
    reasons.length = 0;
    shapes.length = 0;
    asked.length = 0;
    await cdp.goto("data:text/html," + encodeURIComponent(`<!doctype html><title>Site</title><body>${body}</body>`));
  };

  await check("picks Base UI selects by their options, never typing into their hidden inputs (Upstart)", async () => {
    await open(`<form id="f" action="javascript:void(0)">
      ${baseSelect("dob_month", "Month", "dobMonth", "Month", MONTHS.map((m, i) => [String(i + 1), m]), true)}
      <label for="day">Day</label><input id="day" name="dobDay" type="tel" required>
      <label for="year">Year</label><input id="year" name="dobYear" type="tel" required>
      ${baseSelect("state", "State", "state", "Select a state", STATES, true)}
      <button type="submit">Continue</button>
    </form>${BASE_SELECT_SCRIPT}<script>window.sent = null; f.addEventListener("submit", () => { window.sent = Object.fromEntries(new FormData(f)); document.body.innerHTML = "<p>Thanks</p>"; });</script>`);
    assert.equal(await fillSteps(ctx, { ...PREQUAL, maxSteps: 2 }), "unrecognized-page", logs.join("\n"));
    assert.deepEqual(await cdp.evaluate("window.sent"), { dobMonth: "1", dobDay: "15", dobYear: "1990", state: "WA" });
    assert.deepEqual(reasons, []);
    assert.ok(!logs.some((l) => /keyboard focus|Couldn't answer/.test(l)), logs.join("\n"));
    // One field each, by the trigger, named by its hidden input.
    const fields = shapes[0]!.fields;
    assert.deepEqual(fields.map((f) => [f.control, f.name, f.matched, f.required]), [
      ["select", "dobMonth", "birthMonth", true], ["text", "dobDay", "birthDay", true], ["text", "dobYear", "birthYear", true], ["select", "state", "state", true],
    ]);
  });

  await check("a Base UI select showing its placeholder is unanswered: a required one the profile can't answer goes to the user, its options listed", async () => {
    await open(`<form id="f" action="javascript:void(0)">
      ${baseSelect("color", "What's your favorite color?", "favoriteColor", "Select one", [["red", "Red"], ["green", "Green"], ["blue", "Blue"]], true)}
      <button type="submit">Continue</button>
    </form>${BASE_SELECT_SCRIPT}`);
    assert.equal(await fillSteps({ ...ctx, handOff: async (reason) => { reasons.push(reason); throw new Error("parked"); } }, PREQUAL).catch((err: Error) => err.message), "parked");
    assert.match(reasons[0] ?? "", /^It needs What's your favorite color\? filled in\./);
    assert.deepEqual(asked, [{ question: "What's your favorite color?", control: "choice", options: ["Red", "Green", "Blue"] }]);
  });

  for (const [library, field, carrier] of [["MUI's (NFL)", MUI_DATE_FIELD, "birthDate"], ["React Aria's (Landmark)", REACT_ARIA_DATE_FIELD, "birthday"]] as const) {
    await check(`types the date of birth into ${library} date field part by part`, async () => {
      await open(`<h1>Create an account</h1><form id="f" action="javascript:void(0)">
        <label for="em">Email address</label><input id="em" name="email" type="email" required>
        <label for="pw">Create a password</label><input id="pw" name="password" type="password" required>
        ${field}
        <button id="create">Create Account</button>
      </form>${DATE_PARTS_SCRIPT}`);
      assert.equal(await fillSteps(ctx, SIGNUP), "final-step", logs.join("\n"));
      assert.deepEqual(reasons, []);
      assert.equal(await cdp.evaluate(`document.querySelector('[name="${carrier}"]').value`), "01/15/1990");
      assert.deepEqual(await cdp.evaluate(`[...document.querySelectorAll("[role=spinbutton]")].map(s => s.getAttribute("aria-valuenow"))`), ["1", "15", "1990"]);
      // One field, the group, known as the date of birth; its hidden input is no field of its own.
      const dates = shapes[0]!.fields.filter((f) => f.matched === "dateOfBirth");
      assert.equal(dates.length, 1, JSON.stringify(shapes[0]!.fields));
      assert.ok(!shapes[0]!.fields.some((f) => f.name === carrier && f.matched !== "dateOfBirth"), JSON.stringify(shapes[0]!.fields));
      assert.ok(!logs.some((l) => /1990|keyboard focus/.test(l)), logs.join("\n"));
    });
  }

  await check("a date field already showing the date is left as it is", async () => {
    await open(`<form id="f" action="javascript:void(0)">${MUI_DATE_FIELD}<button id="create">Create Account</button></form>${DATE_PARTS_SCRIPT}
      <script>[["1","01"],["15","15"],["1990","1990"]].forEach(([n, t], i) => { const s = document.querySelectorAll("[role=spinbutton]")[i]; s.setAttribute("aria-valuenow", n); s.textContent = t; });
      window.keys = 0; document.addEventListener("keydown", () => window.keys++, true);</script>`);
    assert.equal(await fillSteps(ctx, SIGNUP), "final-step", logs.join("\n"));
    assert.equal(await cdp.evaluate("window.keys"), 0);
  });

  await check("moves range sliders to the profile's figure, native and ARIA ones (Achieve)", async () => {
    await open(`<form id="f" action="javascript:void(0)">
      <label for="inc">Annual income</label><input type="range" id="inc" name="year_gross_income" min="0" max="250000" step="5000" value="50000">
      <output id="incShown">50000</output>
      <span id="rentLabel">Monthly rent or mortgage payment</span>
      <span role="slider" id="rent" aria-labelledby="rentLabel" aria-valuemin="0" aria-valuemax="5000" aria-valuenow="1000" tabindex="0" style="display:inline-block;width:200px;height:20px">1000</span>
      <button type="submit">Continue</button>
    </form>
    <script>
      window.moved = 0;
      inc.addEventListener("input", () => { incShown.textContent = inc.value; window.moved++; });
      rent.addEventListener("keydown", (e) => {
        const now = Number(rent.getAttribute("aria-valuenow"));
        const next = e.key === "Home" ? 0 : e.key === "End" ? 5000 : e.key === "ArrowRight" ? Math.min(5000, now + 50) : e.key === "ArrowLeft" ? Math.max(0, now - 50) : now;
        e.preventDefault();
        rent.setAttribute("aria-valuenow", String(next));
        rent.textContent = String(next);
      });
      window.sent = null; f.addEventListener("submit", () => { window.sent = { inc: inc.value, rent: rent.getAttribute("aria-valuenow") }; document.body.innerHTML = "<p>Thanks</p>"; });
    </script>`);
    assert.equal(await fillSteps(ctx, { ...PREQUAL, maxSteps: 2 }), "unrecognized-page", logs.join("\n"));
    assert.deepEqual(await cdp.evaluate("window.sent"), { inc: "85000", rent: "1800" });
    assert.ok(await cdp.evaluate<number>("window.moved") > 0);
    assert.deepEqual(reasons, []);
  });

  await check("leaves a slider whose range doesn't hold the profile's figure, saying so without the figure", async () => {
    await open(`<form id="f" action="javascript:void(0)">
      <label for="inc">Annual income</label><input type="range" id="inc" name="income" min="0" max="50000" step="1000" value="20000">
      <button id="create">Create Account</button>
    </form>`);
    assert.equal(await fillSteps(ctx, SIGNUP), "final-step");
    assert.equal(await cdp.evaluate("inc.value"), "20000");
    assert.ok(logs.some((l) => l === "Annual income: the slider runs from 0 to 50000, which leaves your answer out"), logs.join("\n"));
    assert.ok(!logs.join(" ").includes("85000"));
  });

  await check("reads a list wrapped in its label by the label's own words, not its options (BigCommerce's Stencil)", async () => {
    const countries = ["Afghanistan", "Holy See (Vatican City State)", "United Kingdom", "United States"].map((c) => `<option>${c}</option>`).join("");
    const states = STATES.map(([code, name]) => `<option value="${code}">${name}</option>`).join("");
    await open(`<form id="f" action="javascript:void(0)">
      <label class="form-label">Country <small>REQUIRED</small> <select name="FormField[2][11]" required><option value="">Choose a Country</option>${countries}</select></label>
      <label class="form-label">State/Province <small>REQUIRED</small> <select name="FormField[2][12]" required><option value="">Choose a State</option>${states}</select></label>
      <button id="create">Create Account</button>
    </form>`);
    assert.equal(await fillSteps(ctx, SIGNUP), "final-step", logs.join("\n"));
    assert.deepEqual(await cdp.evaluate(`[...document.querySelectorAll("select")].map(s => s.value)`), ["United States", "WA"]);
    assert.deepEqual(shapes[0]!.fields.map((f) => [f.label, f.matched]), [["Country REQUIRED", "country"], ["State/Province REQUIRED", "state"]]);
  });

  await check("ticks a terms box the site doesn't mark required, once the create button stays greyed out without it (Unity by Hard Rock)", async () => {
    await open(`<h1>Create an account</h1><form id="f" action="javascript:void(0)">
      <label for="em">Email address</label><input id="em" name="email" type="email" required>
      <label for="pw">Create a password</label><input id="pw" name="password" type="password" required>
      <label for="ConsentTerms">I accept</label><input type="checkbox" id="consent-terms" name="ConsentTerms">
      <label><input type="checkbox" id="sms" name="smsTerms"> Text me offers (msg rates apply, see terms)</label>
      <button id="create" disabled>Join</button>
    </form><script>document.getElementById("consent-terms").addEventListener("change", (e) => { create.disabled = !e.target.checked; });</script>`);
    assert.equal(await fillSteps(ctx, { ...SIGNUP, submit: /^join$/i }), "final-step", logs.join("\n"));
    assert.deepEqual(reasons, []);
    assert.deepEqual(await cdp.evaluate(`({ terms: document.getElementById("consent-terms").checked, sms: sms.checked, disabled: create.disabled })`), { terms: true, sms: false, disabled: false });
    assert.ok(logs.some((l) => /"Join" stays greyed out with this terms box unticked, so it is ticked$/.test(l)), logs.join("\n"));
  });

  await check("ticks a terms box the site asks for once the create button is turned down, then creates the account (Pet Food Express)", async () => {
    await open(`<h1>Create an account</h1><form id="f" action="javascript:void(0)">
      <label for="em">Email address</label><input id="em" name="email" type="email" required>
      <label for="pw">Create a password</label><input id="pw" name="password" type="password" required>
      <label><input type="checkbox" id="rewards" name="rewardsTerms"> Terms, conditions, and privacy agreement</label>
      <div id="msg" role="alert"></div>
      <button id="create">Create Account</button>
    </form><script>window.created = 0; f.addEventListener("submit", () => {
      if (!rewards.checked) { msg.textContent = "Please agree to all terms and conditions before continuing"; return; }
      window.created++; document.body.innerHTML = "<p>Welcome! Your account is ready.</p>";
    });</script>`);
    assert.equal(await fillSteps({ ...ctx, allowSubmit: true }, SIGNUP), "submitted", logs.join("\n"));
    assert.deepEqual(reasons, []);
    assert.equal(await cdp.evaluate("window.created"), 1);
    assert.ok(logs.some((l) => /"Create Account" was turned down with this terms box unticked, so it is ticked$/.test(l)), logs.join("\n"));
  });

  const pet = { ...profile, petName: "Rex", petSpecies: "dog" as const, petBreed: "Labrador Retriever mix", petAge: 3, petSex: "male" as const, petSize: "medium" as const };
  const QUOTE: StepRules = { next: /^(continue|next|let's get started)$/i, submit: /^get (your|my) quote$/i };

  await check("picks the suggestion with the profile's street and ZIP from a box that takes only its own, where the lookup names the town its own way", async () => {
    await open(`<form id="f" action="javascript:void(0)">
      <label for="addr">Street address</label><input id="addr" name="street" class="pac-target-input" autocomplete="off" required>
      <input type="hidden" id="place" name="placeId" value="">
      <div class="pac-container" id="pac"></div>
      <button type="submit">Continue</button>
    </form>
    <script>
      // As Google's Places box: suggestions as typed, the street first; only a pick sets the place,
      // and leaving the box without one empties it and flags it.
      addr.addEventListener("input", () => {
        place.value = "";
        pac.innerHTML = "";
        if (addr.value.length < 3) return;
        for (const [main, rest, id] of [["10 Main St", "Seattle, WA 98101, USA", "x1"], ["1 Main St", "Mercer Island, WA 98101, USA", "ours"], ["1 Main St", "Seattle, OR 97001, USA", "x2"]]) {
          const item = document.createElement("div");
          item.className = "pac-item";
          item.innerHTML = '<span class="pac-item-query">' + main + "</span><span>" + rest + "</span>";
          item.addEventListener("mousedown", (e) => { e.preventDefault(); addr.value = main + ", " + rest; place.value = id; addr.removeAttribute("aria-invalid"); pac.innerHTML = ""; });
          pac.append(item);
        }
      });
      addr.addEventListener("blur", () => { if (!place.value) { addr.value = ""; addr.setAttribute("aria-invalid", "true"); } });
      window.sent = null; f.addEventListener("submit", () => { if (!place.value) return; window.sent = place.value; document.body.innerHTML = "<p>Thanks</p>"; });
    </script>`);
    assert.equal(await fillSteps({ ...ctx, profile: { ...profile, addressLine2: "" } }, { ...PREQUAL, maxSteps: 2 }), "unrecognized-page", logs.join("\n"));
    assert.equal(await cdp.evaluate("window.sent"), "ours", logs.join("\n"));
    assert.deepEqual(reasons, []);
    assert.ok(logs.includes("Street address: picked suggestion 1 of 2"), logs.join("\n"));
  });

  await check("picks a street-only suggestion where the page shows the profile's ZIP already, and says why none fit where none does (Liberty Mutual)", async () => {
    const page = (streets: string[]) => `<form id="f" action="javascript:void(0)">
      <label for="zip">ZIP code</label><input id="zip" name="postalCode" value="98101">
      <label for="st">Street Address</label><input id="st" name="address" role="combobox" aria-autocomplete="list" aria-controls="lb" aria-expanded="false" required>
      <ul id="lb" role="listbox"></ul>
      <input type="hidden" id="verified" name="verified" value="">
      <button type="submit">Next</button>
    </form>
    <script>
      const STREETS = ${JSON.stringify(streets)};
      st.addEventListener("input", () => {
        verified.value = "";
        lb.innerHTML = "";
        if (st.value.length < 3) return;
        for (const s of STREETS) {
          const li = document.createElement("li");
          li.setAttribute("role", "option");
          li.textContent = s;
          li.addEventListener("click", () => { st.value = s; verified.value = "yes"; lb.innerHTML = ""; st.removeAttribute("aria-invalid"); });
          lb.append(li);
        }
      });
      st.addEventListener("blur", () => setTimeout(() => { if (!verified.value) { st.value = ""; st.setAttribute("aria-invalid", "true"); } }, 50));
      window.sent = null; f.addEventListener("submit", () => { if (!verified.value) return; window.sent = st.value; document.body.innerHTML = "<p>Thanks</p>"; });
    </script>`;
    const rules = { ...PREQUAL, next: /^next$/i, maxSteps: 2 };
    await open(page(["1 Maine Ave", "1 Main St"]));
    assert.equal(await fillSteps({ ...ctx, profile: { ...profile, addressLine2: "" } }, rules), "unrecognized-page", logs.join("\n"));
    assert.equal(await cdp.evaluate("window.sent"), "1 Main St", logs.join("\n"));
    assert.deepEqual(reasons, []);
    // Without the ZIP on the page, a street alone could be anywhere: it goes to the user, and the log says why by kind only.
    await open(page(["1 Main St", "1 Main St, Portland, OR 97201"]).replace(' value="98101"', ""));
    const parked = await fillSteps({ ...ctx, profile: { ...profile, addressLine2: "", zip: "98101" }, handOff: async () => { throw new Error("parked"); } }, { ...rules, questions: [{ id: "zipLater", ask: [/zip/i], controls: ["text"], answer: () => ({ kind: "leave" }) }] }).catch((err: Error) => err.message);
    assert.equal(parked, "parked", logs.join("\n"));
    assert.ok(logs.some((l) => l === "Street Address: none of 2 suggestions matched your profile (1 names your street with no town, 1 names your street in another town, state or ZIP)"), logs.join("\n"));
    assert.ok(!logs.join(" ").includes("Main"), logs.join("\n"));
  });

  /** A breed lookup as Pets Best's typeahead draws it: breeds holding what is typed, then its mixed breeds whatever is typed. */
  const breedLookup = (breeds: string[]) => `<form id="f" action="javascript:void(0)">
      <label for="name">Pet Name</label><input id="name" name="PetData.PetName" required>
      <span>Pet Type</span>
      <div class="radio"><input type="radio" id="t1" name="PetData.PetType" value="C" required><label for="t1">Dog</label></div>
      <div class="radio"><input type="radio" id="t2" name="PetData.PetType" value="F"><label for="t2">Cat</label></div>
      <label for="breed">Breed</label>
      <input id="breed" name="PetData.PrimaryBreed.Name" type="search" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" placeholder="Please select pet type above" required>
      <input type="hidden" id="breedId" name="PetData.PrimaryBreed.BreedId" value="0">
      <div class="tt-menu" id="menu"></div>
      <button type="submit">GET YOUR QUOTE</button>
    </form>
    <script>
      const BREEDS = ${JSON.stringify(breeds)};
      const MIXED = ["Mixed Breed (Less than 10 lbs)", "Mixed Breed (10 - 20 lbs)", "Mixed Breed (20 - 55 lbs)", "Mixed Breed (56 - 90 lbs)", "Mixed Breed (90 lbs +)", "Designer / Hybrid"];
      // Picking the pet type starts the lookup, which copies the box as its hint, attributes and all.
      const start = () => {
        if (document.querySelector(".tt-hint")) return;
        const hint = breed.cloneNode();
        for (const a of ["id", "name", "required", "placeholder"]) hint.removeAttribute(a);
        hint.readOnly = true; hint.tabIndex = -1; hint.className = "tt-hint";
        hint.style.cssText = "position:absolute;background:transparent;color:#ccc";
        breed.before(hint);
        breed.style.position = "relative";
      };
      t1.addEventListener("change", start); t2.addEventListener("change", start);
      breed.addEventListener("input", () => {
        breedId.value = "0";
        menu.innerHTML = "";
        if (!t1.checked && !t2.checked) return;
        const q = breed.value.toLowerCase();
        if (q.length < 2) return;
        for (const b of [...BREEDS.filter(b => b.toLowerCase().includes(q)), ...MIXED]) {
          const d = document.createElement("div");
          d.className = "tt-suggestion";
          d.setAttribute("role", "option");
          d.textContent = b;
          d.addEventListener("click", () => { breed.value = b; breedId.value = b; menu.innerHTML = ""; });
          menu.append(d);
        }
      });
      breed.addEventListener("blur", () => setTimeout(() => { if (breedId.value === "0") breed.value = ""; }, 50));
      window.sent = null; f.addEventListener("submit", () => { window.sent = breedId.value; document.body.innerHTML = "<p>Thanks</p>"; });
    </script>`;

  await check("picks the profile's breed from a typed breed lookup, without its 'mix' (Pets Best)", async () => {
    await open(breedLookup(["Labrador Retriever", "Golden Retriever", "Poodle (Standard)"]));
    assert.equal(await fillSteps({ ...ctx, profile: pet }, QUOTE), "final-step", logs.join("\n"));
    assert.equal(await cdp.evaluate("breedId.value"), "Labrador Retriever", logs.join("\n"));
    assert.deepEqual(reasons, []);
  });

  await check("picks the mixed breed of the pet's size from a breed lookup that doesn't list its breed", async () => {
    await open(breedLookup(["Golden Retriever", "Poodle (Standard)"]));
    assert.equal(await fillSteps({ ...ctx, profile: pet }, QUOTE), "final-step", logs.join("\n"));
    assert.equal(await cdp.evaluate("breedId.value"), "Mixed Breed (20 - 55 lbs)", logs.join("\n"));
    assert.deepEqual(reasons, []);
  });

  await check("answers pet type and sex radios drawn as cards, a hidden label beside each card (Trupanion)", async () => {
    await open(`<form id="f" action="javascript:void(0)">
      <style>.toggle input { display: none } .card { display: inline-block; min-width: 80px; height: 40px; border: 1px solid } .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0) }</style>
      <label for="pn">What's your pet's name?</label><input id="pn" name="QuotePetName" aria-label="Enter your pet's name" required>
      <div class="toggle"><label class="sr-only" for="pt1">Are they a dog or cat?</label><input type="radio" id="pt1" name="QuotePetType" value="" aria-label="Select Dog as your pet type" required>
        <label for="pt1" class="card"><img width="20" height="25" alt="dog-img" aria-hidden="true"></label></div>
      <div class="toggle"><input type="radio" id="pt2" name="QuotePetType" value="" aria-label="Select Cat as your pet type"><label for="pt2" class="card"><img width="20" height="25" alt="cat-img" aria-hidden="true"></label></div>
      <div class="toggle"><label class="sr-only" for="g1">Your pet is:</label><input type="radio" id="g1" name="QuotePetGender" value="" aria-label="Select Boy pet" required><label for="g1" class="card">Boy</label></div>
      <div class="toggle"><input type="radio" id="g2" name="QuotePetGender" value="" aria-label="Select Girl pet"><label for="g2" class="card">Girl</label></div>
      <button type="submit">Continue</button>
    </form><script>window.sent = null; f.addEventListener("submit", () => { window.sent = { name: pn.value, type: pt1.checked ? "dog" : pt2.checked ? "cat" : "", sex: g1.checked ? "boy" : g2.checked ? "girl" : "" }; document.body.innerHTML = "<p>Thanks</p>"; });</script>`);
    assert.equal(await fillSteps({ ...ctx, profile: pet }, { ...QUOTE, maxSteps: 2 }), "unrecognized-page", logs.join("\n"));
    assert.deepEqual(await cdp.evaluate("window.sent"), { name: "Rex", type: "dog", sex: "boy" });
    assert.deepEqual(reasons, []);
  });

  await check("answers toggle buttons, unmarked tiles and cards by their text, and goes on by a Continue drawn as a div", async () => {
    await open(`<main>
      <h2>What type of pet do you have?</h2>
      <div class="choices"><button type="button" aria-pressed="false" class="choice">Dog</button><button type="button" aria-pressed="false" class="choice">Cat</button></div>
      <h2>Is your pet a boy or a girl?</h2>
      <div class="tiles"><div class="tile" style="cursor:pointer;padding:8px">Boy</div><div class="tile" style="cursor:pointer;padding:8px">Girl</div></div>
      <h2>How old is your pet?</h2>
      <div class="ages"><button type="button">Under 1 year</button><button type="button">1 year</button><button type="button">2 years</button><button type="button">3 years</button><button type="button">4+ years</button></div>
      <div class="btn btn-primary" id="go" style="cursor:pointer;padding:8px;display:inline-block">Continue</div>
    </main>
    <script>
      window.chosen = {};
      document.querySelectorAll(".choice").forEach(b => b.addEventListener("click", () => { document.querySelectorAll(".choice").forEach(o => o.setAttribute("aria-pressed", String(o === b))); chosen.type = b.textContent; }));
      document.querySelectorAll(".tile").forEach(t => t.addEventListener("click", () => { document.querySelectorAll(".tile").forEach(o => o.classList.toggle("selected", o === t)); chosen.sex = t.textContent; }));
      document.querySelectorAll(".ages button").forEach(b => b.addEventListener("click", () => { chosen.age = b.textContent; }));
      go.addEventListener("click", () => { if (chosen.type && chosen.sex && chosen.age) document.body.innerHTML = "<p>Thanks</p>"; });
    </script>`);
    assert.equal(await fillSteps({ ...ctx, profile: pet }, { ...QUOTE, maxSteps: 2 }), "unrecognized-page", logs.join("\n"));
    assert.deepEqual(await cdp.evaluate("window.chosen"), { type: "Dog", sex: "Boy", age: "3 years" });
    assert.deepEqual(reasons, []);
    assert.deepEqual(shapes[0]!.fields.map((f) => f.matched), ["petSpecies", "petSex", "petAge"]);
  });

  await check("leaves a row of tiles no question fits, never hands it to the user, and goes on by a Next drawn as a link", async () => {
    await open(`<main><h2>Pick a card design</h2>
      <div class="designs"><button type="button" class="tile">Blue</button><button type="button" class="tile">Red</button></div>
      <a href="#" class="next" id="go">Next</a></main>
      <script>window.picked = []; document.querySelectorAll(".tile").forEach(t => t.addEventListener("click", () => picked.push(t.textContent)));
      window.went = false; go.addEventListener("click", (e) => { e.preventDefault(); window.went = true; document.body.innerHTML = "<p>Done</p>"; });</script>`);
    assert.equal(await fillSteps({ ...ctx, profile: pet }, { ...QUOTE, maxSteps: 2 }), "unrecognized-page", logs.join("\n"));
    assert.deepEqual(await cdp.evaluate("({ picked: window.picked, went: window.went })"), { picked: [], went: true });
    assert.deepEqual(reasons, []);
  });

  await check("picks from a react-select list that takes no typing, and goes on (Figo)", async () => {
    await open(`<form id="f" action="javascript:void(0)">
      <label for="PetName">Enter Pet's Name</label><input id="PetName" name="PetName" type="text">
      <label for="PetType">Enter Pet's Type</label>
      <div class="css-container" id="PetType-box"><div class="select__control" id="control" style="display:flex;min-height:38px;border:1px solid #ccc"><div class="select__value-container" id="vc" style="display:grid;flex:1">
        <div class="select__placeholder" id="ph">Your Pet's Type</div>
        <input id="PetType" tabindex="0" inputmode="none" aria-autocomplete="list" aria-expanded="false" aria-haspopup="true" role="combobox" aria-readonly="true" value=""
          style="background:0;border:0;caret-color:transparent;font-size:inherit;outline:0;padding:0;width:1px;color:transparent;left:-100px;opacity:0;position:relative;transform:scale(.01)">
      </div></div><input type="hidden" name="PetType" id="hiddenType" value=""></div>
      <button type="submit">Let's Get Started</button>
    </form>
    <script>
      // As react-select draws it: its options carry no role, only ids and classes.
      const open = () => {
        if (document.getElementById("menu")) return;
        const menu = document.createElement("div");
        menu.id = "menu"; menu.className = "select__menu";
        menu.innerHTML = '<div class="select__menu-list" role="listbox" id="react-select-PetType-listbox"></div>';
        PetType.setAttribute("aria-controls", "react-select-PetType-listbox");
        for (const [i, t] of ["Cat", "Dog"].entries()) {
          const o = document.createElement("div"); o.className = "select__option"; o.id = "react-select-PetType-option-" + i; o.textContent = t;
          o.addEventListener("click", () => { hiddenType.value = t; document.getElementById("ph")?.remove(); vc.querySelector(".select__single-value")?.remove(); const v = document.createElement("div"); v.className = "select__single-value"; v.textContent = t; vc.prepend(v); menu.remove(); PetType.removeAttribute("aria-controls"); });
          menu.firstChild.append(o);
        }
        document.getElementById("PetType-box").append(menu);
      };
      control.addEventListener("mousedown", (e) => { e.preventDefault(); open(); });
      window.sent = null; f.addEventListener("submit", () => { if (!hiddenType.value) return; window.sent = Object.fromEntries(new FormData(f)); document.body.innerHTML = "<p>Thanks</p>"; });
    </script>`);
    assert.equal(await fillSteps({ ...ctx, profile: pet }, { ...QUOTE, maxSteps: 2 }), "unrecognized-page", logs.join("\n"));
    assert.deepEqual(await cdp.evaluate("window.sent"), { PetName: "Rex", PetType: "Dog" });
    assert.deepEqual(reasons, []);
  });

  await check("chooses a state from the keyboard where the page's framework drops a choice set from outside (Credit One)", async () => {
    const states = STATES.map(([code, name]) => `<option value="${code}">${name}</option>`).join("");
    await open(`<form id="f" action="javascript:void(0)">
      <label for="city">City*</label><input id="city" name="city" required>
      <label for="st">State*</label><select id="st" name="state" required><option value="">Select a State</option>${states}</select>
      <label for="zip">ZIP Code*</label><input id="zip" name="zipCode" required>
      <label for="cty">County</label><select id="cty" name="county"><option value="">Select</option>${states}</select>
      <button type="submit">Continue</button>
    </form><script>
      // The framework's own copy of the state: only a person's pick (a trusted event) changes it, and
      // the list is redrawn from it a moment after any change.
      let model = "";
      st.addEventListener("change", (e) => { if (e.isTrusted) model = st.value; setTimeout(() => { st.value = model; }, 100); });
      window.sent = null; f.addEventListener("submit", () => { if (!model) return; window.sent = { state: model }; document.body.innerHTML = "<p>Thanks</p>"; });
    </script>`);
    assert.equal(await fillSteps(ctx, { ...PREQUAL, maxSteps: 2 }), "unrecognized-page", logs.join("\n"));
    assert.deepEqual(await cdp.evaluate("window.sent"), { state: "WA" });
    assert.deepEqual(reasons, []);
  });

  await check("answers again a list the site empties as a later box is typed", async () => {
    const states = STATES.map(([code, name]) => `<option value="${code}">${name}</option>`).join("");
    await open(`<form id="f" action="javascript:void(0)">
      <label for="st">State*</label><select id="st" name="state" required><option value="">Select a State</option>${states}</select>
      <label for="zip">ZIP Code*</label><input id="zip" name="zipCode" required>
      <button type="submit">Continue</button>
    </form><script>
      let cleared = false;
      zip.addEventListener("change", () => { if (!cleared) { cleared = true; st.value = ""; } });
      window.sent = null; f.addEventListener("submit", () => { window.sent = { state: st.value, zip: zip.value }; document.body.innerHTML = "<p>Thanks</p>"; });
    </script>`);
    assert.equal(await fillSteps(ctx, { ...PREQUAL, maxSteps: 2 }), "unrecognized-page", logs.join("\n"));
    assert.deepEqual(await cdp.evaluate("window.sent"), { state: "WA", zip: "98101" });
    assert.ok(logs.includes("State: the site emptied it again, so it is answered again"), logs.join("\n"));
  });

  const parking = { ...ctx, allowSubmit: true, handOff: async (reason: string) => { reasons.push(reason); throw new Error("parked"); } };

  await check("a create click that stays on its form with an error drawn into a label is no send: the site's words go to the user (MOD Pizza)", async () => {
    await open(`<h1>Create an account</h1><form id="f" action="javascript:void(0)">
      <label for="em">Email address</label><input id="em" name="email" type="email" required>
      <label for="pw">Create a password</label><input id="pw" name="password" type="password" required>
      <label for="loc" id="locLabel">Favorite location</label><select id="loc" name="location"><option value="">Choose one</option><option>Downtown</option><option>Uptown</option></select>
      <button id="create">Create Account</button>
    </form><script>window.created = 0; f.addEventListener("submit", () => {
      if (!loc.value) { locLabel.innerHTML = 'Favorite location <span class="err">Required</span>'; return; }
      window.created++; document.body.innerHTML = "<p>Welcome!</p>";
    });</script>`);
    assert.equal(await fillSteps(parking, SIGNUP).catch((err: Error) => err.message), "parked", logs.join("\n"));
    assert.equal(await cdp.evaluate("window.created"), 0);
    assert.match(reasons[0] ?? "", /^The site hasn't created the account yet\. For "Favorite location" it says: Required\./);
  });

  await check("a create click that draws the form anew with a box the profile answers fills it and sends again", async () => {
    await open(`<h1>Create an account</h1><form id="f" action="javascript:void(0)">
      <label for="em">Email address</label><input id="em" name="email" type="email" required>
      <label for="pw">Create a password</label><input id="pw" name="password" type="password" required>
      <div id="more"></div>
      <button id="create">Create Account</button>
    </form><script>window.created = 0; f.addEventListener("submit", () => {
      const phone = document.getElementById("ph");
      if (!phone) { more.innerHTML = '<label for="ph">Mobile phone (required)</label><input id="ph" name="phone" type="tel">'; return; }
      if (!phone.value) return;
      window.created++; document.body.innerHTML = "<p>Welcome!</p>";
    });</script>`);
    assert.equal(await fillSteps(parking, SIGNUP), "submitted", logs.join("\n"));
    assert.equal(await cdp.evaluate("window.created"), 1);
    assert.ok(logs.some((l) => /the site turned "Create Account" down and drew its form anew, so it is filled again$/.test(l)), logs.join("\n"));
  });

  await check("a create turned down with \"A customer with the same email address already exists\" is an existing account (D&B Supply)", async () => {
    await open(`<h1>Create an account</h1><form id="f" action="javascript:void(0)">
      <label for="em" id="emLabel">Email address</label><input id="em" name="email" type="email" required>
      <label for="pw">Create a password</label><input id="pw" name="password" type="password" required>
      <button id="create">Create Account</button>
    </form><script>f.addEventListener("submit", () => { emLabel.innerHTML = "Email address <span>A customer with the same email address already exists in an associated website.</span>"; });</script>`);
    assert.equal(await fillSteps(parking, SIGNUP), "existing-account", logs.join("\n"));
  });

  await check("a username the site turns down for one it suggests takes the first suggestion and sends again, the password left as it is (edX)", async () => {
    await open(`<h1>Create an account</h1><form id="f" action="javascript:void(0)">
      <label for="em">Email</label><input id="em" name="email" type="email" required>
      <label for="un">Public username</label><input id="un" name="username" required aria-describedby="unErr">
      <div id="unBox"><div id="unErr" class="error"></div><div id="sugg"></div></div>
      <label for="pw">Password</label><input id="pw" name="password" type="password" required>
      <button id="create">Create an account for free</button>
    </form><script>window.created = null; f.addEventListener("submit", () => {
      if (un.value !== "zq_2026") {
        un.setAttribute("aria-invalid", "true");
        unErr.textContent = "Username must be between 2 and 30 characters.";
        sugg.innerHTML = 'Suggested: <button type="button" class="suggestion">zq_2026</button> <button type="button" class="suggestion">zq_77</button>';
        sugg.querySelectorAll("button").forEach(b => b.addEventListener("click", () => { un.value = b.textContent; un.removeAttribute("aria-invalid"); unErr.textContent = ""; sugg.innerHTML = ""; }));
        return;
      }
      window.created = { username: un.value, password: pw.value }; document.body.innerHTML = "<p>Welcome!</p>";
    });</script>`);
    const named = { ...parking, profile: { ...profile, username: "zelinda-quarrington-the-first-of-her-name", accountPasswordNoSpecial: "correcthorse1" } };
    assert.equal(await fillSteps(named, { ...SIGNUP, submit: /^create an account for free$/i }), "submitted", logs.join("\n"));
    assert.deepEqual(await cdp.evaluate("window.created"), { username: "zq_2026", password: "correct horse battery" });
    assert.ok(!logs.some((l) => /so trying/.test(l)), logs.join("\n"));
    assert.ok(!logs.join(" ").includes("zq_2026"), logs.join("\n"));
  });

  win.destroy();
  app.exit(results.some(([, error]) => error) ? 1 : 0);
});

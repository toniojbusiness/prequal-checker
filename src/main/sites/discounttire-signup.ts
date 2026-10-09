import { withPasswordRule } from "../adapters/kit/password";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { leave, text, type SiteQuestion } from "../adapters/questions";
import { clickButton, fillSteps, scanPage } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import type { Cdp } from "../cdp";

/** The create-account form, in the dialog the address's #/account/register opens. */
const FORM = "form.create-account-form";

/** The form's password requirements: a letter, a number and 7 or more characters. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*\d).{7,}$/i;

/** The State lookup lists states by name only ("Washington"), and filters on any part of one. */
const STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

/**
 * State and Country are react-select lookups, labelled by beforePage. The state is typed by its
 * name and picked from the list; Country starts on "United States" and is left so.
 */
const QUESTIONS: SiteQuestion[] = [
  {
    id: "state",
    ask: [/^\*?\s*state \|/],
    controls: ["text"],
    answer: (p) => {
      const name = STATE_NAMES[p.state];
      return name ? text(name, [new RegExp(`^${name}$`, "i")]) : null;
    },
  },
  { id: "country", ask: [/^\*?\s*country \|/], controls: ["text"], answer: () => leave() },
];

/**
 * Names the lookups' boxes after their visible labels: each label's `for` names another element,
 * so the boxes carry no label of their own. Safe to run again.
 */
const LABEL_LOOKUPS = `document.querySelectorAll(${JSON.stringify(`${FORM} input[id^="react-select-"]`)}).forEach(el => {
  const label = el.closest(".input-container")?.querySelector("label")?.innerText.replace(/^\\*\\s*/, "").trim();
  if (label && !el.getAttribute("aria-label")) el.setAttribute("aria-label", label);
})`;

/**
 * Answers the privacy banner ("Discount Tire values your privacy", "CLOSE" and "MANAGE
 * PREFERENCES") with the choice that shares the least, if it shows within `timeoutMs`: its
 * preferences ("Functional", "Analytics", "Marketing") with Analytics and Marketing unticked,
 * saved with "ACCEPT SELECTION". "CLOSE" would leave every category as it is, so it is never
 * clicked.
 */
async function optOutOfCookies(cdp: Cdp, timeoutMs: number): Promise<void> {
  // No banner: this visit has answered it.
  if (!(await clickButtonIfShown(cdp, /^manage preferences$/i, timeoutMs))) return;
  await cdp.sleep(500);
  for (const field of (await scanPage(cdp)).fields) {
    if (field.control === "checkbox" && field.checked && /^(analytics|marketing)$/i.test(field.label.trim())) {
      await cdp.click(`[data-pq-id="${field.clickId}"]`);
    }
  }
  await clickButton(cdp, /^accept selection$/i, 5000);
}

/**
 * Discount Tire's "Create An Account" opens over the home page from its address
 * (#/account/register): first and last name, the email, a password, a phone number, the address
 * (line 1, an optional line 2, ZIP code and city) and the State and Country lookups, all required
 * but line 2, then "Create An Account", greyed out until the form is complete. There is no terms
 * or offers box. The button has the address checked first: a correction the site suggests opens
 * a choice of addresses, which goes to the user. A known email is refused with "This email is
 * already in use.", one whose account was never confirmed with "This email address is linked to
 * an account that has not yet been authenticated." A new account is confirmed by a link Discount
 * Tire emails afterwards, as its page says, so a test run sends nothing. The privacy banner
 * covers the page until it is answered. Where the site places the visitor in California it
 * sends them to its America's Tire site (americastire.com, the same platform and page script),
 * as an automated Chrome was; the app's panel never was, in 5 loads, and is sent to the same
 * form there. That America's Tire shares the account is unverified.
 */
export default {
  kind: "signup",
  id: "discounttire-signup",
  name: "Discount Tire",
  startUrl: "https://www.discounttire.com/#/account/register",
  allowedDomains: ["discounttire.com", "americastire.com"],
  async fill(ctx) {
    const { cdp } = ctx;
    await optOutOfCookies(cdp, 8000);
    // Sent to America's Tire, the form's address is dropped on the way.
    if (new URL(cdp.url()).hostname.endsWith("americastire.com") && !(await cdp.exists(FORM))) {
      await cdp.goto("https://www.americastire.com/#/account/register");
      await optOutOfCookies(cdp, 3000);
    }
    await cdp.waitFor(`${FORM} input[name="firstName"]`, 30_000);
    // Another saved password would be refused, so the user picks one for this site.
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Discount Tire takes only passwords of at least 7 characters with a letter and a number");
    // One page, so there is never a button to advance with.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^create an account$/i,
      signUp: true,
      form: FORM,
      questions: QUESTIONS,
      existingAccount: /\blinked to an account that has not yet been authenticated\b/i,
      maxSteps: 2,
      beforePage: async ({ cdp }) => {
        await cdp.evaluate(LABEL_LOOKUPS);
      },
    });
  },
} satisfies SignupAdapter;

import { declineCookies } from "../adapters/kit/cookieBanner";
import { enterEmail } from "../adapters/kit/emailFirst";
import { withPasswordRule } from "../adapters/kit/password";
import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The password rule (the form's hints and the Okta policy behind it): at least 12 characters
 * with a number, a capital letter, a lowercase letter and a special character, and not the
 * first name, the last name or the email's user name.
 */
function takesPassword(password: string, names: string[]): boolean {
  const lower = password.toLowerCase();
  const parts = names.map((n) => n.trim().toLowerCase()).filter((n) => n.length > 2);
  return password.length >= 12 && /\d/.test(password) && /[A-Z]/.test(password) && /[a-z]/.test(password) && /[^A-Za-z0-9]/.test(password) && !parts.some((p) => lower.includes(p));
}

/**
 * Page-side: switches the address from Google's "Search for your address" box, whose pick must
 * be a complete address, to the separate boxes, once: the link then reads "Search your address".
 */
const MANUAL_ADDRESS = `(() => {
  const link = [...document.querySelectorAll("a, button")].find(el => /^enter your address manually$/i.test((el.innerText || "").trim()));
  if (!link) return false;
  link.click();
  return true;
})()`;

/**
 * Page-side: picks the profile's state (`code`, "NV") in the address's State list, a React Aria
 * combobox button whose options are the two-letter codes, which the filler doesn't open. Once:
 * a button already showing the code is left.
 */
const pickState = (code: string) => `(async () => {
  const button = document.querySelector('button#state[aria-haspopup="listbox"]');
  if (!button || button.innerText.trim().split(/\\s+/).includes(${JSON.stringify(code)})) return false;
  button.click();
  for (let i = 0; i < 20; i++) {
    const option = [...document.querySelectorAll('[role="option"]')].find(o => o.innerText.trim() === ${JSON.stringify(code)});
    if (option) { option.click(); return true; }
    await new Promise(r => setTimeout(r, 100));
  }
  return false;
})()`;

/**
 * Its State list, picked by pickState before each scan, its date of birth, set by setBirthDate,
 * and its country list: the filler leaves them as they are.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "addressState", ask: [/^state\b/], controls: ["select", "text"], answer: () => leave() },
  // Its country list starts on the United States, and opening it leaves its list over the form.
  { id: "addressCountry", ask: [/^country\b/], controls: ["select", "text"], answer: () => leave() },
  { id: "birthDate", ask: [/^date of birth\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Page-side: sets the date of birth box (one MM/DD/YYYY box with an input mask that typing key by
 * key leaves invalid) to `date` at once, as a paste would, unless it holds a valid date already.
 */
const setBirthDate = (date: string) => `(() => {
  const box = document.querySelector("input#birthDay");
  if (!box || (box.value && box.getAttribute("aria-invalid") !== "true")) return false;
  box.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(box, ${JSON.stringify(date)});
  box.dispatchEvent(new Event("input", { bubbles: true }));
  box.blur();
  return true;
})()`;

/**
 * MGM Rewards' "Sign in or join" page (mgmresorts.com/identity/) asks only for the email: "Next"
 * looks it up and moves on in the page, after a moment. A known email gets "Welcome back!" (its
 * sign-in), and an M life member without an online account "We found your account but need some
 * extra info", either of which ends the run. Only that step has been seen; the rest is mapped
 * from the page's script (identity/static/js/main.*.js) and its English wording. A new email
 * gets "Join MGM Rewards": the email (locked), first and last name, a password (see
 * takesPassword), the date of birth (one MM/DD/YYYY box; members must be 21 or older), a phone
 * number, which is required, the address (see MANUAL_ADDRESS; its State list, see pickState)
 * and a required box agreeing to the Program Rules and Terms of Use (and, for California, to
 * give personal information for the program); a marketing-emails box shows only for Canada. "Finish" stays greyed out until the
 * form is complete, then emails a verification code ("Please verify your email"); the account is
 * created only once that code is entered, which is the user's, or Gmail's from the email (see
 * SignupAdapter.emailed). Next comes an optional two-factor
 * enrolment with "Skip for now". The site's script has no CAPTCHA, and its bot check (Akamai)
 * showed nothing on 3 loads. The OneTrust cookie banner is declined.
 */
export default {
  kind: "signup",
  id: "mgmresorts-signup",
  name: "MGM Rewards",
  startUrl: "https://www.mgmresorts.com/identity/",
  allowedDomains: ["mgmresorts.com"],
  emailed: { from: ["mgmresorts.com"] },
  async fill(ctx) {
    const { cdp } = ctx;
    await declineCookies(cdp, { oneTrust: true });
    const email = await enterEmail(ctx, {
      email: 'input#email, input[name="email"]',
      button: /^next$/i,
      newEmail: /\bjoin mgm rewards\b/i,
      knownEmail: /\bwelcome back!|\bwe found your account\b/i,
    });
    if (email === "existing-account") {
      ctx.log("MGM Rewards already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    await cdp.waitFor("#firstName", 30_000);
    const run = withPasswordRule(ctx, (password, p) => takesPassword(password, [p.firstName, p.lastName, p.email.split("@")[0] ?? ""]), "MGM takes only passwords of at least 12 characters with a number, a capital letter, a lowercase letter and a special character, without your names or email");
    // One page: "Finish" creates the account, once the emailed code is entered.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^finish$/i,
      signUp: true,
      blockers: [{ text: /\bplease verify your email\b/i, what: "the verification code MGM emailed you", emailed: true }],
      maxSteps: 2,
      questions: QUESTIONS,
      beforePage: async ({ cdp, profile, log }) => {
        if (await cdp.evaluate<boolean>(MANUAL_ADDRESS)) await cdp.sleep(500);
        // The separate boxes' State list comes a moment after they do.
        if (profile.state && (await cdp.exists("#firstName"))) {
          await cdp.waitFor('button#state[aria-haspopup="listbox"]', 5000).catch((err) => {
            if (err instanceof DOMException && err.name === "AbortError") throw err;
          });
          if (await cdp.evaluate<boolean>(pickState(profile.state))) {
            // The list stays open over the ZIP box and the terms box once picked: Escape closes it.
            await cdp.sleep(300);
            await cdp.press("Escape");
            log(`Picked ${profile.state} in the State list`);
          }
          const dob = /^(\d{4})-(\d{2})-(\d{2})$/.exec(profile.dateOfBirth);
          if (dob && (await cdp.evaluate<boolean>(setBirthDate(`${dob[2]}/${dob[3]}/${dob[1]}`)))) log("Set the date of birth");
        }
      },
    });
  },
} satisfies SignupAdapter;

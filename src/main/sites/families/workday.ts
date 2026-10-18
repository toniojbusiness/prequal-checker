import { clickLink } from "../../adapters/kit/links";
import { withPasswordRule } from "../../adapters/kit/password";
import { leave, type SiteQuestion } from "../../adapters/questions";
import { clickButton, fillSteps } from "../../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../../adapters/types";

/**
 * Its hidden "Enter website. This input is for robots only" box, a trap for bots: left empty. The
 * form's one checkbox is the consent box, worded by each employer ("I agree", "Yes, I consent", "I
 * have received the Boeing Applicant Privacy Notice."): ticked by `tickConsent`, and left as that
 * leaves it.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "honeypot", ask: [/\bfor robots only\b/i, /^enter website\b/i], controls: ["text"], answer: () => leave() },
  { id: "workdayConsent", ask: [/./], controls: ["checkbox"], answer: () => leave() },
];

const CONSENT = 'input[type="checkbox"][data-automation-id="createAccountCheckbox"]';

/**
 * Ticks the create form's consent box, which the create button needs. Workday draws it over a
 * hidden input, so the click goes to whichever of the two shows; a box already ticked is left.
 */
async function tickConsent(ctx: AdapterContext): Promise<void> {
  const state = () => ctx.cdp.evaluate<"none" | "ticked" | "unticked">(`(() => { const box = document.querySelector('${CONSENT}'); return !box ? "none" : box.checked ? "ticked" : "unticked"; })()`);
  if ((await state()) !== "unticked") return;
  const shown = await ctx.cdp.exists(CONSENT);
  await ctx.cdp.click(shown ? CONSENT : `${CONSENT} + *, label[for]:has(+ ${CONSENT})`, 5000).catch(() => undefined);
  if ((await state()) === "unticked") await ctx.cdp.evaluate(`document.querySelector('${CONSENT}')?.click()`);
  ctx.log((await state()) === "ticked" ? "Ticked the consent box the create button needs" : "Couldn't tick the consent box");
}

const CREATE_LINK = '[data-automation-id="createAccountLink"]';
const VERIFY_PASSWORD = 'input[data-automation-id="verifyPassword"]';

/** Page-side: whether a button or link reads exactly the words `pattern` (a regex source) matches. */
const reads = (pattern: string) => `[...document.querySelectorAll("button, a, [role=button]")].some((e) => /^\\s*${pattern}\\s*$/i.test(e.textContent ?? ""))`;
/** Page-side: the create link or form shows. */
const CREATE_SHOWS = `!!document.querySelector('${CREATE_LINK}, ${VERIFY_PASSWORD}') || ${reads("create account")}`;

/**
 * Large employers' career sites on Workday (`<tenant>.wd<N>.myworkdayjobs.com/<site>`), each with
 * its own candidate account, apart from any store account. The site's /login page is its sign-in
 * form (on Workday's newer sign-in page, behind its "Sign in with email" button, below the Google,
 * LinkedIn and Apple ones, which are never used), whose "Create Account" button opens the create
 * form: Email Address, Password and Verify New Password (upper and lower case, a number and a
 * special character, 8 or more), a consent box
 * on most sites (ticked), and a hidden "website" box for bots, left empty. That form's own "Create
 * Account" creates the account; any profile or resume page after it is left alone.
 */
export function workdayCareersSignup(id: string, name: string, startUrl: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: ["myworkdayjobs.com", "myworkday.com"],
    category: "services",
    async fill(ctx) {
      // Some tenants' sign-in pages draw the create link without its automation id.
      await ctx.cdp.waitUntil(`${CREATE_SHOWS} || ${reads("sign in with email")}`, 45_000, "Workday's sign-in or create form");
      if (!(await ctx.cdp.evaluate<boolean>(CREATE_SHOWS))) {
        await clickButton(ctx.cdp, /^sign in with email$/i, 5000);
        ctx.log("Opened the email sign-in, for its Create Account");
        await ctx.cdp.waitUntil(CREATE_SHOWS, 20_000, "Workday's Create Account");
      }
      if (!(await ctx.cdp.exists(VERIFY_PASSWORD))) {
        if (await ctx.cdp.exists(CREATE_LINK)) await ctx.cdp.click(CREATE_LINK);
        else await clickButton(ctx.cdp, /^create account$/i, 5000).catch(() => clickLink(ctx.cdp, /^create account$/i));
        await ctx.cdp.waitFor(VERIFY_PASSWORD, 20_000);
      }
      const fill = withPasswordRule(
        ctx,
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/,
        "Workday career sites take only passwords of 8 or more characters with upper and lower case letters, a number and a special character",
      );
      await tickConsent(ctx);
      // One form, so there is never a button to advance with.
      return fillSteps(fill, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
    },
  };
}

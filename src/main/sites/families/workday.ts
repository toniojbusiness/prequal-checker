import { clickLink } from "../../adapters/kit/links";
import { withPasswordRule } from "../../adapters/kit/password";
import { check, leave, type SiteQuestion } from "../../adapters/questions";
import { clickButton, fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * Its hidden "Enter website. This input is for robots only" box, a trap for bots: left empty. A
 * consent box labelled only "I agree" (J.B. Hunt's), which the create button needs: ticked.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "honeypot", ask: [/\bfor robots only\b/i, /^enter website\b/i], controls: ["text"], answer: () => leave() },
  { id: "termsAgreement", ask: [/^i agree\.?$/i], controls: ["checkbox"], answer: () => check() },
];

const CREATE_LINK = '[data-automation-id="createAccountLink"]';
const VERIFY_PASSWORD = 'input[data-automation-id="verifyPassword"]';

/**
 * Large employers' career sites on Workday (`<tenant>.wd<N>.myworkdayjobs.com/<site>`), each with
 * its own candidate account, apart from any store account. The site's /login page is its sign-in
 * form, whose "Create Account" button opens the create form: Email Address, Password and Verify
 * New Password (upper and lower case, a number and a special character, 8 or more), a consent box
 * on some sites (ticked), and a hidden "website" box for bots, left empty. That form's own "Create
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
      await ctx.cdp.waitUntil(
        `!!document.querySelector('${CREATE_LINK}, ${VERIFY_PASSWORD}') || [...document.querySelectorAll("button, a, [role=button]")].some((e) => /^\\s*create account\\s*$/i.test(e.textContent ?? ""))`,
        45_000,
        "Workday's sign-in or create form",
      );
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
      // One form, so there is never a button to advance with.
      return fillSteps(fill, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
    },
  };
}

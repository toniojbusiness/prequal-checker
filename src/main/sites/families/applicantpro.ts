import { check, choice, leave, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/**
 * Its phone's type (Cell), the text-message consent it requires (no texts), the preferred contact
 * (Email), the privacy-policy box it requires (ticked) and its hidden `email_pls` box, a trap for
 * bots, left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "honeypot", ask: [/\bemail_pls\b/i], controls: ["text"], answer: () => leave() },
  { id: "phoneType", ask: [/\bcontact number type\b/i], controls: ["select"], answer: () => choice(/^cell\b/i) },
  { id: "textConsent", ask: [/\bagree to\b.*\btext/i, /\bindicate if you agree\b/i], controls: ["select"], answer: () => choice(/^no, i do not agree\b/i) },
  { id: "preferredContact", ask: [/\bpreferred method of contact\b/i], controls: ["select"], answer: () => choice(/^email$/i) },
  { id: "termsAgreement", ask: [/\bapplicant information use\b/i, /\bprivacy policy\b/i], controls: ["checkbox"], answer: () => check() },
];

const FORM = "form#apply";

/**
 * Employers' career sites on ApplicantPro (isolved Talent Acquisition, `<tenant>.applicantpro.com`
 * or `<tenant>.isolvedhire.com`). One applicant account per email serves every employer on the same
 * domain: after the first, each tenant's create answers that the email already has an account, so
 * the app lists one site per domain. Its /account/ page's "Create
 * Job Profile" form asks the name, the email twice, a phone and its type, the street address,
 * country, state, city and ZIP, the password twice, whether it may text you (No), how to contact
 * you (Email) and the privacy-policy box; "Create Job Profile" creates the account. The country is
 * chosen first, since choosing it loads the state list.
 */
export function applicantProSignup(id: string, name: string, startUrl: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: [new URL(startUrl).hostname.split(".").slice(-2).join(".")],
    category: "services",
    async fill(ctx) {
      await ctx.cdp.waitFor(`${FORM} #password_confirm`, 30_000);
      await ctx.cdp.select(`${FORM} #country_id`, "United States");
      await ctx.cdp.waitUntil(`document.querySelectorAll('${FORM} #state_id option').length > 2`, 15_000, "the state list");
      // One form, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^create job profile$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
    },
  };
}

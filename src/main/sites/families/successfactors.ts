import { declineCookies } from "../../adapters/kit/cookieBanner";
import { withPasswordRule } from "../../adapters/kit/password";
import { choice, type SiteQuestion } from "../../adapters/questions";
import { clickButton, fillSteps } from "../../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../../adapters/types";

/** Its phone's country code, on the tenants that ask a phone: the United States' +1. */
const QUESTIONS: SiteQuestion[] = [
  { id: "phoneCountryCode", ask: [/\bcountry code\b/i, /\bitu\b/i], controls: ["select"], answer: () => choice(/united states|^\+?1\b|\(\+1\)/i) },
  { id: "country", ask: [/\bcountry\/region of residence\b/i], controls: ["select"], answer: () => choice(/^united states$/i) },
  // Who may find the profile in a search: the narrowest, only recruiters of jobs applied to.
  { id: "profileVisibility", ask: [/\bmake my profile visible\b/i], controls: ["radio"], answer: () => choice(/^only recruiters?\b/i) },
];

/**
 * A tenant's own password rule, where it is stricter than the family's (CenterPoint Energy's), and
 * the Data Privacy Statement's accept button, where it isn't "Accept" (Bechtel's "Acknowledge").
 */
export interface SuccessFactorsTenant {
  passwordRule?: RegExp;
  passwordTakes?: string;
  privacyAccept?: RegExp;
}

const COUNTRY = "select#fbclc_country";
/** The create form, ready: its button showing. */
const CREATE_FORM = "form#careerform #fbclc_createAccountButton";
/** How long the create form is waited for, each time. */
const FORM_WAIT_MS = 45_000;

/** Page-side: what the page shows, in a clause, for the log: its title, path and first words. */
const PAGE_SHOWS = `(() => {
  const words = (document.body?.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 160);
  return '"' + document.title.trim() + '" at ' + location.pathname + (words ? ', saying "' + words + '"' : ", with nothing written on it");
})()`;

/**
 * Waits for the create form, and where it doesn't show in FORM_WAIT_MS, logs what the page shows
 * instead and loads the page once more, waiting as long again: on 2026-10-17 9 tenants' forms
 * didn't show in 45 s where 11 others' did minutes apart, each of the 9 made on another day.
 */
export async function waitForCreateForm(ctx: AdapterContext, startUrl: string): Promise<void> {
  try {
    await ctx.cdp.waitFor(CREATE_FORM, FORM_WAIT_MS);
    return;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    const shows = await ctx.cdp.evaluate<string>(PAGE_SHOWS).catch(() => "nothing that could be read");
    ctx.log(`The create form didn't show in ${FORM_WAIT_MS / 1000} s: the page shows ${shows}. Loading it once more`);
  }
  await ctx.cdp.goto(startUrl);
  await ctx.cdp.waitFor(CREATE_FORM, FORM_WAIT_MS);
}
const PRIVACY_ACCEPTED = "#fbclc_dpcsId";

/**
 * Employers' career sites on SAP SuccessFactors Recruiting (`career<N>.successfactors.com/career?company=<id>`,
 * or `career<N>.successfactors.eu` for tenants in SAP's EU data centres, and `career<N>.sapsf.com`),
 * each with its own candidate account. "Create an Account" (`#careerform`) asks the email twice,
 * the password twice (upper and lower case and a number, 8 or more, is safe), the first and last
 * name, the country of residence (the United States), on some tenants a phone with its country
 * code or who may find the profile (only recruiters of jobs applied to), and job-notification boxes (marketing ones unticked). Its
 * "Terms of Use" needs the Data Privacy Statement accepted: choosing the country clears that, so
 * the country is chosen first, then the statement opened and its "Accept" clicked. "Create
 * Account" creates the account.
 */
export function successFactorsSignup(id: string, name: string, startUrl: string, tenant: SuccessFactorsTenant = {}): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl,
    allowedDomains: ["successfactors.com", "successfactors.eu", "sapsf.com"],
    category: "services",
    async fill(ctx) {
      await waitForCreateForm(ctx, startUrl);
      // A tenant's cookie banner ("Reject All Cookies", Los Angeles Unified's) covers the
      // statement's link at the foot of the form.
      await declineCookies(ctx.cdp, { timeoutMs: 3000 });
      await ctx.cdp.select(COUNTRY, "United States");
      const accepted = () => ctx.cdp.evaluate<boolean>(`!!document.querySelector('${PRIVACY_ACCEPTED}')?.value`);
      if (!(await accepted())) {
        await ctx.cdp.click("#dataPrivacyId");
        await clickButton(ctx.cdp, tenant.privacyAccept ?? /^accept$/i);
        await ctx.cdp.waitUntil(`!!document.querySelector('${PRIVACY_ACCEPTED}')?.value`, 15_000, "the Data Privacy Statement accepted");
        ctx.log("Accepted the Data Privacy Statement the create button needs");
      }
      // A tenant's own policy, where the form lists it ("Password must not be longer than 18
      // characters.", Avanos' and Los Angeles Unified's): its longest length too.
      const policy = await ctx.cdp.evaluate<string>(`document.getElementById("rcmPwdPolicyAnchor")?.textContent ?? ""`);
      const longest = Number(/\bnot be longer than (\d+) characters\b/i.exec(policy)?.[1] ?? 0);
      const fill = withPasswordRule(
        ctx,
        tenant.passwordRule ?? ((pw: string) => /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(pw) && (!longest || pw.length <= longest)),
        tenant.passwordTakes ?? (longest
          ? `This SuccessFactors career site takes only passwords of 8 to ${longest} characters with upper and lower case letters and a number`
          : "SuccessFactors career sites take passwords of 8 or more characters with upper and lower case letters and a number"),
      );
      // One form, so there is never a button to advance with.
      return fillSteps(fill, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: "form#careerform", questions: QUESTIONS, maxSteps: 2 });
    },
  };
}

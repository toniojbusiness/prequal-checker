import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The date of birth is set through the box's datepicker (see fill), so the box itself is left. */
const QUESTIONS: SiteQuestion[] = [{ id: "dateOfBirth", ask: [/\btxtdob\b/], controls: ["text"], answer: () => leave() }];

const DATEPICKER_READY = `typeof window.jQuery?.fn?.datepicker === "function" && window.jQuery("#txtDOB").hasClass("hasDatepicker")`;

/**
 * Midtown Comics, on its own storefront. Its register page is one form: email twice, first and
 * last name, a required date of birth (a jQuery UI datepicker that keeps nothing typed into it,
 * so it is set through the datepicker), phone, an optional address and the password twice.
 * "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "midtowncomics-signup",
  name: "Midtown Comics",
  startUrl: "https://www.midtowncomics.com/register",
  allowedDomains: ["midtowncomics.com"],
  async fill(ctx) {
    const form = "form#frmRegister";
    await ctx.cdp.waitFor(form, 30_000);
    // The page's scripts load late (deferred by Cloudflare's Rocket Loader): the datepicker is
    // waited for before the date is set through it.
    for (let tries = 0; tries < 30 && !(await ctx.cdp.evaluate<boolean>(DATEPICKER_READY)); tries++) await ctx.cdp.sleep(500);
    const [year, month, day] = ctx.profile.dateOfBirth.split("-");
    await ctx.cdp.evaluate(`void window.jQuery("#txtDOB").datepicker("setDate", ${JSON.stringify(`${month}/${day}/${year}`)})`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;

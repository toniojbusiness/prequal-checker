import { check, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** A call sign is for licensed amateur radio operators: "No Call Sign" is ticked and the box left empty. */
const QUESTIONS: SiteQuestion[] = [
  { id: "noCallSign", ask: [/^no call sign$/, /\bnocall\b/], controls: ["checkbox"], answer: () => check() },
  { id: "callSign", ask: [/^call sign\b/, /\bcallsign\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Ham Radio Outlet (amateur radio), on its own store: email, a username (the profile's), the
 * password twice, the call sign (none), the billing name, address and phone, a "shipping address
 * is the same" box (ticked by the site, left), and a "Subscribe to HRO emails" box, unticked.
 * "Create Account" sends the form.
 */
export default {
  kind: "signup",
  id: "hamradio-signup",
  name: "Ham Radio Outlet",
  startUrl: "https://www.hamradio.com/account_register.cfm",
  allowedDomains: ["hamradio.com"],
  category: "retail-electronics",
  async fill(ctx) {
    const form = "form#regForm";
    await ctx.cdp.waitFor(`${form} input#pw2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;

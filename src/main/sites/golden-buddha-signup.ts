import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its boxes are labelled only by their placeholders; the delivery details it asks are left empty. */
const QUESTIONS: SiteQuestion[] = [
  { id: "houseType", ask: [/\bhousetype\b/], controls: ["select"], answer: () => choice(/^house$/i) },
  { id: "deliveryDetails", ask: [/^extension\b/, /^company\/apartment name\b/, /^apt\/suite\b/, /^gate code\b/, /^special delivery instructions\b/], controls: ["text"], answer: () => leave() },
];

/**
 * The Golden Buddha (a Chinese restaurant, Decatur, Georgia), on its own ordering site. Its register
 * page answers an error until the Decatur location's page has set the visit's session, so that page
 * is opened first. One form: a username, a password, first and last name, phone, email, the street
 * address with a house type (House), city, state and ZIP; "Register" makes the online-ordering
 * account.
 */
export default {
  kind: "signup",
  id: "golden-buddha-signup",
  name: "The Golden Buddha",
  startUrl: "https://www.goldenbuddhaga.com/Decatur",
  allowedDomains: ["goldenbuddhaga.com"],
  category: "dining",
  async fill(ctx) {
    const form = `form[action^="/Account/Register"]`;
    await ctx.cdp.goto("https://www.goldenbuddhaga.com/Account/Register?location=Decatur");
    await ctx.cdp.waitFor(`${form} input#zip`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;

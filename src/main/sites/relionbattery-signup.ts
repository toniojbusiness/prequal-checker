import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its Account Type stays "Ecommerce Customer" (a B2B Partner waits for approval), its Sales
 * Manager is "Unassigned or Unknown" (the page labels neither list), and the optional tax-exemption
 * certificate is left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "accountType", ask: [/\baccount ?type\b/i], controls: ["select"], answer: () => leave() },
  { id: "salesManager", ask: [/\bsales ?manager\b/i], controls: ["select"], answer: () => choice(/^unassigned or unknown$/i) },
  { id: "taxExemption", ask: [/\btax ?exempt/i], controls: ["text"], answer: () => leave() },
];

/**
 * RELiON (lithium batteries for RVs, boats and off-grid power), its own Craft CMS store:
 * /account/register asks first and last name, the email, the password twice, the account type and
 * a sales manager; "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "relionbattery-signup",
  name: "RELiON",
  startUrl: "https://www.relionbattery.com/account/register",
  allowedDomains: ["relionbattery.com"],
  category: "retail-electronics",
  async fill(ctx) {
    const form = "form#create-account-form";
    await ctx.cdp.waitFor(`${form} #confirm-password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;

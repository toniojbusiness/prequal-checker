import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its required salutation, two radios ("Mr." and "Ms.") with no label of their own: the profile's title, or its gender. */
const QUESTIONS: SiteQuestion[] = [
  {
    id: "salutation",
    ask: [/\bgender\b/],
    controls: ["radio"],
    answer: (p) => (p.namePrefix === "mr" || (!p.namePrefix && p.gender === "male") ? choice(/^mr\.?$/i) : p.namePrefix === "ms" || (!p.namePrefix && p.gender === "female") ? choice(/^ms\.?$/i) : null),
  },
];

/** The submit button: an image ("Submit the Information") without text, given the button role and that name. */
const NAMED = `(() => { const b = document.querySelector('form[name="create_account"] input[type="image"]'); b?.setAttribute("role", "button"); b?.setAttribute("aria-label", "Submit the Information"); return true; })()`;

/**
 * Chinese Kitchen (a Chinese restaurant, Blacksburg, Virginia; online ordering), on Zen Cart: its
 * create-account page asks a salutation, the name, the address, a phone (no code is texted), the
 * email and the password twice, with an optional company and fax and a newsletter box (unticked if
 * the site ticks it); its "Submit the Information" image button makes the account.
 */
export default {
  kind: "signup",
  id: "chinese-kitchen-blacksburg-signup",
  name: "Chinese Kitchen",
  startUrl: "https://www.chinesekitchenblacksburg.com/index.php?main_page=create_account",
  allowedDomains: ["chinesekitchenblacksburg.com"],
  category: "dining",
  async fill(ctx) {
    const form = `form[name="create_account"]`;
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    await ctx.cdp.evaluate(NAMED);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit the information$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;

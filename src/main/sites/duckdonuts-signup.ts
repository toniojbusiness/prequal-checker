import { clickButtonIfShown } from "../adapters/kit/popups";
import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its favorite-shop picker is two lists with no label, name or id: a state (2-letter states after
 * "Select"), then that state's shops ("Select a state first" until then). They are named "State"
 * and "Favorite shop", for the profile's state and the first of its shops (a preference).
 */
const NAME_LISTS = `document.querySelectorAll("select:not([name]):not([id])").forEach(s => s.setAttribute("aria-label", [...s.options].some(o => o.text === "NY") ? "State" : "Favorite shop"))`;
const QUESTIONS: SiteQuestion[] = [
  { id: "favoriteShop", ask: [/^favorite shop\b/], controls: ["select"], answer: () => choice(/^(?!select\b).+/i) },
];

/**
 * Duck Donuts' free rewards and ordering account: email, phone, ZIP, state (from the 23 states it
 * has shops in), date of birth, first and last name and password twice, its email box left unticked
 * and its required privacy policy and terms box ticked. "Submit" makes it. Its cookie notice
 * offers only "OK".
 */
export default {
  kind: "signup",
  id: "duckdonuts-signup",
  name: "Duck Donuts",
  startUrl: "https://www.duckdonuts.com/sign-up",
  allowedDomains: ["duckdonuts.com"],
  category: "dining",
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^ok$/i, 5_000);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form: "form:has(input[type=\"password\"])", questions: QUESTIONS, maxSteps: 2, async beforePage(c) {
      await c.cdp.evaluate(NAME_LISTS);
    } });
  },
} satisfies SignupAdapter;

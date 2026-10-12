import { clickButtonIfShown } from "../adapters/kit/popups";
import { check } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/**
 * Brine (lacrosse; its account is a Warrior one), on Salesforce Commerce Cloud: its form adds a
 * required agreement box, which is ticked, and "I'm Interested In *", one of four sports at
 * least ("Please select at least one option."), for which Men's Lacrosse is ticked. Its "SIGN UP FOR EXCLUSIVE OFFERS" pop-up covers the
 * form first, and is closed.
 */
export default sfccSignup("brine-signup", "Brine", "https://www.brine.com/on/demandware.store/Sites-brine_us-Site/default/Login-Show?action=register", {
  prepare: async ({ cdp }) => void (await clickButtonIfShown(cdp, /^close$/i, 8000)),
  questions: [{ id: "interestMensLax", ask: [/\bdwfrm_profile_customer_menslax\b/], controls: ["checkbox"], answer: () => check() }],
});

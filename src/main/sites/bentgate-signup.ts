import { leave, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The street address's house number and the rest of it, as Lightspeed's two boxes take them. */
const HOUSE = /^(\d+[A-Za-z]?)\s+(.+)$/;

/**
 * Lightspeed keeps the street and the house number in two boxes ("Street name" and "Number"), so
 * the profile's street address is split there; one that starts with no number goes to the user.
 * Its house-number "Extension" is left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "streetName", ask: [/^street ?name\b/, /\bstreetname\b/], controls: ["text"], answer: (p) => { const m = HOUSE.exec(p.addressLine1.split(",")[0]!.trim()); return m ? text(m[2]!) : null; } },
  { id: "houseNumber", ask: [/^(house )?number\b/], controls: ["text"], answer: (p) => { const m = HOUSE.exec(p.addressLine1.split(",")[0]!.trim()); return m ? text(m[1]!) : null; } },
  { id: "houseExtension", ask: [/^extension\b/, /\bhouse_extension\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Bentgate Mountaineering (climbing and ski shop), on Lightspeed eCom: first and last name, the
 * email twice, telephone (required) and mobile, the address, the password twice, "By registering
 * an account, I accept the general terms & conditions", ticked, and a newsletter box, unticked if
 * the site ticks it. The billing address doubles as the shipping one ("same address" is picked).
 * "Register", a link button under the form that sends it, makes the account.
 */
export default {
  kind: "signup",
  id: "bentgate-signup",
  name: "Bentgate Mountaineering",
  startUrl: "https://www.bentgate.com/account/register/",
  allowedDomains: ["bentgate.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form#gui-form";
    await ctx.cdp.waitFor(`${form} input#gui-form-password2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;

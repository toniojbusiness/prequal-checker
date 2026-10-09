import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const global = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

/**
 * The address boxes sit under a "Mailing Address" heading, which the global questions take for
 * a second address to leave alone. Matched by their autocomplete names instead.
 */
const QUESTIONS: SiteQuestion[] = [
  { ...global("addressLine1"), ask: [/\| address-line1$/] },
  { ...global("addressLine2"), ask: [/\| address-line2$/] },
  { ...global("zip"), ask: [/\| postal-code$/] },
  { ...global("city"), ask: [/\| address-level2$/] },
  { ...global("state"), ask: [/\| address-level1$/], controls: ["select"] },
];

/** The site's replies for an email that has an account ("The email ... is already in use."). */
const EXISTING_ACCOUNT = /\b(this|the) email (\S+ )?is already in use\b|\bthis email is already connected to another choice privileges account\b/i;

/**
 * One Choice Privileges account for Choice Hotels and Radisson Hotels Americas:
 * radissonhotelsamericas.com now sends every visitor to choicehotels.com
 * (?refd=radissonhotelsamericas.com), as Radisson Rewards Americas members moved into Choice
 * Privileges. The "Join Choice Privileges Rewards" page is one form: country, first and last
 * name, email ("This will be your username"), a required phone, an optional "Text me my
 * reservation confirmations" box, and a required mailing address (street, optional second line,
 * postal code, city, state; see QUESTIONS); the site fills the state, and may fill the city, from
 * a US ZIP. An optional "Text me about special offers" box is left as it is. "Join Now" creates
 * the membership; there is no password on the form: the site then emails a link "to verify your
 * email and create a password", which the user follows, so the saved password isn't used here.
 * Akamai and Kasada guard the site invisibly; no challenge showed on 3 loads.
 * Once it is sent, Gmail opens the emailed link in the panel (see SignupAdapter.emailed).
 */
export default {
  kind: "signup",
  id: "choice-hotels-signup",
  name: "Choice Privileges (Choice Hotels, Radisson Hotels Americas)",
  startUrl: "https://www.choicehotels.com/choice-privileges/account/enroll",
  allowedDomains: ["choicehotels.com"],
  emailed: { from: ["choicehotels.com"], link: "choicehotels.com" },
  fill: (ctx) =>
    // One page: "Join Now" creates the membership.
    fillSteps(ctx, {
      next: /(?!)/,
      submit: /^join now$/i,
      signUp: true,
      questions: QUESTIONS,
      existingAccount: EXISTING_ACCOUNT,
      maxSteps: 2,
    }),
} satisfies SignupAdapter;

import { handOffIfBlocked } from "../adapters/guards";
import { choice, text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Step 1's form, apart from the page's menu and feedback buttons. */
const FORM = 'form:has(input[name="tl.first-name"])';

const QUESTIONS: SiteQuestion[] = [
  // One box for the street and the unit ("Address and Unit Number"), which the global questions take for the unit alone.
  { id: "addressLine1", ask: [/^address and unit number\b/], controls: ["text"], answer: (p) => text([p.addressLine1, p.addressLine2].filter(Boolean).join(" ")) },
  // "Please send me helpful tips & news about my service, including special offers from TransUnion and trusted partners!", Yes or No.
  { id: "marketingChoice", ask: [/\bhelpful tips & news about my service\b/], controls: ["radio"], answer: () => choice(/^no$/i) },
];

/**
 * The TransUnion Service Center's free account (service.transunion.com, "Create a Free User
 * Profile"), for a credit report, a credit freeze, fraud alerts, disputes and consumer statements.
 * Its "Step 1 of 3, Tell us about yourself" asks the name, the address ("Address and Unit Number"
 * in one box), "Have you lived here for more than 6 months?" (the form starts with an answer
 * chosen, which is left), the email, which becomes the username, a mobile number, the date of
 * birth in three boxes and the last 4 digits of the Social Security number (a government ID, so
 * not a simple sign-up), and whether to send its tips and offers (No). It ends in "I ACCEPT &
 * CONTINUE TO STEP 2", which accepts its terms and sends the details, so a test run stops on it.
 *
 * Steps 2 and 3 show only once step 1 is sent, so they are unseen, and are the user's to finish
 * in the panel. The site is behind Cloudflare, which refused a plain request and a headless
 * browser but loads in the app's own.
 */
export default {
  kind: "signup",
  id: "transunion-signup",
  name: "TransUnion Service Center",
  startUrl: "https://service.transunion.com/dss/orderStep1_form.page",
  allowedDomains: ["transunion.com"],
  category: "finance",
  asks: ["government-id"],
  async fill(ctx) {
    await handOffIfBlocked(ctx);
    await ctx.cdp.waitFor(`${FORM} input[name="tl.first-name"]`, 30_000);
    // One page, so there is never a button to advance with.
    const sent = await fillSteps(ctx, { next: /(?!)/, submit: /^i accept & continue to step 2$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
    if (sent !== "submitted") return sent;
    await ctx.handOff("TransUnion took step 1 of its 3. Finish steps 2 and 3 in the panel, then click Continue in the sidebar.");
    return sent;
  },
} satisfies SignupAdapter;

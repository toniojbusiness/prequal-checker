import { enterEmail } from "../adapters/kit/emailFirst";
import { withPasswordRule } from "../adapters/kit/password";
import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * MyDisney's frame (OneID), on every Disney site: Walt Disney World's is client TPR-WDW-LBJS.WEB,
 * Disney Store's DCP-DISNEYSTORE.WEB.
 */
const FRAME = /^https:\/\/cdn\.registerdisney\.go\.com\/v4\/bundle\/web\//;

/**
 * MyDisney's US password rule (its scripts' wording): 6 to 256 characters, "letters with at least
 * one number or special character", without a space at either end.
 */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[^a-z])(?!\s)[\s\S]{6,256}(?<!\s)$/i;

/**
 * Walt Disney World's billing address asks for the country in a list labelled only by its
 * options, which reads as the state question.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "country", ask: [/\bbillingaddress-countryselect\b/], controls: ["select"], answer: () => choice(/^united states$/i) },
];

/** The frame's page for an email that has an account: its password sign-in. */
const KNOWN_EMAIL = /\byou already have a mydisney account\b/i;

/**
 * One MyDisney account signs in to Disney Cruise Line, Disneyland, Walt Disney World and
 * shopDisney (now Disney Store), and the rest of The Walt Disney Family of Companies. Each site's
 * sign-in shows MyDisney's cross-origin frame from cdn.registerdisney.go.com, which starts with
 * "Enter your email to continue" (an email box and "Continue"; "If you don't have one, you will be
 * prompted to create one"). Continue looks the email up (POST /guest-flow). A known email gets
 * "Good news, you already have a MyDisney account" and its password box, which ends the run. A
 * new one gets "Create your account": an optional prefix, middle name and suffix (left), first and
 * last name, "Choose a password", a birthdate, Walt Disney World's billing address (country, see
 * QUESTIONS, address, city, state, postal code), an optional offers box (left as it is), a
 * required "I have read and agree to the My Disney Experience Terms" box and "Agree & Continue".
 * The site emails a code to verify the address only after that click, when its settings ask for
 * one; reaching the create page sends nothing. The frame runs an invisible reCAPTCHA, scored
 * when the form is sent; a challenge that shows goes to the user.
 * Walt Disney World's sign-in page is the frame alone. allowedDomains names only Disney's hosts
 * under go.com, which also serves ESPN and ABC. The email page is mapped with --explore's frame
 * step and the frame's scripts, the create page from a test run.
 */
export default {
  kind: "signup",
  id: "disney-signup",
  name: "MyDisney (Disney Cruise Line, Disneyland, Walt Disney World, shopDisney)",
  startUrl: "https://disneyworld.disney.go.com/login",
  allowedDomains: ["disney.go.com", "registerdisney.go.com", "disney.com"],
  // Seen in a real run: the create button leads to a code emailed by Disney's member services
  // (memberservices@wdw.twdc.com), typed by Gmail.
  emailed: { from: ["twdc.com", "disney.com", "disney.go.com"] },
  async fill(ctx) {
    const form = { ...ctx, cdp: ctx.cdp.inFrame(FRAME) };
    const email = await enterEmail(form, {
      email: "#InputIdentityFlowValue",
      button: /^continue$/i,
      newEmail: /\bcreate your account\b/i,
      knownEmail: KNOWN_EMAIL,
    });
    if (email === "existing-account") {
      ctx.log("The site already has an account for this email, so there is nothing to create");
      return "existing-account";
    }
    const run = withPasswordRule(form, PASSWORD_RULE, "MyDisney takes only passwords of 6 to 256 characters with a letter and a number or special character");
    return fillSteps(run, {
      // One page: "Agree & Continue" creates the account.
      next: /(?!)/,
      submit: /^agree & continue$/i,
      signUp: true,
      questions: QUESTIONS,
      existingAccount: KNOWN_EMAIL,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;

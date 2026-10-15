import { withPasswordRule } from "../adapters/kit/password";
import { leave, type SiteQuestion } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/** Its "email_confirm" box, a trap for bots (aria-hidden) beside the real confirm-email box: left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "honeypot", ask: [/\bemail_confirm\b/], controls: ["text"], answer: () => leave() }];

/** Its rule as its form gives it: "Password must contain 8 characters, at least 1 capital letter, and 1 special character." */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*[^A-Za-z0-9]).{8,255}$/;

const STORE = sfccSignup("eastonpress-signup", "Easton Press", "https://www.eastonpress.com/login", { form: "form.registration", tab: { link: /^create account$/i }, questions: QUESTIONS });

/**
 * Easton Press (leather-bound collector's editions, Norwalk, Connecticut), on Salesforce Commerce
 * Cloud: its login page's "Create Account" tab shows the create form (first and last name, the
 * email twice and the password twice).
 */
export default {
  ...STORE,
  category: "retail-hobbies",
  fill: (ctx) => STORE.fill(withPasswordRule(ctx, PASSWORD_RULE, "Easton Press takes only passwords of 8 or more characters with a capital letter and a special character")),
} satisfies typeof STORE;

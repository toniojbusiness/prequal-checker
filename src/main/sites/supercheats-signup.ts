import { leave, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const globalQuestion = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

/**
 * The form's labels sit in table cells, so its "Date of Birth" lists are known by their names,
 * eday, emonth ("Jan" to "Dec") and eyear; and the optional "Referer" ("an existing member who
 * introduced you to the site") is left empty.
 */
const QUESTIONS: SiteQuestion[] = [
  { ...globalQuestion("birthDay"), ask: [/\beday\b/] },
  { ...globalQuestion("birthMonth"), ask: [/\bemonth\b/] },
  { ...globalQuestion("birthYear"), ask: [/\beyear\b/] },
  { id: "referrer", ask: [/\breferer\b/], controls: ["text"], answer: () => leave() },
];

/**
 * SuperCheats (video game cheats, guides and Q&A community), on its own PHP site:
 * registerpage.php's "Create your Account" asks a username (at most 32 characters, no spaces), the
 * password twice, the email twice and the date of birth (see QUESTIONS), with the required "I have
 * read and agree to the Terms of Service" box, ticked; its "Sign Up" button checks the form by
 * script and sends it. The page's sign-in forms are never filled.
 */
export default {
  kind: "signup",
  id: "supercheats-signup",
  name: "SuperCheats",
  startUrl: "https://www.supercheats.com/registerpage.php",
  allowedDomains: ["supercheats.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form#regform";
    await ctx.cdp.waitFor(`${form} #passwordagain`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;

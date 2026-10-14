import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Its off-screen "Website" box is a honeypot, left empty; its date of birth is three lists, known by their names. */
const QUESTIONS: SiteQuestion[] = [
  { id: "honeypot", ask: [/\bcurriki_hp_website\b/], controls: ["text"], answer: () => leave() },
  {
    id: "birthMonth",
    ask: [/\bcurriki_dob_month\b/],
    controls: ["select"],
    answer: (p) => (p.dateOfBirth ? choice(new RegExp(`^${MONTHS[Number(p.dateOfBirth.slice(5, 7)) - 1]}$`, "i")) : null),
  },
  { id: "birthDay", ask: [/\bcurriki_dob_day\b/], controls: ["select"], answer: (p) => (p.dateOfBirth ? choice(new RegExp(`^${Number(p.dateOfBirth.slice(8, 10))}$`)) : null) },
  { id: "birthYear", ask: [/\bcurriki_dob_year\b/], controls: ["select"], answer: (p) => (p.dateOfBirth ? choice(new RegExp(`^${p.dateOfBirth.slice(0, 4)}$`)) : null) },
];

/**
 * Curriki (the nonprofit's free open curriculum and courses), on WordPress. Its registration form
 * asks a username (the profile's), the email and the date of birth; "Register" makes the free
 * account and emails a link to set the password, which Gmail opens in the panel.
 */
export default {
  kind: "signup",
  id: "curriki-signup",
  name: "Curriki",
  startUrl: "https://www.curriki.org/wp-login.php?action=register",
  allowedDomains: ["curriki.org"],
  category: "education",
  emailed: { from: ["curriki.org"], link: "curriki.org", setPassword: /^(save|set|reset|submit)( (the |new )?password)?$/i },
  async fill(ctx) {
    const form = "form#registerform";
    await ctx.cdp.waitFor(`${form} input#user_email`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;

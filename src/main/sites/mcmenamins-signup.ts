import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * McMenamins (historic hotels, pubs and breweries; its free Passport account), on its ASP.NET
 * portal: "Register" asks the email, the password twice and first and last name, with "I agree
 * to the Terms of Service" ticked already. The last-name box's placeholder says "FirstName", so
 * it is told by its id. "Register" creates the account; no passport number is asked.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "lastName", ask: [/maincontent_lastname/], controls: ["text"], answer: (p) => text(p.lastName) }];

export default {
  kind: "signup",
  id: "mcmenamins-signup",
  name: "McMenamins",
  startUrl: "https://portal.mcmenamins.com/register",
  allowedDomains: ["mcmenamins.com"],
  category: "travel",
  async fill(ctx) {
    await ctx.cdp.waitFor("#MainContent_Email", 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: "form#Form1", maxSteps: 2, questions: QUESTIONS });
  },
} satisfies SignupAdapter;

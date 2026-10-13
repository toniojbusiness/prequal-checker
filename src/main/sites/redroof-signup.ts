import { clickLink } from "../adapters/kit/links";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const globalQuestion = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

/** Its mobile phone box has the placeholder "Email", which would read as the email's. */
const QUESTIONS: SiteQuestion[] = [{ ...globalQuestion("phone"), ask: [/^mobile phone number\b/] }];

/**
 * RediRewards, Red Roof's free loyalty program: the home page's sign-in control opens a panel
 * whose "Join" shows the join form (first and last name, mobile, email twice and password twice,
 * its offers box left unticked). Its own "Join" makes the account.
 */
export default {
  kind: "signup",
  id: "redroof-signup",
  name: "Red Roof (RediRewards)",
  startUrl: "https://www.redroof.com/",
  allowedDomains: ["redroof.com"],
  category: "travel",
  async fill(ctx) {
    // The control opens from a button, a link on some loads.
    const open = /^(sign in|sign in \/ join|sign in or join|log ?in)$/i;
    if (!(await clickButtonIfShown(ctx.cdp, open, 15_000))) await clickLink(ctx.cdp, open);
    if (!(await clickButtonIfShown(ctx.cdp, /^join( now)?$/i, 15_000))) await clickLink(ctx.cdp, /^join( now)?$/i);
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^join$/i, signUp: true, form: 'form:has(input[type="password"])', questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;

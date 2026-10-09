import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { AdapterContext, SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/** The "CREATE AN ACCOUNT" half of the page, not the sign-in boxes of the same form beside it. */
const FORM = "#registerInfo";

const QUESTIONS: SiteQuestion[] = [
  // "I AM CURRENTLY BOOKED ON A REGENT SEVEN SEAS CRUISES VOYAGE*": Select, Yes or No.
  { id: "currentlyBooked", ask: [/\bcurrently booked on a regent seven seas\b/], controls: ["select"], answer: () => choice(/^no$/i) },
];

/**
 * The page's title, country and state lists are jQuery Chosen widgets over hidden native lists,
 * which the scan can't read; the native lists are shown in their place, so the form posts what
 * the run picks. Its "REGISTER" is a link running the page's postback, so it is marked as the
 * button it acts as.
 */
async function prepareForm(ctx: AdapterContext): Promise<void> {
  await ctx.cdp.evaluate(`(() => {
    if (!document.getElementById("pq-native-lists")) {
      const style = document.createElement("style");
      style.id = "pq-native-lists";
      style.textContent = "#registerInfo select { display: inline-block !important; } #registerInfo .chzn-container { display: none !important; }";
      document.head.append(style);
    }
    document.getElementById("uxMal_uxRegister_uxRegisterButton")?.setAttribute("role", "button");
  })()`);
}

/**
 * Regent Seven Seas Cruises is at rssc.com (regentsevenseas.com no longer resolves). Its My
 * Account page (/myaccount opens /myaccountlogin.aspx) carries "CREATE AN ACCOUNT" beside the
 * sign-in: title, name, email and password each twice, country of residence and, for the
 * United States, state, phone, whether you are booked on a Regent voyage, and an offers by email
 * box left as it is, ending in "REGISTER", which creates the account. No booking is needed. The
 * OneTrust cookie banner is declined.
 */
export default {
  kind: "signup",
  id: "regent-signup",
  name: "Regent Seven Seas Cruises",
  startUrl: "https://www.rssc.com/myaccountlogin.aspx",
  allowedDomains: ["rssc.com"],
  async fill(ctx) {
    await declineCookies(ctx.cdp, { oneTrust: true });
    await ctx.cdp.waitFor("#uxMal_uxRegister_uxFirstNameTextbox", 30_000);
    await prepareForm(ctx);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;

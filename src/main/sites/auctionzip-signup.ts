import { clickLink } from "../adapters/kit/links";
import { withPasswordRule } from "../adapters/kit/password";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * AuctionZip (auctions), on its own site: "AuctionZip Member Signup" with a username, first and
 * last name, street address, country, city, state, ZIP, phone, the email twice, the password twice,
 * an agreement box (ticked) and two email boxes (unticked). "Submit" creates the free bidder
 * account.
 */
export default {
  kind: "signup",
  id: "auctionzip-signup",
  name: "AuctionZip",
  startUrl: "https://www.auctionzip.com/cgi-bin/azlogin.cgi",
  allowedDomains: ["auctionzip.com"],
  category: "retail-general",
  async fill(ctx) {
    // Its log-in page links to the sign-up form.
    if (!(await clickButtonIfShown(ctx.cdp, /create a free bidder account/i, 15_000))) await clickLink(ctx.cdp, /create a free bidder account/i);
    await waitForBox(ctx, /user ?name/i);
    // Its password boxes hold 15 characters at most (maxlength), and cut a longer one short.
    const run = withPasswordRule(ctx, (pw) => pw.length <= 15, "AuctionZip takes only passwords of 15 characters or fewer");
    return fillSteps(run, { next: /(?!)/, submit: /^submit$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;

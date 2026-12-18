import { withPasswordRule } from "../adapters/kit/password";
import { withUsernameRule } from "../adapters/kit/username";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * AuctionZip (auctions), on its own site: "AuctionZip Member Signup" with a username, first and
 * last name, street address, country, city, state, ZIP, phone, the email twice, the password twice,
 * an agreement box (ticked) and two email boxes (unticked). "Submit" creates the free bidder
 * account. The username and password boxes hold 15 characters at most. The form has its own address (azlogin.cgi?mde=4, where the log-in page's "Create a
 * FREE Bidder Account" leads); the log-in forms over it are never filled.
 */
export default {
  kind: "signup",
  id: "auctionzip-signup",
  name: "AuctionZip",
  startUrl: "https://www.auctionzip.com/cgi-bin/azlogin.cgi?mde=4",
  allowedDomains: ["auctionzip.com"],
  category: "retail-general",
  async fill(ctx) {
    const form = "form#signup";
    await ctx.cdp.waitFor(`${form} input#username`, 30_000);
    // Its password boxes hold 15 characters at most (maxlength), and cut a longer one short.
    // Its username box holds 15 characters at most too.
    const named = withUsernameRule(ctx, (name) => name.length <= 15, "AuctionZip takes only usernames of 15 characters or fewer");
    const run = withPasswordRule(named, (pw) => pw.length <= 15, "AuctionZip takes only passwords of 15 characters or fewer");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^submit$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;

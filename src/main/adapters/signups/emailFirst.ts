import { DEEP } from "../../cdp";
import { handOffIfBlocked } from "../guards";
import { clickButton } from "../stepFiller";
import type { AdapterContext } from "../types";

export interface EmailFirstPage {
  /** The email box. */
  email: string;
  /** The button that sends the email on; it only looks the email up. */
  button: RegExp;
  /** Wording of the page that follows for a new email: the create-account form. */
  newEmail: RegExp;
  /** Wording of the page that follows for an email the site knows: its sign-in. */
  knownEmail: RegExp;
}

/**
 * The first page of a sign-in shared with sign-up (Nike, Lululemon): enters the profile's email
 * and sends it on, then tells from the page that follows whether the email is new. The sign-in
 * page for a known one can have a "Continue" button of its own, so it must never reach the
 * filler, which would type the saved password into it.
 */
export async function enterEmail(ctx: AdapterContext, page: EmailFirstPage, timeoutMs = 30_000): Promise<"new" | "existing-account"> {
  const { cdp } = ctx;
  await cdp.waitFor(page.email, timeoutMs);
  await cdp.fill(page.email, ctx.profile.email);
  await clickButton(cdp, page.button);
  const text = `(() => { ${DEEP} return document.body?.innerText ?? ""; })()`;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    await handOffIfBlocked(ctx);
    const shown = await cdp.evaluate<string>(text);
    if (page.newEmail.test(shown)) return "new";
    if (page.knownEmail.test(shown)) return "existing-account";
    if (Date.now() > deadline) {
      await ctx.handOff("The site didn't move on from its email step. Go on to its create-account form in the panel, then click Continue in the sidebar.");
      return "new";
    }
    await cdp.sleep(500);
  }
}

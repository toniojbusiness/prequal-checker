import { text, type SiteQuestion } from "../../adapters/questions";
import { fillSteps } from "../../adapters/stepFiller";
import type { Category } from "../../../shared/categories";
import type { SignupAdapter } from "../../adapters/types";

/**
 * WordPress's username box, user_login, known by its name, as a site's theme or plugin can relabel
 * it so the global username wording misses it (America's Islamic Heritage Museum's).
 */
const QUESTIONS: SiteQuestion[] = [{ id: "username", ask: [/\buser_login\b/], controls: ["text"], answer: (p) => (p.username ? text(p.username) : null) }];

/**
 * A site's own WordPress visitor registration ("Anyone can register"), so one account per site:
 * /wp-login.php?action=register's "Register For This Site" form asks a username and the email;
 * "Register" makes the account at once and WordPress emails a link to set its password
 * (wp-login.php?action=rp), opened from Gmail, whose page takes the saved password with "Save
 * Password" ("Reset Password" on older versions). A site's script-filled anti-spam fields
 * (CleanTalk's, WP Armour's) are hidden and never typed into.
 */
export function wordpressRegisterSignup(id: string, name: string, host: string, domain: string, category: Category = "entertainment"): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://${host}/wp-login.php?action=register`,
    allowedDomains: [domain],
    category,
    emailed: { from: [domain], link: domain, linkPattern: /[?&]action=rp\b/, setPassword: /^(save|reset) password$/i },
    async fill(ctx) {
      const form = "form#registerform";
      await ctx.cdp.waitFor(`${form} #user_email`, 30_000);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, {
        next: /(?!)/,
        submit: /^register$/i,
        signUp: true,
        form,
        questions: QUESTIONS,
        maxSteps: 2,
        existingAccount: /\bthis (email|e-mail address) is already registered\b/i,
      });
    },
  };
}

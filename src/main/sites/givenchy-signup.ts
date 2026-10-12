import { clickIfShown } from "../adapters/kit/popups";
import { check, choice } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/**
 * Givenchy, on Salesforce Commerce Cloud's SiteGenesis: its register page asks a title, answered
 * "-" (no title), a country, its contact choices and a required privacy consent, ticked. The
 * form won't go without one contact choice ("Contact preference optin"), so its "Email" is
 * ticked, and the account gets Givenchy's emails. Its OneTrust banner offers only "ACCEPT AND CONTINUE" and its close button,
 * which declines.
 */
export default sfccSignup("givenchy-signup", "Givenchy", "https://www.givenchy.com/us/en-US/register", {
  prepare: async ({ cdp }) => void (await clickIfShown(cdp, "#onetrust-banner-sdk .onetrust-close-btn-handler", 8000)),
  cookies: { reject: /(?!)/, timeoutMs: 1 },
  questions: [
    { id: "namePrefix", ask: [/^title\b/], controls: ["select"], answer: () => choice(/^-$/) },
    { id: "contactByEmail", ask: [/\baddtoemaillist\b/], controls: ["checkbox"], answer: () => check() },
  ],
});

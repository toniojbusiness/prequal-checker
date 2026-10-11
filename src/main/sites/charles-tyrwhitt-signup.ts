import { declineCookies } from "../adapters/kit/cookieBanner";
import { sfccSignup, TICK_MARKETING_OPT_OUT } from "./families/sfcc";

/** Charles Tyrwhitt's title tiles, by the profile's title; any other title is left for the user. */
const TITLES: Partial<Record<string, string>> = { mr: "Mr", mrs: "Mrs" };

/**
 * Charles Tyrwhitt, on Salesforce Commerce Cloud's SiteGenesis: its required title is a row of
 * tiles (Mr, Mrs, Other, Rather Not Say) over a hidden select, so once its consent manager's cookie
 * box is declined the profile's title is clicked there; its third-party mail opt-out box is ticked.
 */
export default sfccSignup("charles-tyrwhitt-signup", "Charles Tyrwhitt", "https://www.charlestyrwhitt.com/us/register", {
  prepare: async ({ cdp, profile }) => {
    await declineCookies(cdp, { timeoutMs: 8000 });
    const title = TITLES[profile.namePrefix];
    if (title) await cdp.click(`p.js-title-selection[data-optionvalue="${title}"]`);
  },
  questions: [TICK_MARKETING_OPT_OUT],
});

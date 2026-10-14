import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The state list is filled from /profiles/get_provinces by the page's update_provinces(), which runs
 * only on window.onload, after every asset has loaded (late or never where one hangs), and needs
 * jQuery from a CDN. Once the form shows, it is run here, or where jQuery hasn't loaded, the same
 * request fills the list as that function would; the run then waits for the states.
 */
const LOAD_STATES = `(async () => {
  const list = document.querySelector("#id_province");
  if (!list || list.options.length > 1) return true;
  if (typeof window.$ === "function" && typeof update_provinces === "function") return update_provinces(), true;
  const country = document.querySelector("#id_country")?.value;
  if (!country) return false;
  const states = await (await fetch("/profiles/get_provinces?country=" + encodeURIComponent(country))).json();
  list.replaceChildren(...states.map(([value, name]) => new Option(name, value)));
  return true;
})()`;
const STATES_LOADED = `document.querySelectorAll("#id_province option").length > 1`;

/**
 * StampWorld (online stamp catalogue and collector community), on its own site: /profiles/register/
 * (an Individual account) asks the email twice, a username, the country and state (see LOAD_STATES) and the password twice, with the required "I have read and accept
 * Stampworld's Consent Policy" box, ticked, and "Yes - I would like to receive news from
 * StampWorld", left unticked; its "Register" button sends the form by script ("By registering, you
 * agree to our privacy policy and terms and conditions"), and the account is activated by the link
 * it emails ("you will receive an email containing a link to activate your account"), opened from
 * Gmail. The header's sign-in form is never filled.
 */
export default {
  kind: "signup",
  id: "stampworld-signup",
  name: "StampWorld",
  startUrl: "https://www.stampworld.com/profiles/register/",
  allowedDomains: ["stampworld.com"],
  category: "retail-hobbies",
  emailed: { from: ["stampworld.com"], link: "stampworld.com" },
  async fill(ctx) {
    const form = 'form[name="registerForm"]';
    await ctx.cdp.waitFor(`${form} #id_confirm_password`, 30_000);
    await ctx.cdp.evaluate(LOAD_STATES);
    await ctx.cdp.waitUntil(STATES_LOADED, 20_000, "the state list");
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;

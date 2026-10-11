import { magentoSignup } from "./families/magento";

/**
 * 4 Wheel Parts, on Magento: its form adds an optional phone and a required terms box, whose label
 * a layer covers, ticked by its own box; "Register" creates the account. Its Amasty cookie bar, over the whole page, offers only Accept
 * and settings without a confirm: its close button leaves the optional cookies off.
 */
export default magentoSignup("4wheelparts-signup", "4 Wheel Parts", "https://www.4wheelparts.com/customer/account/create/", {
  submit: /^register$/i,
  cookies: { reject: /^close cookie bar$/i, timeoutMs: 10_000 },
  terms: 'input[name="accept_terms"]',
});

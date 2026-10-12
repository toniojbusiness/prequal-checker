import { magentoSignup } from "./families/magento";

/** Swissup's consent boxes on the create form: its privacy policy, its terms and its use of the data to run the account. */
const CONSENTS = 'form[action*="/account/createpost"] input[name^="swissup_gdpr_consent"]';

/**
 * Shoe Sensation, on Magento: its cookie wall is answered "DENY". Swissup draws its required
 * privacy, terms and data-use consents a while after the form, sometimes after the form is
 * filled, so they are waited for and ticked by their own boxes first.
 */
export default magentoSignup("shoe-sensation-signup", "Shoe Sensation", "https://www.shoesensation.com/customer/account/create/", {
  cookies: { reject: /^deny$/i },
  prepare: async ({ cdp }) => {
    await cdp.waitUntil(`document.querySelectorAll(${JSON.stringify(CONSENTS)}).length >= 3`, 15_000, "its consent boxes").catch(() => {});
    await cdp.evaluate(`void document.querySelectorAll(${JSON.stringify(CONSENTS)}).forEach(b => b.checked || b.click())`);
  },
});

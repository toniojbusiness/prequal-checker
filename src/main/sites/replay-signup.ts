import { magentoSignup } from "./families/magento";

/**
 * Replay Jeans, on Magento: its form also asks for a date of birth, its required "Purchase
 * preferences" (Male, Female, Not Specified, named as a gender), a site question, and a terms box.
 * The terms box's label is mostly links to the policies, so its own box is ticked before the form
 * is filled: a click on the label opens the terms page. Its Cookiebot banner is answered "Deny".
 */
export default magentoSignup("replay-signup", "Replay Jeans", "https://www.replayjeans.com/us/customer/account/create/", {
  cookies: { reject: /^deny$/i },
  prepare: async ({ cdp }) => void (await cdp.evaluate(`(b => b && !b.checked && b.click())(document.querySelector('input[name="data_handling"]'))`)),
  questions: [{ id: "purchasePreference", ask: [/\bpurchase preferences\b/], controls: ["radio"], answer: () => null }],
});

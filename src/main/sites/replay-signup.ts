import { magentoSignup } from "./families/magento";

/**
 * Replay Jeans, on Magento: its form also asks for a date of birth, its required "Purchase
 * preferences" (Male, Female, Not Specified, named as a gender), a site question, and a terms box
 * whose label is links to the policies, ticked by its own box. Its Cookiebot banner is answered
 * "Deny".
 */
export default magentoSignup("replay-signup", "Replay Jeans", "https://www.replayjeans.com/us/customer/account/create/", {
  cookies: { reject: /^deny$/i },
  terms: 'input[name="data_handling"]',
  questions: [{ id: "purchasePreference", ask: [/\bpurchase preferences\b/], controls: ["radio"], answer: () => null }],
});

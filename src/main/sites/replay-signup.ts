import { magentoSignup } from "./families/magento";

/**
 * Replay Jeans, on Magento: its form also asks for a date of birth, its required "Purchase
 * preferences" (Male, Female, Not Specified, named as a gender), a site question, and a terms box,
 * which is ticked. Its Cookiebot banner is answered "Deny".
 */
export default magentoSignup("replay-signup", "Replay Jeans", "https://www.replayjeans.com/us/customer/account/create/", {
  cookies: { reject: /^deny$/i },
  questions: [{ id: "purchasePreference", ask: [/\bpurchase preferences\b/], controls: ["radio"], answer: () => null }],
});

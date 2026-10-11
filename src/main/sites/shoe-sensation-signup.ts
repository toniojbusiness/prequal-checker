import { check } from "../adapters/questions";
import { magentoSignup } from "./families/magento";

/** Shoe Sensation, on Magento: its cookie wall is answered "DENY", and its privacy, terms and data-use consents are ticked. */
export default magentoSignup("shoe-sensation-signup", "Shoe Sensation", "https://www.shoesensation.com/customer/account/create/", {
  cookies: { reject: /^deny$/i },
  questions: [{ id: "termsAgreement", ask: [/\bpersonal data being stored and used to provide website services\b/], controls: ["checkbox"], answer: () => check() }],
});

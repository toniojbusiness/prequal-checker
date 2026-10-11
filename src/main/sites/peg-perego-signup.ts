import { check } from "../adapters/questions";
import { magentoSignup } from "./families/magento";

/** Peg Perego, on Magento: its required consent to the use of the data "for the creation of the Account" is ticked as its terms; its marketing and profiling consents are left. */
export default magentoSignup("peg-perego-signup", "Peg Perego", "https://www.pegperego.com/en_us/baby/customer/account/create/", {
  questions: [{ id: "termsAgreement", ask: [/\bconsent to the use of my data for the creation of the account\b/], controls: ["checkbox"], answer: () => check() }],
});

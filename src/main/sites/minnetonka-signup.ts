import { check } from "../adapters/questions";
import { magentoSignup } from "./families/magento";

/** Minnetonka Moccasin, on Magento: its privacy box and its required "I am over the age of 13 and agree to the terms and conditions." are ticked. */
export default magentoSignup("minnetonka-signup", "Minnetonka", "https://www.minnetonkamoccasin.com/customer/account/create/", {
  questions: [{ id: "termsAgreement", ask: [/\bover the age of 13 and agree to the terms and conditions\b/], controls: ["checkbox"], answer: () => check() }],
});

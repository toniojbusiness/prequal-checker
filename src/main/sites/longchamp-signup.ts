import { text, uncheck } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/**
 * Longchamp, on Salesforce Commerce Cloud: its form asks for a title and a country, and requires
 * the dialling code of its optional phone, typed as the US one. Its "By Direct mailing" news box,
 * which the global questions take for a mailing address, is left unticked.
 */
export default sfccSignup("longchamp-signup", "Longchamp", "https://www.longchamp.com/on/demandware.store/Sites-Longchamp-NA-Site/en_US/Login-Show?action=register", {
  questions: [
    { id: "phoneDialCode", ask: [/phone_indicatif/], controls: ["text"], answer: () => text("+1") },
    { id: "directMailing", ask: [/optin__direct__mailing/], controls: ["checkbox"], answer: () => uncheck() },
  ],
});

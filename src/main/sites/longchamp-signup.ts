import { text } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/** Longchamp, on Salesforce Commerce Cloud: its form asks for a title and a country, and requires the dialling code of its optional phone, typed as the US one. */
export default sfccSignup("longchamp-signup", "Longchamp", "https://www.longchamp.com/on/demandware.store/Sites-Longchamp-NA-Site/en_US/Login-Show?action=register", {
  questions: [{ id: "phoneDialCode", ask: [/\bphone_indicatif\b/], controls: ["text"], answer: () => text("+1") }],
});

import { leave } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/**
 * Danbury Mint, on Salesforce Commerce Cloud. Its form carries a bot trap labelled "* email_confirm"
 * beside its real "Confirm Email": filled, the store answers the create button with a 400 and
 * makes no account, so it is left empty.
 */
export default sfccSignup("danbury-mint-signup", "Danbury Mint", "https://www.danburymint.com/login?action=register", {
  questions: [{ id: "emailTrap", ask: [/(^|\| )\* ?email_confirm( \||$)/], controls: ["text"], answer: () => leave() }],
});

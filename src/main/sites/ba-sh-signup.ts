import { closeOfferPopup } from "../adapters/kit/overlays";
import { sfccSignup } from "./families/sfcc";

/** ba&sh, on Salesforce Commerce Cloud: Attentive's offer pop-up, over its OneTrust banner, is closed first; its form also asks for a country, a phone and a birthday. */
export default sfccSignup("ba-sh-signup", "ba&sh", "https://ba-sh.com/on/demandware.store/Sites-bash-us-Site/en_US/Account-StartRegister", { prepare: async (ctx) => void (await closeOfferPopup(ctx)) });

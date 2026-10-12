import { closeOfferPopup } from "../adapters/kit/overlays";
import { sfccSignup } from "./families/sfcc";

/** Silver Jeans Co., on Salesforce Commerce Cloud: Attentive's offer pop-up, over its OneTrust banner, is closed first; its form adds a terms box, which is ticked, and an optional rewards box left as it is; "Submit" creates the account. */
export default sfccSignup("silver-jeans-signup", "Silver Jeans", "https://www.silverjeans.com/login?action=register", { prepare: async (ctx) => void (await closeOfferPopup(ctx)) });

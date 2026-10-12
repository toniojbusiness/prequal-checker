import { closeOfferPopup } from "../adapters/kit/overlays";
import { sfccSignup } from "./families/sfcc";

/** Drunk Elephant (Shiseido, its own accounts), on Salesforce Commerce Cloud: its "first time here?" create form sits beside the sign-in one, and Attentive's offer pop-up is closed first. */
export default sfccSignup("drunk-elephant-signup", "Drunk Elephant", "https://www.drunkelephant.com/my-account/login", { prepare: async (ctx) => void (await closeOfferPopup(ctx)) });

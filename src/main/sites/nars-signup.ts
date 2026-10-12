import { closeOfferPopup } from "../adapters/kit/overlays";
import { sfccSignup } from "./families/sfcc";

/** NARS (Shiseido, its own accounts), on Salesforce Commerce Cloud: its "first time here?" create form sits beside the sign-in one, and Attentive's offer pop-up is closed first. */
export default sfccSignup("nars-signup", "NARS", "https://www.narscosmetics.com/USA/my-account/login", { prepare: async (ctx) => void (await closeOfferPopup(ctx)) });

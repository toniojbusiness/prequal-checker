import { closeOfferPopup } from "../adapters/kit/overlays";
import { sfccSignup } from "./families/sfcc";

/** Clé de Peau Beauté (Shiseido's luxury skincare), on Salesforce Commerce Cloud: its register page asks the name, email and password twice, with an email sign-up box left unticked; its button reads "Register". Its Attentive offer, over its cookie banner, is closed first. */
export default { ...sfccSignup("cledepeau-signup", "Clé de Peau Beauté", "https://www.cledepeaubeaute.com/my-account/register/", { prepare: async (ctx) => void (await closeOfferPopup(ctx)), submit: /^register$/i }), category: "retail-beauty" };

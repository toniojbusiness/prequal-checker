import { closeOfferPopup } from "../adapters/kit/overlays";
import { sfccSignup } from "./families/sfcc";

/** Frette (luxury bedding and linens), on Salesforce Commerce Cloud: its login page's "Create Account" shows the create form (name, email, password twice and a newsletter box, left unticked), once its offer pop-up is closed. */
export default {
  ...sfccSignup("frette-signup", "Frette", "https://www.frette.com/en_US/login", {
    prepare: async (ctx) => void (await closeOfferPopup(ctx)),
    tab: { link: /^create account$/i },
  }),
  category: "retail-home",
};

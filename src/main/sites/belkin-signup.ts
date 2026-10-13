import { closeOfferPopup } from "../adapters/kit/overlays";
import { sfccSignup } from "./families/sfcc";

/** Belkin (chargers and accessories), on Salesforce Commerce Cloud: its login page's "Create Account" shows the create form (name, phone, email and password twice, and a marketing box, left unticked). Its Attentive offer, which covers its Osano cookie banner, is closed first, then the banner declined. */
export default {
  ...sfccSignup("belkin-signup", "Belkin", "https://www.belkin.com/login/", {
    prepare: async (ctx) => void (await closeOfferPopup(ctx)),
    cookies: { osano: true },
    tab: { link: /^create account$/i },
  }),
  category: "retail-electronics",
};

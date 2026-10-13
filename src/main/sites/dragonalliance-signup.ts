import { closeOfferPopup } from "../adapters/kit/overlays";
import { QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { sfccSignup } from "./families/sfcc";

/** Its MALE/FEMALE radios, named dwfrm_profile_customer_gender and unlabelled, which the global gender question doesn't read. */
const QUESTIONS: SiteQuestion[] = [{ ...GLOBAL_QUESTIONS.find((q) => q.id === "gender")!, ask: [/customer_gender\b/] }];

/** Dragon Alliance (sunglasses and snow goggles), on Salesforce Commerce Cloud: its login page's "Create One" shows the sign-up form (name, email, password, phone and a gender choice, with an emails box left unticked); its button reads "Sign Up". Its pop-up is closed first. */
export default {
  ...sfccSignup("dragonalliance-signup", "Dragon Alliance", "https://www.dragonalliance.com/login", {
    prepare: async (ctx) => void (await closeOfferPopup(ctx)),
    tab: { link: /^create one$/i },
    submit: /^sign up$/i,
    questions: QUESTIONS,
  }),
  category: "retail-sports",
};

import { sfccSignup } from "./families/sfcc";

/** Rodd & Gunn (menswear), on Salesforce Commerce Cloud: its register page asks the name, email and password twice, with a sign-up box (left unticked) and a required terms box (ticked); its button reads "Apply". */
export default { ...sfccSignup("roddandgunn-signup", "Rodd & Gunn", "https://www.roddandgunn.com/us/Account-StartRegister", { submit: /^apply$/i }), category: "retail-apparel" };

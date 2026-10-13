import { sfccSignup } from "./families/sfcc";

/** Jil Sander (luxury fashion), on Salesforce Commerce Cloud: its register page asks the name, an optional phone, email and password twice, with required privacy and consent boxes (ticked); its newsletter boxes are left unticked. */
export default { ...sfccSignup("jilsander-signup", "Jil Sander", "https://www.jilsander.com/en-us/register"), category: "retail-apparel" };

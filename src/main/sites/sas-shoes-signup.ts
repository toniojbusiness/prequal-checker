import { sfccSignup } from "./families/sfcc";

/** SAS (San Antonio Shoemakers), on Salesforce Commerce Cloud's SiteGenesis: its optional "Referred By" is left, and "Apply" creates the account. */
export default sfccSignup("sas-shoes-signup", "SAS Shoes", "https://www.sasshoes.com/register/", { submit: /^apply$/i });

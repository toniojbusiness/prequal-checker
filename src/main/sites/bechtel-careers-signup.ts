import { successFactorsSignup } from "./families/successfactors";

/** Bechtel's career site, on SAP SuccessFactors: a candidate account. */
export default successFactorsSignup("bechtel-careers-signup", "Bechtel Careers", "https://career4.successfactors.com/career?site=&company=Bechtel&lang=en_US&login_ns=register&career_ns=home&navBarLevel=MY_PROFILE", {
  privacyAccept: /^acknowledge$/i,
});

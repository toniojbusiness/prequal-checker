import { successFactorsSignup } from "./families/successfactors";

/**
 * CenterPoint Energy's career site, on SAP SuccessFactors: a candidate account. Its password
 * policy turned the main password down as "Invalid password" without saying why, so it takes the
 * long one with a special character.
 */
export default successFactorsSignup("centerpoint-energy-careers-signup", "CenterPoint Energy Careers", "https://career4.successfactors.com/career?site=&company=centerpoin&lang=en_US&login_ns=register&career_ns=home&navBarLevel=MY_PROFILE", {
  passwordRule: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*]).{15,}$/,
  passwordTakes: "CenterPoint Energy takes a password of 15 or more characters with upper and lower case letters, a number and a special character here",
});

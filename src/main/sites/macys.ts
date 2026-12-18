import { citiRetailPrequalFrom } from "./families/citi-retail";

/**
 * The Macy's Credit Card, issued by Citi, on Citi Retail Services' pre-qualification (see
 * citiRetailPrequalFrom): macys.com's card benefits page links it as "Check if I prequalify. No
 * risk to your credit score", its codes built in the page, which the run opens.
 */
export default citiRetailPrequalFrom("macys", "Macy's Credit Card", "https://www.macys.com/p/credit-service/benefits/", "macys.com", /^check if i pre-?qualify$/i, ["no risk to your credit score"]);

import { synchronyApplicationFrom } from "./families/synchrony-application";

/**
 * The Harbor Freight Credit Card's application, which Synchrony issues: harborfreight.com/credit
 * builds its "Apply Now" link to apply.syf.com, which the run opens.
 */
export default synchronyApplicationFrom("harbor-freight-apply", "Harbor Freight Credit Card", "https://www.harborfreight.com/credit", "harborfreight.com");

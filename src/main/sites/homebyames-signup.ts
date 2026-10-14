import { sfccSignup } from "./families/sfcc";

/** Home by AMES (garden tools, hoses and outdoor goods), on Salesforce Commerce Cloud: its login page's create tab shows the create form (name, phone, email and password twice, a news box left unticked and a required privacy box ticked). */
export default { ...sfccSignup("homebyames-signup", "Home by AMES", "https://www.homebyames.com/en-us/login/", { tab: { link: /^create (an |your )?account$/i } }), category: "retail-home" };

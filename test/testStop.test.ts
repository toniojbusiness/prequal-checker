import assert from "node:assert/strict";
import { test } from "node:test";
import { testStopReason, type StepWording } from "../src/main/adapters/testStop";

const on = (...lines: string[]): StepWording => ({ lines, behind: [] });

// Nationwide Connect's "The basics" (getaquote.nationwide.com/quote/you/the-basics), above its
// Bolt "Continue": the consent paragraph, a "Credit Notice" link (<a class="creditNotice">, no
// href) opening the notice, which isn't in the page until clicked.
const NATIONWIDE_CONSENT =
  "By clicking Next, I hereby consent to my information being shared with the Nationwide Family of Companies (Nationwide), other available and/or selected insurance carriers, and agents, for the purposes of obtaining an insurance policy and related purposes. I understand and agree that Nationwide and other selected insurance carriers may verify loss history and use consumer reports or other information from consumer reporting agencies, including credit reports where permitted by law, and a third party may be used in the development of a credit-based insurance score. I understand that other selected insurance carriers are not affiliated with Nationwide and agree to be bound by the respective privacy policies, notices and practices of each applicable entity, and as provided by those respective carriers. I agree to be bound by Nationwide’s Terms and Conditions, Privacy Policy, and Credit Notice and share my vehicle's driving data with Nationwide.";

// State Farm's Applicant Info (fireui.statefarm.com/fireui/renters/ApplicantInfo): its Disclosures
// box, and the consumerReportConsent box under it.
const STATE_FARM_DISCLOSURE =
  "Consumer reports, including credit and insurance loss history reports, will be ordered in conjunction with this application. We will also obtain and use a credit-based insurance score developed from information contained in these reports. We may use a third party in connection with the development of your insurance score.";

// Allstate's About you (purchase.allstate.com/shopandbuy/?product=Re), under its "get started",
// which shows the plans' prices.
const ALLSTATE_OUTSIDE_SOURCES =
  "Information from outside sources, such as credit reports, driving records, driving behavior information, prior insurance, and claim history, is used to provide you with insurance quotes. This information, along with information you provide, will be shared with affiliates of Allstate Insurance Company and outside parties that perform services on Allstate's behalf. View privacy statement";
const ALLSTATE_CONSENT =
  "By clicking 'get started', you authorize Allstate to obtain consumer reports on behalf of everyone you list on this online tool, and the reports may be used to provide you with quotes for multiple insurance products.";

test("Nationwide's The basics stops a test run on its Continue, on its consent and on its Credit Notice alone", () => {
  const page = on("The basics", "Let's get your quote started with some general info about you.", "First name", "Marital status", NATIONWIDE_CONSENT, "Back", "Continue");
  assert.match(testStopReason("quote", page, "Continue"), /^it says ".*credit reports where permitted by law/);
  // Only the link to the notice, its wording behind it.
  assert.equal(testStopReason("quote", on("Birth date", "I agree to be bound by Nationwide’s Terms and Conditions, Privacy Policy, and Credit Notice", "Continue"), "Continue"), 'it says "I agree to be bound by Nationwide’s Terms and Conditions, Privacy Policy, and Credit Notice"');
  assert.match(testStopReason("quote", { lines: ["Birth date", "Continue"], behind: ["Credit Notice"] }, "Continue"), /^it holds "Credit Notice" behind a link or button$/);
});

test("Nationwide's products page doesn't stop a test run: its cookie consent names no credit", () => {
  const page = on(
    "Build your own bundle and cover what matters most.", "Auto", "Home", "Renters", "Condo", "Start your quote",
    "This site uses cookies and related technologies, as described in our Online Privacy Policy, for purposes that may include site operation, analytics, enhanced user experience, capturing your activity on this site (including where you click, and items you view for marketing and analytics purposes), or advertising. You may choose to consent to our use of these technologies by using the ‘Accept’ button, or manage your own preferences through the ‘Manage settings’ button.",
  );
  assert.equal(testStopReason("quote", page, "Start your quote"), "");
});

test("State Farm's Applicant Info stops a test run, on its disclosure and on its consumerReportConsent box", () => {
  assert.match(testStopReason("quote", on("Tell us a little about yourself", "Disclosures", STATE_FARM_DISCLOSURE), "Next"), /^it says "Consumer reports, including credit/);
  assert.equal(
    testStopReason("quote", on("Tell us a little about yourself"), "Next", [{ name: "I have read and acknowledged these disclosures", haystack: "i have read and acknowledged these disclosures | consumerreportconsent" }]),
    'it holds the box "I have read and acknowledged these disclosures", which agrees to a credit or consumer report',
  );
});

test("Allstate's get started, which shows the prices, stops a test run whatever it is matched as", () => {
  const page = on("Hi there", "Let's get started with your quote.", "First name", "Is this your current address?", "get started", ALLSTATE_OUTSIDE_SOURCES, ALLSTATE_CONSENT);
  assert.match(testStopReason("quote", page, "get started"), /^it says "Information from outside sources, such as credit reports/);
  assert.match(testStopReason("quote-own-next", page, "get started"), /^it says /);
  // Its consent alone, and its "used to provide you with insurance quotes" alone.
  assert.match(testStopReason("quote", on(ALLSTATE_CONSENT), "get started"), /^it says "By clicking 'get started', you authorize Allstate to obtain consumer reports/);
  assert.match(testStopReason("quote", on("Information from outside sources, such as driving records and claim history, is used to provide you with insurance quotes."), "get started"), /used to provide you with insurance quotes/);
});

test("A quote's button that reads as showing it stops a test run, unless the site's own next names it", () => {
  assert.equal(testStopReason("quote", on("ZIP code"), "Get my quote"), 'its button "Get my quote" shows the quote');
  assert.equal(testStopReason("quote", on("ZIP code"), "See your price"), 'its button "See your price" shows the quote');
  // LawnStarter's home page "SEE MY PRICE" asks for the property next; ASPCA's "See Pricing" the pet.
  assert.equal(testStopReason("quote-own-next", on("Enter your address"), "SEE MY PRICE"), "");
  assert.equal(testStopReason("quote-own-next", on("Pet's name", "ZIP code"), "See Pricing"), "");
  // A funnel's start.
  assert.equal(testStopReason("quote", on("What would you like to insure?"), "Get a quote"), "");
  assert.equal(testStopReason("quote", on("What would you like to insure?"), "Start your quote"), "");
});

test("A prequalification's step stops a test run on its soft-pull wording or its check button, as before", () => {
  // Purefy's SSN step.
  assert.equal(testStopReason("prequal", on("What is your social security number?", "This is a soft inquiry, and it will not affect your credit score."), "Next"), 'it says "This is a soft inquiry, and it will not affect your credit score."');
  assert.equal(testStopReason("prequal", on("Income"), "Next: Check my rate"), 'its button "Next: Check my rate" names the check');
  assert.equal(testStopReason("prequal", on("By clicking Continue, you authorize Example Bank to obtain your credit report."), "Continue"), 'it says "By clicking Continue, you authorize Example Bank to obtain your credit report."');
  assert.equal(testStopReason("prequal", on("Your annual income", "Checking your rate won't affect your credit score."), "Next"), "");
});

test("A disclosure in a fold, a tooltip or a dialog a link opens stops a test run", () => {
  assert.match(testStopReason("prequal", { lines: ["Your income", "Why we ask"], behind: ["We may obtain your credit report from one or more consumer reporting agencies."] }, "Next"), /^it holds "We may obtain your credit report/);
  assert.match(testStopReason("quote", { lines: ["Your address"], behind: ["Consumer Report Disclosure"] }, "Continue"), /^it holds "Consumer Report Disclosure"/);
  assert.match(testStopReason("quote", { lines: ["Your address"], behind: ["Pursuant to the Fair Credit Reporting Act, we may order a report."] }, "Continue"), /Fair Credit Reporting Act/);
});

test("Wording that only names credit, a credit card's disclosures or a card's terms doesn't stop a test run", () => {
  assert.equal(testStopReason("prequal", on("Credit card disclosures", "Rates and fees"), "Next"), "");
  assert.equal(testStopReason("prequal", on("Checking your rate won't impact your credit score and see the important disclosures below."), "Next"), "");
  assert.equal(testStopReason("quote", on("By clicking Continue, you agree to our Terms of Use and Privacy Policy."), "Continue"), "");
});

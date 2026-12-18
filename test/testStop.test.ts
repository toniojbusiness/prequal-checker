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

// Upstart's footnote, under every step of its rate check (upstart.com/personal-loans/funding-form).
const UPSTART_FOOTNOTE =
  "When you check your rate, we check your credit report. This initial (soft) inquiry will not affect your credit score. If you accept your rate and proceed with your application, we do another (hard) credit inquiry that will impact your credit score.";
const UPSTART_NOTICE = /^When you check your rate, we check your credit report\.$|^This initial \(soft\) inquiry will not affect your credit score\.$|^If you accept your rate and proceed with your application, we do another \(hard\) credit inquiry\b/;

test("A site's standing notice is read past on a step that says nothing else, and stops a test run without the rule", () => {
  const step = on("How much would you like to borrow?", "Loan amount", "Continue", UPSTART_FOOTNOTE);
  // Without the rule the footnote stops the run on the first step, as before.
  assert.match(testStopReason("prequal", step, "Continue"), /^it says "When you check your rate, we check your credit report\."$/);
  assert.equal(testStopReason("prequal", step, "Continue", [], UPSTART_NOTICE), "");
  // The same behind a link or a fold.
  const folded: StepWording = { lines: ["Loan amount", "Continue"], behind: [UPSTART_FOOTNOTE] };
  assert.match(testStopReason("prequal", folded, "Continue"), /^it holds "When you check your rate/);
  assert.equal(testStopReason("prequal", folded, "Continue", [], UPSTART_NOTICE), "");
});

test("A standing notice lets nothing else through: a button naming the check, a consent box, other credit wording or a hard inquiry still stop a test run", () => {
  const boxes = [{ name: "I agree to the Credit Report Authorization", haystack: "i agree to the credit report authorization | consent" }];
  assert.equal(testStopReason("prequal", on("Your income", UPSTART_FOOTNOTE), "Check my rate", [], UPSTART_NOTICE), 'its button "Check my rate" names the check');
  assert.match(testStopReason("prequal", on("Your income", UPSTART_FOOTNOTE), "Continue", boxes, UPSTART_NOTICE), /^it holds the box "I agree to the Credit Report Authorization"/);
  // The step's own consent beside the footnote, in the same block and in another.
  assert.equal(
    testStopReason("prequal", on("Your income", `${UPSTART_FOOTNOTE} By clicking Continue, you authorize Upstart to obtain your credit report.`), "Continue", [], UPSTART_NOTICE),
    'it says "By clicking Continue, you authorize Upstart to obtain your credit report."',
  );
  assert.equal(testStopReason("prequal", on(UPSTART_FOOTNOTE, "We will make a soft inquiry now."), "Continue", [], UPSTART_NOTICE), 'it says "We will make a soft inquiry now."');
  assert.match(testStopReason("prequal", { lines: ["Your income", UPSTART_FOOTNOTE], behind: ["Credit Report Authorization"] }, "Continue", [], UPSTART_NOTICE), /^it holds "Credit Report Authorization" behind a link or button$/);
  // A notice that names only its soft-pull sentences leaves the hard-inquiry one to stop the run.
  const softOnly = /^When you check your rate, we check your credit report\.$|^This initial \(soft\) inquiry will not affect your credit score\.$/;
  assert.match(testStopReason("prequal", on("Loan amount", UPSTART_FOOTNOTE), "Continue", [], softOnly), /^it says "If you accept your rate and proceed with your application, we do another \(hard\) credit inquiry/);
});

test("A standing notice counts for a prequalification only, never a quote", () => {
  const notice = /^We use consumer reports to price your policy\.$/;
  assert.equal(testStopReason("prequal", on("ZIP code", "We use consumer reports to price your policy."), "Next", [], notice), "");
  assert.match(testStopReason("quote", on("ZIP code", "We use consumer reports to price your policy."), "Next", [], notice), /^it says "We use consumer reports/);
  assert.match(testStopReason("quote-own-next", on("ZIP code", "We use consumer reports to price your policy."), "Next", [], notice), /^it says "We use consumer reports/);
});

test("Soft-pull wording stops a test run where soft is quoted, bracketed or hyphenated", () => {
  assert.match(testStopReason("prequal", on("The process uses a “soft” credit inquiry to determine whether a loan offer is available."), "Continue"), /^it says "The process uses a “soft” credit inquiry/);
  assert.match(testStopReason("prequal", on("This initial (soft) inquiry will not affect your credit score."), "Continue"), /^it says "This initial \(soft\) inquiry/);
  assert.match(testStopReason("prequal", on("We'll run a soft-pull first."), "Continue"), /^it says "We'll run a soft-pull first\."$/);
  assert.match(testStopReason("prequal", on("A soft credit check is all we need."), "Continue"), /^it says /);
  // Words that only start with "soft" don't.
  assert.equal(testStopReason("prequal", on("Our software checks your answers as you type."), "Continue"), "");
});

test("A box agreeing to a Credit Profile Authorization stops a test run, also where its label runs its links together", () => {
  const happen = [{ name: "I agree to the ESIGN Consent, Terms of Use, Privacy PolicyCredit Profile Authorization", haystack: "i agree to the esign consent, terms of use, privacy policycredit profile authorization | agree" }];
  assert.match(testStopReason("prequal", on("What's your email?"), "Next", happen), /^it holds the box "I agree to the ESIGN Consent, Terms of Use, Privacy PolicyCredit Profile Authorization", which agrees to a credit or consumer report$/);
  const regional = [{ name: "I have read and agreed to the: The Terms of Use, Privacy Policy, ESIGN Act Consent and Credit Profile Authorization.", haystack: "i have read and agreed to the: the terms of use, privacy policy, esign act consent and credit profile authorization. | agreewithtermsofuse" }];
  assert.match(testStopReason("prequal", on("Let's get started"), "Next", regional), /^it holds the box /);
  // A terms box that names no credit doesn't.
  assert.equal(testStopReason("prequal", on("Let's get started"), "Next", [{ name: "I agree to the Terms of Use and Privacy Policy", haystack: "i agree to the terms of use and privacy policy | terms" }]), "");
});

test("A step that mentions a hard inquiry stops a test run, on screen or behind something, whatever else it says", () => {
  assert.equal(testStopReason("prequal", on("Your income", "Continuing will result in a hard inquiry."), "Continue"), 'it says "Continuing will result in a hard inquiry."');
  assert.match(testStopReason("prequal", on("Checking your rate won't affect your credit score. Accepting a loan means a (hard) credit inquiry."), "Next"), /^it says "Accepting a loan means a \(hard\) credit inquiry\."$/);
  assert.match(testStopReason("prequal", { lines: ["Your income"], behind: ["A hard pull is made once you accept."] }, "Next"), /^it holds "A hard pull is made once you accept\." behind a link or button$/);
  // Soft-pull wording alone, which names neither the check being sent nor a hard inquiry, doesn't.
  assert.equal(testStopReason("prequal", on("Your income", "Checking your rate won't affect your credit score."), "Next"), "");
});

// Every phrasing a site might use must land on the right question, and look-alikes must not.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ageOn, breedRanking, check, classify, plan, planSignUp, tenureRange, uncheck, type Control, type FieldInfo, type Matcher } from "../src/main/adapters/questions";
import { siteSays } from "../src/main/adapters/redact";
import { DEFAULT_RESULTS_PAGE, redactor } from "../src/main/adapters/stepFiller";
import { testProfile } from "./profile";

function field(control: Control, label: string, question = "", inputType = control === "text" ? "text" : control): FieldInfo {
  return { control, inputType, label, question, haystack: [label, question].filter(Boolean).join(" | ").toLowerCase() };
}

/** [question id or null, field]: null means "must not be recognised". */
const CASES: Array<[string | null, FieldInfo]> = [
  ["firstName", field("text", "First name")],
  ["creditScoreBand", field("radio", "Good (670-739)", "What’s your credit score?")],
  ["creditScoreBand", field("select", "Estimated credit score")],
  ["creditScoreBand", field("select", "How would you rate your credit?")],
  [null, field("checkbox", "I understand this will not affect my credit score")],
  ["firstName", field("text", "Legal first name")],
  ["firstName", field("text", "Given name")],
  ["middleName", field("text", "Middle name (optional)")],
  ["middleName", field("text", "Middle name")],
  ["middleInitial", field("text", "Middle initial")],
  ["middleInitial", field("text", "MI")],
  ["middleInitial", field("text", "M.I.")],
  ["middleInitial", field("text", "M.I. (optional)")],
  ["middleInitial", field("text", "M. I.")],
  ["noMiddleName", field("checkbox", "No middle name")],
  ["noMiddleName", field("checkbox", "I don't have a middle name")],
  ["lastName", field("text", "Last name")],
  ["lastName", field("text", "Surname")],
  ["lastName", field("text", "Family name")],
  ["fullName", field("text", "Full name")],
  ["suffix", field("select", "Suffix (optional)")],
  ["dateOfBirth", field("text", "Date of birth")],
  ["dateOfBirth", field("text", "Birthday (MM/DD/YYYY)")],
  ["dateOfBirth", field("text", "DOB")],
  ["dateOfBirth", { ...field("text", "Birthday"), haystack: "birthday | bday" }],
  // Sephora's birthday is a Month and a Day dropdown, named only by their autocomplete tokens.
  ["birthMonth", { ...field("select", "Month"), haystack: "month | biregmonth | biregmonth | bday-month" }],
  ["birthDay", { ...field("select", "Day"), haystack: "day | biregday | biregday | bday-day" }],
  ["birthYear", { ...field("select", "Year"), haystack: "year | bday-year" }],
  ["birthMonth", field("select", "Birthday month")],
  ["birthDay", field("select", "Day of birth")],
  ["birthYear", field("text", "Birth year")],
  // A month or day without a birthday is some other date.
  [null, field("select", "Month")],
  [null, field("select", "Day")],
  // Royal Caribbean asks in parts under one "Date of birth" label.
  ["birthMonth", { ...field("select", "Month", "Date of birth"), haystack: "month | date of birth | input-select-month | input-select-month" }],
  ["birthDay", { ...field("select", "Day", "Date of birth"), haystack: "day | date of birth | input-select-day | input-select-day" }],
  ["birthYear", { ...field("text", "Year", "Date of birth", "number"), haystack: "year | date of birth | input-text-year | input-text-year | year" }],
  ["birthMonth", field("select", "Birth month")],
  ["birthYear", field("text", "Birth year")],
  ["birthDay", field("select", "Birth day")],
  ["dateOfBirth", field("text", "Birthday")],
  [null, field("select", "Months at current address")],
  [null, field("select", "Month", "Card expiration date")],
  [null, field("text", "Year", "Year you started your job")],
  ["securityQuestion", field("select", "Select one security question")],
  ["securityQuestion", { ...field("text", "Answer"), haystack: "answer | securityanswer | securityanswer" }],
  ["securityQuestion", field("text", "Security answer")],
  ["accountPassword", { ...field("text", "Create new password", "", "password"), haystack: "create new password | newpassword | newpassword" }],
  ["country", field("select", "Country/Region of residence")],
  ["country", field("select", "Country")],
  [null, field("select", "Country of citizenship")],
  [null, field("select", "Country of birth")],
  ["phoneCountryCode", field("select", "Country code")],
  [null, field("select", "Passport issuing country")],
  ["ssn", field("text", "Social Security number")],
  ["ssn", field("text", "SSN or ITIN")],
  ["ssn", field("text", "Social Security Number (SSN)")],
  // Chase's SSN box is a password field: still the SSN, not an account password.
  ["ssn", { ...field("text", "Social Security number (SSN)", "", "password"), haystack: "social security number (ssn) | skipappcap-taxidentifier-input | off" }],
  ["ssnLast4", field("text", "Last 4 digits of your SSN")],
  ["ssnLast4", field("text", "SSN (last four)")],
  ["email", field("text", "Email address")],
  ["email", field("text", "E-mail")],
  // A username a sign-up asks you to choose.
  ["username", field("text", "Username")],
  ["username", field("text", "User name *")],
  // A leading asterisk marks it required (Furniture Row's "*Username:", Universal Cycles' "* Username:").
  ["username", { ...field("text", "*Username: Username:"), haystack: "*username: username: | login | login" }],
  ["username", { ...field("text", "* Username:"), haystack: "* username: | username | username" }],
  ["firstName", field("text", "*First Name")],
  ["username", field("text", "Create a username")],
  ["username", field("text", "Choose your user ID")],
  ["username", field("text", "Screen name")],
  ["username", { ...field("text", "Username"), haystack: "username | username | username | off" }], // Southwest
  ["username", { ...field("text", "Username"), haystack: "username | login info | textfield | off" }], // Delta's step shape
  // A box that also takes an email, a sign-in's, or an email box named "username", is the email's.
  ["email", field("text", "Email or username")],
  ["email", field("text", "User ID or email")],
  ["email", field("text", "Enter your username or email")],
  ["email", field("text", "Email address")],
  ["email", { ...field("text", "Email address"), haystack: "email address | signinname | signinname | username" }],
  ["email", { ...field("text", "Email"), haystack: "email * | username | username | email" }],
  ["phone", field("text", "Username or phone number")], // not the username
  [null, { ...field("text", ""), haystack: "callback_4 | username" }],
  ["phone", field("text", "Mobile phone number")],
  ["phone", field("text", "Primary phone")],
  ["phone", field("text", "Cell number")],
  ["phone", field("text", "Phone number")],
  ["phone", field("text", "Home phone")],
  ["phone", field("text", "Network phone number")],
  ["workPhone", field("text", "Work phone number (optional)")],
  ["workPhone", field("text", "Business phone")],
  ["workPhone", field("text", "Office number")],
  ["workPhone", field("text", "Employer's phone number")],
  ["workPhone", field("text", "Phone (work)")],
  ["phoneType", field("radio", "Cell", "Primary Phone type")],
  ["phoneType", field("select", "Phone type")],
  ["phoneType", field("radio", "Mobile", "What type of phone number is this?")],
  ["phoneType", field("radio", "Home", "Is this a home or cell number?")],
  // Synchrony's second number and its type: the profile's one number goes in the primary box.
  ["alternatePhone", field("text", "Alternate Phone")],
  ["alternatePhone", field("radio", "Cell", "Alternate phone type")],
  ["alternatePhone", field("text", "Secondary phone number (optional)")],
  ["alternatePhone", field("text", "Additional phone")],
  ["phone", { ...field("text", "Mobile Phone Number"), haystack: "mobile phone number | applyvto.applicantvo.mobilenumber | pflandingmobileno | off" }],
  ["ssnLast4", { ...field("text", "Last 4 digits of your SSN"), haystack: "last 4 digits of your ssn | applyvto.applicantvo.last4ssndapply | pflandinglast4ssn | off" }],
  ["ssn", field("text", "SSN/ITIN")],
  ["phoneType", { ...field("radio", "Home", "Primary Phone type"), haystack: "home | primary phone type | applyvto.applicantvo.phonetypedapply | appprimaryphonetypehome" }],
  ["alternatePhone", { ...field("radio", "Home", "Alternate phone type"), haystack: "home | alternate phone type | applyvto.applicantvo.alternatephonetypedapply | appaltphonetypehome" }],
  // Upgrade splits the number into three boxes; the last one's id says "suffix".
  ["phoneAreaCode", field("text", "Primary Phone Number area code", "Primary Phone Number")],
  // Delta's one box for the whole number.
  ["phone", field("text", "Area Code + Phone #", "Phone Number")],
  ["phonePrefix", field("text", "Primary Phone Number first 3 digits", "Primary Phone Number")],
  ["phoneLineNumber", field("text", "Primary Phone Number last 4 digits", "Primary Phone Number")],
  ["phoneLineNumber", { ...field("text", "Primary Phone Number last 4 digits"), haystack: "primary phone number last 4 digits | borrowerphonenumber | borrowerphonenumber-suffix" }],
  ["suffix", { ...field("text", "Suffix"), haystack: "suffix | namesuffix" }],
  ["oneTimeCode", field("text", "passcode input digit 1")],
  ["oneTimeCode", field("text", "Enter the verification code")],
  ["oneTimeCode", field("text", "One-time passcode")],
  ["oneTimeCode", field("text", "Digit 2 of 6")],
  // Six Flags marks its whole-date box "bday-day".
  ["dateOfBirth", { ...field("text", "Birthday*"), haystack: "birthday* | dateofbirth | dateofbirth | bday-day | mm/dd/yyyy" }],
  ["accountPassword", { ...field("text", "Password", "", "password"), haystack: "password | password" }],
  ["accountPassword", field("text", "Create a password")],

  ["addressLine1", field("text", "Residential address")],
  ["addressLine1", field("text", "Home address")],
  ["addressLine1", field("text", "Street address")],
  ["addressLine1", field("text", "Address line 1")],
  ["addressLine1", field("text", "Current address")],
  ["addressLine1", field("text", "Address")],
  ["addressLine2", field("text", "Apt/suite (if applicable)")],
  ["addressLine2", field("text", "Apartment, unit, etc.")],
  ["addressLine2", field("text", "Address line 2")],
  ["addressLine2", field("text", "Suite/apt/other (optional)")],
  ["addressLine2", field("text", "Address (apt, suite)")],
  // Ollo's (Merrick Bank), with its placeholder.
  ["addressLine2", { ...field("text", "Address Line 2 (Optional)"), haystack: "address line 2 (optional) | addressline2 | apt, suite, floor" }],
  // Upgrade's street box invites the unit too: still the street, typed into a lookup.
  ["addressLine1", field("text", "Home address (APT#, Unit, Suite, Etc.)")],
  ["mailingAddress", field("checkbox", "Add mailing address (if different from residential address)")],
  ["mailingAddress", field("text", "Mailing address")],
  ["city", field("text", "City")],
  ["cityState", field("text", "City & State")],
  ["cityState", field("text", "City and state")],
  ["cityState", field("text", "City/State")],
  ["cityState", field("text", "City, State")],
  // Synchrony gives its home street box the id "mailingAddress".
  ["addressLine1", { ...field("text", "Street Address"), haystack: "street address | applyvto.applicantvo.streetaddressdapply | mailingaddress | off" }],
  // Truist's Google lookup has no label element: it is labelled by its aria-placeholder.
  ["addressLine1", { ...field("text", "Street"), haystack: "street | off | enter a location" }],
  ["state", field("select", "State")],
  ["state", field("text", "State")],
  // Chase's dropdowns are labelled with their placeholder or current choice.
  ["state", field("select", "State, Choose one")],
  ["suffix", field("select", "Suffix (optional), None")],
  ["zip", field("text", "ZIP code")],
  ["zip", field("text", "Zip")],
  ["zip", field("text", "Postal code")],

  ["annualIncome", field("text", "Total annual income")],
  ["annualIncome", field("text", "Annual income before taxes")],
  ["annualIncome", field("text", "Yearly salary")],
  ["annualIncome", field("text", "How much do you make per year?")],
  ["monthlyIncome", field("text", "Monthly income")],
  ["monthlyIncome", field("text", "Gross monthly income")],
  ["monthlyIncome", field("text", "Monthly household income")],
  ["monthlyIncome", field("text", "Monthly pre-tax income")],
  ["monthlyIncome", field("text", "Total income (monthly)")],
  ["monthlyIncome", field("text", "What is your income per month?")],
  ["annualIncome", field("text", "Annual household income")],
  ["otherIncome", field("text", "Other income (optional)")],
  // Upgrade (observed live): typing total income here would count it twice.
  ["otherIncome", field("text", "$ Additional Annual Income (Optional)")],
  ["annualIncome", field("text", "$ Individual Annual Income")],
  ["loanAmount", field("text", "Loan amount ($1,000 to $75,000)")],
  ["loanAmount", field("text", "How much would you like to borrow?")],
  ["loanPurpose", field("select", "Loan purpose")],
  ["loanPurpose", field("radio", "Debt consolidation", "What is the purpose of the loan?")],
  ["netIncome", field("text", "Annual Net Income")],
  ["netIncome", field("text", "Net annual income")],
  ["netIncome", field("text", "Monthly net income")],
  ["netIncome", field("text", "Annual income after taxes")],
  ["netIncome", field("text", "Take-home pay")],
  ["annualIncome", field("text", "Gross annual income")],
  ["annualIncome", field("text", "Total gross annual income")],
  ["requestedCreditLine", field("text", "Requested Credit Line")],
  ["requestedCreditLine", field("text", "Requested credit limit (optional)")],
  ["requestedCreditLine", field("text", "Initial purchase amount")],
  ["housingPayment", field("text", "Monthly rent or mortgage payment")],
  ["housingPayment", field("text", "Monthly housing payment")],
  ["housingPayment", field("text", "Rent/mortgage amount")],
  ["housingStatus", field("radio", "Rent", "Do you rent or own your home?")],
  ["housingStatus", field("select", "Housing status")],
  ["housingStatus", field("select", "Residence type")],
  ["housingStatus", field("select", "Housing")],
  ["housingStatus", field("radio", "Own", "Housing type")],
  ["employmentStatus", field("select", "Employment status")],
  // Insurance quotes: before the name, date, state and gender questions their wording meets.
  ["driversLicenseNumber", field("text", "Driver's license number")],
  ["driversLicenseNumber", field("text", "License #")],
  ["driversLicenseState", field("select", "License state")],
  ["driversLicenseState", field("select", "State that issued your driver's license")],
  ["driversLicenseExpires", field("text", "License expiration date")],
  ["driversLicenseIssued", field("text", "License issue date")],
  ["maritalStatus", field("select", "Marital status")],
  ["currentlyInsured", field("radio", "Yes", "Do you currently have auto insurance?")],
  ["vehicleYear", field("select", "Vehicle year")],
  ["vehicleMake", field("select", "Make")],
  ["vehicleModel", field("select", "Model")],
  ["vehicleVin", field("text", "VIN (optional)")],
  ["vehicleAnnualMiles", field("text", "Annual mileage")],
  ["petName", field("text", "Pet's name")],
  ["petSpecies", field("radio", "Dog", "Dog or cat?")],
  ["petBreed", field("select", "Breed")],
  ["petAge", field("select", "Pet's age")],
  ["petAge", field("select", "Pet Age")],
  ["petSpecies", field("radio", "Dog", "My pet is a")],
  ["petSpecies", field("radio", "Dog", "Pet Type")],
  ["hasPet", field("radio", "Yes", "We’re curious, do you have a cat or dog at home? Yes No Did you know we also offer coverage for your furry friends? Learn more")],
  // Trupanion's sex tiles, in a group named only by its name.
  ["petSex", field("radio", "Boy Select Boy pet", "Your pet is: | quotepetgender")],
  ["petSex", field("radio", "Boy", "Is your pet a boy or a girl?")],
  // Pets Best's vet search takes a city, but is no city box.
  [null, field("text", "Primary Veterinarian", "Search by vet name or city")],
  ["homeType", field("select", "Home type")],
  ["homeYearBuilt", field("text", "Year built")],
  ["homeSquareFeet", field("text", "Square footage")],
  ["weightPounds", field("text", "Weight (lbs)")],
  ["tobaccoUse", field("radio", "No", "Have you used tobacco or nicotine in the last 12 months?")],
  ["petNeutered", field("radio", "Yes", "Is your pet spayed or neutered?")],
  ["petConditions", field("radio", "No", "Does your dog have any pre-existing conditions?")],
  ["healthConditions", field("radio", "No", "Do you have any medical conditions?")],
  ["employmentStatus", field("radio", "Employed", "What's your employment status?")],
  ["employmentStatus", field("select", "Primary source of income")],
  ["benefitIncome", field("radio", "No", "Does your income come from sources such as disability, retirement or Social Security?")],
  ["benefitIncome", field("radio", "Yes", "Is your primary source of income disability, retirement or Social Security?")],
  ["benefitIncome", field("radio", "No", "Do you receive Social Security or pension income?")],
  ["benefitIncome", field("select", "Disability income")],
  ["employmentStatus", field("select", "Primary source of income")],
  // Bank of America asks this as its own Yes/No question.
  ["student", field("radio", "No", "Are you a student? *")],
  ["student", field("radio", "Yes", "Are you currently a full-time student?")],
  ["student", field("checkbox", "I am a student")],
  ["cardPreference", field("select", "What kind of card are you interested in? *")],
  // U.S. Bank.
  ["employmentStatus", field("select", "Source of annual income")],
  ["balanceTransfer", field("radio", "Yes", "Would you like to transfer a balance? You can transfer balances* of $100 or more from up to 5 non-U.S. Bank credit cards Yes No *Fees will apply for balance transfers")],
  ["occupation", field("text", "Occupation")],
  ["occupation", field("text", "Job title")],
  ["occupation", field("select", "Profession")],
  ["occupation", field("text", "What do you do for work?")],

  ["education", field("radio", "Bachelor's degree", "What's the highest level of education you've completed?")],
  ["education", field("select", "Highest level of education")],
  ["education", field("select", "Education")],
  // Capital One shows only the options, which then serve as the question text.
  ["education", field("radio", "Bachelor's degree Select Bachelor's degree", "Less than a high school diploma High school diploma or GED Some college or associate degree Bachelor's degree Advanced/Graduate degree")],
  ["employmentLength", field("radio", "2-5 years", "How long have you been with your current employer?")],
  ["employmentLength", field("select", "Time at current job")],
  ["employmentLength", field("select", "Length of employment")],
  ["employmentLength", field("select", "Years with current employer")],
  ["bankAccounts", field("radio", "Checking & Savings", "Do you have any bank accounts?")],
  ["bankAccounts", field("radio", "Checking only", "Which bank accounts do you have?")],
  ["bankAccounts", field("select", "Bank accounts")],
  ["bankAccounts", field("radio", "None", "Do you have a checking or savings account?")],
  ["cashAdvance", field("radio", "Yes", "If approved, do you intend to use your credit card for cash advances? (Optional)")],
  ["cashAdvance", field("radio", "No", "Will you use this card for cash advances?")],
  ["usCitizen", field("radio", "Yes", "Are you a U.S. citizen?")],
  ["usCitizen", field("radio", "Yes", "Are you a US citizen?")],
  ["usCitizen", field("radio", "Yes", "Are you a citizen of the United States?")],
  ["usCitizen", field("select", "Citizenship status")],
  ["otherCitizenship", field("radio", "No", "Do you have citizenship in another country?")],
  ["otherCitizenship", field("radio", "No", "Are you a citizen of another country?")],
  ["otherCitizenship", field("radio", "No", "Do you hold dual citizenship?")],
  ["otherCitizenship", field("radio", "No", "Do you have any other citizenship?")],
  ["preferredLanguage", field("radio", "English", "Which language would you prefer for future communications? Some, but not all, of our communications are available in Spanish.")],
  ["preferredLanguage", field("select", "Preferred language")],
  ["preferredLanguage", field("radio", "Español", "Idioma preferido / Preferred language")],

  ["ssnAuthorization", field("checkbox", "SSN verification authorization")],
  ["ssnAuthorization", field("checkbox", "I authorize Capital One to verify my Social Security number with the Social Security Administration")],
  ["ssnAuthorization", field("checkbox", "I consent to the verification of my SSN")],
  ["paperless", field("checkbox", "Paperless communications and statements")],
  ["paperless", field("checkbox", "Go paperless: get statements and notices electronically")],
  ["paperless", field("checkbox", "Sign up for eStatements")],
  // Mission Lane's two consents: electronic delivery is ticked, calls and texts are the user's call.
  ["paperless", field("checkbox", "I have read the Electronic Communications Disclosure and Consent and agree to receive all communications electronically rather than in paper and have the ability to do so.")],
  ["contactConsent", field("checkbox", "By checking this box, I confirm that I have read and agree to the Consent to be Contacted by Telephone, Text, Email, or Postal Mail.")],
  ["contactConsent", field("checkbox", "I agree to receive calls and text messages at the number provided")],
  // Avant's one checkbox also names its Electronic Communications Agreement: still the user's consent, never ticked as paperless.
  ["contactConsent", field("checkbox", "I read, understand, and consent to: the Electronic Communications Agreement, Terms of Use, Consent to Receive Calls & SMS Messages, Avant's Privacy Notice, and WebBank's Privacy Notice.")],
  ["creditRepair", field("radio", "No", "Have you used credit repair services before?")],
  ["creditReportConsent", field("checkbox", "I confirm that I am at least 18 years of age (21 in Puerto Rico). I authorize Citi to obtain a credit report on me to determine if I am pre-qualified for any credit card offers. I understand that this will not affect my credit score.")],
  ["creditReportConsent", field("checkbox", "I authorize the bank to pull my consumer report")],
  ["creditReportConsent", field("checkbox", "I consent to a soft credit check")],
  ["creditReportConsent", field("checkbox", "I authorize Wells Fargo Bank, N.A. to conduct a \"soft pull\" of my credit report to determine if I'm prequalified for an offer. I understand this isn't a credit card application and my credit score will not be affected. required")],
  ["creditReportConsent", field("checkbox", "You understand this is not a credit card application. To determine your eligibility for an offer, Regions may obtain certain information from your personal credit report, but this soft inquiry should not affect your credit score. You authorize Regions to verify your income with third parties as part of this determination. Receipt of credit card offers does not guarantee account approval.")],
  // Regions' first page.
  ["politicalExposure", field("checkbox", "I am not a current or former foreign political official, or an associate or family member of one.")],
  ["politicalExposure", field("radio", "No", "Are you a politically exposed person?")],
  ["termsAgreement", field("checkbox", "I confirm that (i) I am able to view, print and/or save the Consent for Electronic Transactions, Records and Signatures, and (ii) I have read and accept the terms of this agreement.")],
  ["notMobilePhone", field("checkbox", "This is not a mobile phone number")],
  ["usCitizen", field("radio", "Non U.S. Citizen", "U.S. Citizenship")],
  ["otherCitizenship", field("radio", "Yes", "Dual Citizenship")],
  ["incomeConfirmation", field("checkbox", "Confirm Income: $ 85,000.00")],

  ["creditReportConsent", field("checkbox", "I agree to check for available offers without impacting my credit score.")],
  ["termsAgreement", field("checkbox", "I agree to the Terms and Conditions")],
  ["termsAgreement", field("checkbox", "I've read and agree to the above. I confirm that all the info I have given you is true.")],
  ["termsAgreement", field("checkbox", "I have read and agree to the Terms and Conditions")],
  ["termsAgreement", field("checkbox", "I have read and consent to these terms. *")],
  ["termsAgreement", field("checkbox", "I have read and understood the Terms & Conditions and IKEA Family Terms and Conditions")],

  // OneMain (live, Oct 2026): the date of birth in three boxes, the street box marked
  // autocomplete="new-password" against browser autofill, and the employer and vehicle questions.
  ["birthMonth", { ...field("text", "Month"), haystack: "month | date[applicant[birth_date][month]] | date_applicant_birth_date_month" }],
  ["birthDay", { ...field("text", "Day"), haystack: "day | date[applicant[birth_date][day]] | date_applicant_birth_date_day" }],
  ["birthYear", { ...field("text", "Year"), haystack: "year | date[applicant[birth_date][year]] | date_applicant_birth_date_year | bday-year" }],
  ["birthMonth", field("text", "Birth month")],
  ["birthYear", field("text", "Year", "Date of birth")],
  ["dateOfBirth", field("text", "Birthday")],
  ["dateOfBirth", field("text", "Date of birth (Month/Day/Year)")],
  // Ulta (live, Oct 2026): a birthday without the year, placeholder "MM/DD".
  ["birthMonthDay", { ...field("text", "Date of birth (optional)"), haystack: "date of birth (optional) | birthdate | mm/dd" }],
  ["birthMonthDay", field("text", "Birthday (MM/DD)")],
  ["addressLine1", { ...field("text", "Street address"), haystack: "street address | applicant[current_address][line1] | applicant_current_address_line1 | new-password" }],
  ["addressLine2", { ...field("text", "Address 2"), haystack: "address 2 | applicant[current_address][line2] | applicant_current_address_line2" }],
  ["addressLine2", field("text", "Address 2")],
  ["ssnLast4", field("text", "Last 4 of SSN or ITIN")],
  ["netIncome", field("text", "Monthly take-home pay")],
  ["employerName", { ...field("text", "Employer name"), haystack: "employer name | applicant[current_employment][name] | applicant_current_employment_name" }],
  ["employerName", field("text", "Name of your current employer")],
  ["workPhone", { ...field("text", "Employer phone number"), haystack: "employer phone number | applicant[current_employment][phone_mask] | applicant_current_employment_phone_mask | off" }],
  ["vehicle", field("radio", "Yes, and I've paid it in full.", "Do you have a car or other vehicle?")],
  ["vehicle", field("radio", "No, I don't have a vehicle.", "Do you have a car or other vehicle?")],
  ["creditReportConsent", field("checkbox", "By checking this box: I have reviewed, agree to and acknowledge receipt of the Terms of Use, Electronic Consent Agreement, Privacy Notice, Privacy Policy, Informational Communications Authorization, SMS Terms of Use, Method Privacy Policy and Method Terms of Service. I authorize OneMain Financial (\"OneMain\") to share information I provide with service providers for purposes of obtaining and verifying my vehicle registration information, if any, from State DMVs. I also authorize OneMain to obtain my credit report to review my loan application")],

  // A mailing list is marketing, not an address (Puma).
  [null, field("checkbox", "Add me to the PUMA mailing list")],
  ["mailingAddress", field("checkbox", "My mailing address is different")],

  // Look-alikes that must not be answered.
  [null, field("checkbox", "Building credit")],
  [null, field("checkbox", "Email me special offers")],
  [null, field("checkbox", "I agree to receive special offers by email")],
  [null, field("text", "Mother's maiden name")],
  [null, field("radio", "Quicksilver", "Choose your card")],
  [null, field("checkbox", "Credit inquiry authorization checkbox")],
  [null, field("radio", "Yes", "Do you have a retirement account?")],
  [null, field("radio", "Yes", "Do you have a disability that affects how you use this site?")],
  [null, field("text", "M.I.T. graduate")],
  [null, field("select", "Housing assistance program")],
  [null, field("radio", "Yes", "Can we text this phone?")],
  [null, field("text", "Credit card number")],
  [null, field("text", "Network name")],
];

for (const [expected, f] of CASES) {
  test(`${JSON.stringify(f.question || f.label)} (${f.control}) -> ${expected ?? "unrecognised"}`, () => {
    assert.equal(classify(f)?.id ?? null, expected);
  });
}

/** Options as a site might word them, and which one each profile answer must pick. */
const OPTION_CASES: Array<{ f: FieldInfo; options: string[]; profile: Partial<typeof testProfile>; pick: string }> = [
  { f: field("radio", "", "Do you have any bank accounts?"), options: ["Checking & Savings", "Checking only", "Savings only", "None"], profile: { bankAccounts: "checking-and-savings" }, pick: "Checking & Savings" },
  { f: field("radio", "", "Do you have any bank accounts?"), options: ["Checking and savings", "Checking only", "Savings only", "None"], profile: { bankAccounts: "checking" }, pick: "Checking only" },
  { f: field("radio", "", "Do you have any bank accounts?"), options: ["Both checking and savings", "Checking", "Savings", "Neither"], profile: { bankAccounts: "savings" }, pick: "Savings" },
  { f: field("radio", "", "Do you have any bank accounts?"), options: ["Checking & Savings", "Checking only", "Savings only", "None"], profile: { bankAccounts: "none" }, pick: "None" },
  { f: field("radio", "", "Do you have any bank accounts?"), options: ["Checking/Savings", "Checking only", "Savings only", "No bank accounts"], profile: { bankAccounts: "none" }, pick: "No bank accounts" },
  { f: field("radio", "", "Are you a U.S. citizen?"), options: ["Yes", "No"], profile: { usCitizen: "yes" }, pick: "Yes" },
  { f: field("radio", "", "Are you a U.S. citizen?"), options: ["Yes", "No"], profile: { usCitizen: "no" }, pick: "No" },
  { f: field("select", "Citizenship status"), options: ["U.S. citizen", "Permanent resident", "Other"], profile: { usCitizen: "yes" }, pick: "U.S. citizen" },
  // Regions: "Non U.S. Citizen" also says "U.S. Citizen".
  { f: field("radio", "", "U.S. Citizenship"), options: ["Non U.S. Citizen", "U.S. Citizen"], profile: { usCitizen: "yes" }, pick: "U.S. Citizen" },
  { f: field("radio", "", "U.S. Citizenship"), options: ["U.S. Citizen", "Non U.S. Citizen"], profile: { usCitizen: "no" }, pick: "Non U.S. Citizen" },
  { f: field("select", "Citizenship status"), options: ["Not a U.S. citizen", "U.S. citizen"], profile: { usCitizen: "yes" }, pick: "U.S. citizen" },
  { f: field("select", "Employment status"), options: ["Employed", "Self-employed", "Retired", "Not Employed"], profile: { employmentStatus: "unemployed" }, pick: "Not Employed" },
  { f: field("select", "Housing status"), options: ["Own/Buying", "Rent", "Other"], profile: { housingStatus: "own" }, pick: "Own/Buying" },
  { f: field("radio", "", "Do you have citizenship in another country?"), options: ["Yes", "No"], profile: { otherCitizenship: "no" }, pick: "No" },
  { f: field("radio", "", "...for cash advances? (Optional)"), options: ["Yes", "No"], profile: { cashAdvance: "no" }, pick: "No" },
  { f: field("radio", "", "Which language would you prefer?"), options: ["English", "Spanish"], profile: { preferredLanguage: "spanish" }, pick: "Spanish" },
  { f: field("radio", "", "Which language would you prefer?"), options: ["English", "Español"], profile: { preferredLanguage: "spanish" }, pick: "Español" },
  { f: field("radio", "", "Do you rent or own?"), options: ["Rent", "Own", "Other"], profile: { housingStatus: "own" }, pick: "Own" },
  // Mission Lane's options.
  { f: field("radio", "", "Do you rent or own your home?"), options: ["Rent", "Own", "Neither"], profile: { housingStatus: "other" }, pick: "Neither" },
  { f: field("radio", "", "Which types of bank accounts do you have?"), options: ["Checking and Savings", "Checking Only", "Savings Only", "Neither"], profile: { bankAccounts: "none" }, pick: "Neither" },
  ...([
    ["less-than-high-school", "Less than a high school diploma Select Less than a high school diploma"],
    ["high-school", "High school diploma or GED Select High school diploma or GED"],
    ["some-college", "Some college or associate degree Select Some college or associate degree"],
    ["bachelors", "Bachelor's degree Select Bachelor's degree"],
    ["graduate", "Advanced/Graduate degree Select Advanced/Graduate degree"],
  ] as const).map(([education, pick]) => ({
    f: field("radio", "", "What's the highest level of education you've completed?"),
    options: [
      "Less than a high school diploma Select Less than a high school diploma",
      "High school diploma or GED Select High school diploma or GED",
      "Some college or associate degree Select Some college or associate degree",
      "Bachelor's degree Select Bachelor's degree",
      "Advanced/Graduate degree Select Advanced/Graduate degree",
    ],
    profile: { education },
    pick,
  })),
  { f: field("select", "Highest level of education"), options: ["High school", "Associate degree", "Bachelor's degree", "Master's degree", "Doctorate"], profile: { education: "graduate" }, pick: "Master's degree" },
  // Synchrony's order, with "Other" before "Rent".
  { f: field("select", "Housing"), options: ["Own", "Other", "Rent"], profile: { housingStatus: "rent" }, pick: "Rent" },
  { f: field("select", "Housing"), options: ["Own", "Other", "Rent"], profile: { housingStatus: "other" }, pick: "Other" },
  { f: field("select", "Employment status"), options: ["Employed full-time", "Self-employed", "Retired"], profile: { employmentStatus: "employed" }, pick: "Employed full-time" },
  { f: field("select", "Employment status"), options: ["Employed", "Self-employed", "Retired"], profile: { employmentStatus: "self-employed" }, pick: "Self-employed" },
  ...([
    ["employed", "Full time employment"],
    ["self-employed", "Self-employed"],
    ["retired", "Pension/retirement income"],
  ] as const).map(([employmentStatus, pick]) => ({
    // U.S. Bank's "Source of annual income" options, as recorded live (Oct 2026).
    f: field("select", "Source of annual income"),
    options: [
      "Full time employment", "Part time employment", "Pension/retirement income", "Self-employed", "Investments", "Rental income",
      "Sale of Property", "Inheritance", "Government subsidy", "Social Security", "Trust fund",
    ],
    profile: { employmentStatus },
    pick,
  })),
  ...([
    ["employed", "I'm employed (full or part time)"],
    ["self-employed", "I'm employed (full or part time)"],
    ["unemployed", "I'm unemployed/furloughed"],
    ["retired", "My primary income is fixed (Social Security or similar)"],
  ] as const).map(([employmentStatus, pick]) => ({
    // Carvana's options, as served by its own code (Oct 2026).
    f: field("select", "Employment status"),
    options: [
      "I'm employed but economic conditions are reducing my hours/pay",
      "I'm employed (full or part time)",
      "I'm unemployed/furloughed",
      "My primary income is fixed (Social Security or similar)",
    ],
    profile: { employmentStatus },
    pick,
  })),
  { f: field("radio", "", "Are you a student? *"), options: ["Yes", "No"], profile: { employmentStatus: "student" }, pick: "Yes" },
  // Bankrate's CardMatch: a self-rated credit score is answered "I'm not sure" where offered.
  { f: field("radio", "", "What’s your credit score? Knowing your credit score helps us suggest cards you're more likely to be approved for."), options: ["Excellent (740-850)", "Good (670-739)", "Fair (580-669)", "Poor (300-579)", "No credit history", "I’m not sure"], profile: {}, pick: "I’m not sure" },
  { f: field("select", "Estimated credit score"), options: ["Select", "Excellent (720+)", "Good (680-719)", "Fair (640-679)", "Poor (639 or less)", "I don't know"], profile: {}, pick: "I don't know" },
  // Delta: the dialing code in brackets, with no "+".
  { f: field("select", "Country/Region Code"), options: ["Select One", "Canada (1)", "United States (1)", "Afghanistan (93)", "Antigua and Barbuda (1-268)"], profile: {}, pick: "United States (1)" },
];

for (const { f, options, profile, pick } of OPTION_CASES) {
  test(`${JSON.stringify(f.question || f.label)} with ${JSON.stringify(profile)} picks "${pick}"`, () => {
    const { answer } = plan(f, { ...testProfile, ...profile });
    assert.equal(answer?.kind, "choice");
    if (answer?.kind !== "choice") return;
    assert.deepEqual(options.filter((o) => answer.option.test(o)).slice(0, 1), [pick]);
  });
}

test("a date of birth split into Month, Day and Year boxes gets its parts (OneMain)", () => {
  const box = (label: string) => ({ ...field("text", label), haystack: `${label.toLowerCase()} | date[applicant[birth_date][${label.toLowerCase()}]]` });
  assert.deepEqual(["Month", "Day", "Year"].map((l) => plan(box(l), testProfile).answer), [
    { kind: "text", text: "01", pick: undefined },
    { kind: "text", text: "15", pick: undefined },
    { kind: "text", text: "1990", pick: undefined },
  ]);
});

test("the saved password only goes into a password box, never a street box marked new-password (OneMain)", () => {
  const withPassword = { ...testProfile, accountPassword: "correct horse battery" };
  const street = { ...field("text", "Street address"), haystack: "street address | applicant[current_address][line1] | new-password" };
  assert.equal(plan(street, withPassword).question, "addressLine1");
  assert.equal(plan(field("text", "Create a password"), withPassword).answer, null);
  assert.deepEqual(plan(field("text", "Password", "", "password"), withPassword).answer, { kind: "text", text: "correct horse battery", pick: undefined });
  assert.deepEqual(plan({ ...field("text", "Password", "", "password"), haystack: "password | new-password" }, withPassword).answer, { kind: "text", text: "correct horse battery", pick: undefined });
});

test("date of birth is typed as MM/DD/YYYY, or ISO for date inputs", () => {
  assert.deepEqual(plan(field("text", "Date of birth"), testProfile).answer, { kind: "text", text: "01/15/1990", pick: undefined });
  assert.deepEqual(plan(field("text", "Date of birth", "", "date"), testProfile).answer, { kind: "text", text: "1990-01-15", pick: undefined });
});

test("a birthday asked in parts is answered part by part", () => {
  const pick = (f: FieldInfo, options: string[]) => {
    const answer = plan(f, testProfile).answer;
    return answer?.kind === "choice" ? options.filter((o) => answer.option.test(o)) : answer;
  };
  const months = ["", "January", "February", "Jan", "01", "1", "11", "12"];
  const days = ["", "1", "5", "15", "05", "25"];
  assert.deepEqual(pick({ ...field("select", "Month"), haystack: "month | bday-month" }, months), ["January", "Jan", "01", "1"]);
  assert.deepEqual(pick({ ...field("select", "Day"), haystack: "day | bday-day" }, days), ["15"]);
  assert.deepEqual(pick(field("select", "Birth year"), ["1989", "1990", "19900"]), ["1990"]);
  assert.deepEqual(plan(field("text", "Birthday month"), testProfile).answer, { kind: "text", text: "01", pick: undefined });
  assert.deepEqual(plan(field("text", "Day of birth"), testProfile).answer, { kind: "text", text: "15", pick: undefined });
});

test("a birthday asked in parts gets each part; the country of residence is the United States", () => {
  const pick = (f: FieldInfo, options: string[]) => {
    const { answer } = plan(f, testProfile);
    return answer?.kind === "choice" ? options.filter((o) => answer.option.test(o)) : answer;
  };
  const months = ["Month", "January", "February", "March"];
  assert.deepEqual(pick(field("select", "Month", "Date of birth"), months), ["January"]);
  assert.deepEqual(pick(field("select", "Month", "Date of birth"), ["MM", "01", "02"]), ["01"]);
  assert.deepEqual(pick(field("select", "Birth month"), ["Jan", "Feb"]), ["Jan"]);
  assert.deepEqual(pick(field("select", "Day", "Date of birth"), ["Day", "1", "5", "15", "25"]), ["15"]);
  assert.deepEqual(plan(field("text", "Year", "Date of birth", "number"), testProfile).answer, { kind: "text", text: "1990", pick: undefined });
  assert.deepEqual(plan(field("text", "MM", "Date of birth"), testProfile).answer, { kind: "text", text: "01", pick: undefined });
  assert.deepEqual(plan(field("text", "DD", "Date of birth"), testProfile).answer, { kind: "text", text: "15", pick: undefined });
  const countries = ["Country/Region of residence", "United States", "US Minor Out Island", "Virgin Islands US", "United Kingdom"];
  assert.deepEqual(pick(field("select", "Country/Region of residence"), countries), ["United States"]);
  assert.deepEqual(pick(field("select", "Country"), ["Canada", "USA", "United States of America"]), ["USA", "United States of America"]);
  // Sephora's marketing "country and language" is a language question.
  assert.equal(classify(field("radio", "US - English", "Marketing Language Select country and language for updates."))?.id, "preferredLanguage");
  // The security question and its answer are the user's own.
  assert.equal(plan(field("select", "Select one security question"), testProfile).answer, null);
  assert.equal(plan(field("text", "Security answer"), testProfile).answer, null);
});

/** Address suggestions as lookups show them: Capital One's Google lookup gives street, then "City, ST, USA", no ZIP. */
const ADDRESS_CASES: Array<{ street: string; city: string; state: string; zip?: string; suggestions: string[]; pick: string | null }> = [
  {
    street: "1 Main St", city: "Seattle", state: "WA",
    suggestions: ["1 Main St Portland, OR, USA", "1 Main Ave Seattle, WA, USA", "1 Main St Seattle, WA, USA"],
    pick: "1 Main St Seattle, WA, USA",
  },
  {
    street: "1680 Capital One Dr", city: "McLean", state: "VA",
    suggestions: ["1680 Capital One Dr N McLean, VA, USA", "1680 Capital One Drive South McLean, VA, USA", "1680 Capital One Drive Tysons, VA, USA"],
    pick: "1680 Capital One Dr N McLean, VA, USA",
  },
  { street: "22 Oak Street", city: "Austin", state: "TX", suggestions: ["22 Oak St Austin, TX, USA"], pick: "22 Oak St Austin, TX, USA" },
  { street: "5 W Elm Rd", city: "Denver", state: "CO", suggestions: ["5 West Elm Road Denver, CO, USA"], pick: "5 West Elm Road Denver, CO, USA" },
  // A full address pasted into the street field still types and matches only the street.
  { street: "1 Main St, Seattle, WA 98101, USA", city: "Seattle", state: "WA", suggestions: ["1 Main St Seattle, WA, USA"], pick: "1 Main St Seattle, WA, USA" },
  // Same city, different street: never picked.
  { street: "1 Main St", city: "Seattle", state: "WA", suggestions: ["1 Main Ave Seattle, WA, USA", "10 Main St Seattle, WA, USA"], pick: null },
  // Wells Fargo (observed live): the same street and town name in other states comes first.
  {
    street: "12 Oak Ct", city: "Springfield", state: "IL", zip: "62701",
    suggestions: ["12 Oak Ct, Springfield, NV 89101", "12 Oak Ct, Springfield, MO 65801", "12 Oak Ct, Springfield, IL 62701", "12 Oak Ct, Springfield, OR 97477"],
    pick: "12 Oak Ct, Springfield, IL 62701",
  },
  // Only another state's town of that name: never picked.
  { street: "12 Oak Ct", city: "Springfield", state: "IL", suggestions: ["12 Oak Ct, Springfield, Missouri"], pick: null },
  // A "Ct" in the street isn't Connecticut, and a name holding another ("West Virginia") is ours.
  { street: "3 Elm CT", city: "Wheeling", state: "WV", suggestions: ["3 Elm CT Wheeling, West Virginia, USA"], pick: "3 Elm CT Wheeling, West Virginia, USA" },
  // No state shown: still picked when street and city match.
  { street: "1 Main St", city: "Seattle", state: "WA", suggestions: ["1 Main St Seattle"], pick: "1 Main St Seattle" },
];

for (const { street, city, state, zip = "98101", suggestions, pick } of ADDRESS_CASES) {
  test(`address "${street}" in ${city}, ${state} picks ${pick ? `"${pick}"` : "nothing"}`, () => {
    const { answer } = plan(field("text", "Residential address"), { ...testProfile, addressLine1: street, city, state, zip });
    assert.equal(answer?.kind, "text");
    if (answer?.kind !== "text") return;
    assert.equal(answer.text, street.split(",")[0]);
    const chosen = (answer.pick ?? []).map((re) => suggestions.find((s) => re.test(s))).find(Boolean) ?? null;
    assert.equal(chosen, pick);
  });
}

const RESULTS_WORDING: Array<[string, boolean]> = [
  ["Congratulations! You're pre-approved for these cards", true],
  ["You’re approved for the Quicksilver card", true],
  ["You are prequalified", true],
  ["Your offers are ready", true],
  ["Choose your card", true],
  ["Discover is part of Capital One. If you're approved, you'll manage your account using the Capital One website", false],
  ["See if you’re pre-approved", false],
  ["See if you'll be approved for card offers in as little as 90 seconds", false],
  ["Accept your card, knowing you'll be approved", false],
];

for (const [text, expected] of RESULTS_WORDING) {
  test(`results page wording: ${JSON.stringify(text)} -> ${expected}`, () => {
    assert.equal(DEFAULT_RESULTS_PAGE.test(text), expected);
  });
}

test("a phone number split into boxes gets its parts; codes, loan amount and purpose wait for the user", () => {
  const answer = (label: string) => plan(field("text", label, "Primary Phone Number"), testProfile).answer;
  assert.deepEqual(answer("Primary Phone Number area code"), { kind: "text", text: "206", pick: undefined });
  assert.deepEqual(answer("Primary Phone Number first 3 digits"), { kind: "text", text: "555", pick: undefined });
  assert.deepEqual(answer("Primary Phone Number last 4 digits"), { kind: "text", text: "0100", pick: undefined });
  // Never the saved account password typed into a code box.
  const withPassword = { ...testProfile, accountPassword: "correct horse battery" };
  assert.equal(plan(field("text", "passcode input digit 1"), withPassword).answer, null);
  assert.equal(plan(field("text", "Loan amount"), testProfile).answer, null);
  assert.equal(plan(field("select", "Loan purpose"), testProfile).answer, null);
});

test('a combined "City & State" box gets "City, ST"', () => {
  assert.deepEqual(plan(field("text", "City & State"), testProfile).answer, { kind: "text", text: "Seattle, WA", pick: undefined });
});

test("middle name: initial for MI, full name for Middle name, and 'No middle name' only when blank", () => {
  const withMiddle = { ...testProfile, middleName: "Rae" };
  assert.deepEqual(plan(field("text", "MI"), withMiddle).answer, { kind: "text", text: "R", pick: undefined });
  assert.deepEqual(plan(field("text", "Middle name"), withMiddle).answer, { kind: "text", text: "Rae", pick: undefined });
  assert.deepEqual(plan(field("checkbox", "No middle name"), withMiddle).answer, { kind: "leave" });
  assert.deepEqual(plan(field("checkbox", "No middle name"), testProfile).answer, { kind: "check" });
  assert.deepEqual(plan(field("text", "Middle name"), testProfile).answer, { kind: "leave" });
});

test("permission to pull a credit report is never ticked for the user (Citi, Wells Fargo)", () => {
  assert.equal(plan(field("checkbox", "I authorize Citi to obtain a credit report on me"), testProfile).answer, null);
  assert.equal(plan(field("checkbox", "I authorize Wells Fargo Bank, N.A. to conduct a \"soft pull\" of my credit report"), testProfile).answer, null);
});

test("tenure options read as year ranges", () => {
  assert.deepEqual(tenureRange("Less than 1 year"), [0, 1]);
  assert.deepEqual(tenureRange("1-2 years"), [1, 2]);
  assert.deepEqual(tenureRange("2 to 5 years"), [2, 5]);
  assert.deepEqual(tenureRange("5+ years"), [5, Infinity]);
  assert.deepEqual(tenureRange("More than 10 years"), [10, Infinity]);
  assert.deepEqual(tenureRange("6 months - 1 year"), [0.5, 1]);
  assert.deepEqual(tenureRange("Under 6 months"), [0, 0.5]);
  assert.equal(tenureRange("Employed"), null);
});

const CARVANA_TENURE = ["Less than 1 year", "1-2 years", "2-5 years", "5+ years"];
for (const [employmentLength, pick] of [["under-1", "Less than 1 year"], ["1-2", "1-2 years"], ["2-5", "2-5 years"], ["5-plus", "5+ years"]] as const) {
  test(`time with employer ${employmentLength} picks "${pick}" (and the matching range on other sites)`, () => {
    const { answer } = plan(field("radio", "", "How long have you been with your current employer?"), { ...testProfile, employmentLength });
    assert.equal(answer?.kind, "choice");
    if (answer?.kind !== "choice") return;
    assert.deepEqual(CARVANA_TENURE.filter((o) => answer.option.test(o)), [pick]);
  });
}

test("time with employer maps onto other sites' ranges and is left to the user when unset", () => {
  const other = ["0-6 months", "6 months - 1 year", "1-3 years", "3-5 years", "More than 5 years"];
  const pick = (employmentLength: typeof testProfile.employmentLength) => {
    const { answer } = plan(field("select", "Time at current job"), { ...testProfile, employmentLength });
    return answer?.kind === "choice" ? other.filter((o) => answer.option.test(o)) : answer;
  };
  assert.deepEqual(pick("under-1"), ["6 months - 1 year"]);
  assert.deepEqual(pick("2-5"), ["3-5 years"]);
  assert.deepEqual(pick("5-plus"), ["More than 5 years"]);
  assert.equal(pick(""), null);
});

test("phone type, net income and benefit income answer from the profile, or wait for the user when unset", () => {
  const radio = field("radio", "", "Primary Phone type");
  const choose = (p: Partial<typeof testProfile>, options: string[]) => {
    const { answer } = plan(radio, { ...testProfile, ...p });
    return answer?.kind === "choice" ? options.filter((o) => answer.option.test(o)) : answer;
  };
  assert.deepEqual(choose({ phoneType: "mobile" }, ["Home", "Cell", "Business"]), ["Cell"]);
  assert.deepEqual(choose({ phoneType: "work" }, ["Home", "Cell", "Business"]), ["Business"]);
  assert.deepEqual(choose({ phoneType: "home" }, ["Mobile", "Home", "Work"]), ["Home"]);
  assert.equal(choose({ phoneType: "" }, ["Home", "Cell"]), null);
  assert.deepEqual(plan(field("text", "Annual Net Income"), testProfile).answer, { kind: "text", text: "64000", pick: undefined });
  assert.deepEqual(plan(field("text", "Monthly net income"), testProfile).answer, { kind: "text", text: "5333", pick: undefined });
  assert.equal(plan(field("text", "Annual Net Income"), { ...testProfile, netAnnualIncome: null }).answer, null);
  const benefit = field("radio", "", "Does your income come from sources such as disability, retirement or Social Security?");
  const { answer } = plan(benefit, testProfile);
  assert.ok(answer?.kind === "choice" && answer.option.test("No") && !answer.option.test("Yes"));
  assert.equal(plan(benefit, { ...testProfile, benefitIncome: "" }).answer, null);
});

test("income is typed yearly where a site asks yearly, and divided by 12, to whole dollars, where it asks monthly", () => {
  const typed = (label: string, annualIncome = testProfile.annualIncome) => plan(field("text", label), { ...testProfile, annualIncome }).answer;
  for (const label of ["Total annual income", "Yearly salary", "Annual household income", "Income"]) {
    assert.deepEqual(typed(label), { kind: "text", text: "85000", pick: undefined }, label);
  }
  for (const label of ["Monthly income", "Gross monthly income", "Monthly household income", "Total income (monthly)", "Income per month"]) {
    assert.deepEqual(typed(label), { kind: "text", text: "7083", pick: undefined }, label);
  }
  assert.deepEqual(typed("Monthly income", 50000), { kind: "text", text: "4167", pick: undefined });
  // The editor's period is how it was entered, not how sites are answered.
  assert.deepEqual(plan(field("text", "Annual income"), { ...testProfile, incomePeriod: "monthly" }).answer, { kind: "text", text: "85000", pick: undefined });
});

test("a name suffix picks the site's own spelling of it, types it into a box, and leaves the box empty without one", () => {
  const pick = (nameSuffix: typeof testProfile.nameSuffix, options: string[]) => {
    const { question, answer } = plan(field("select", "Suffix (optional)"), { ...testProfile, nameSuffix });
    assert.equal(question, "suffix");
    return answer?.kind === "choice" ? options.filter((o) => answer.option.test(o)) : answer;
  };
  const roman = ["None", "I", "II", "III", "IV", "V", "VI"];
  assert.deepEqual(pick("jr", ["", "JR", "SR", "II", "III"]), ["JR"]);
  assert.deepEqual(pick("jr", ["Jr", "Sr"]), ["Jr"]);
  assert.deepEqual(pick("jr", ["Jr.", "Sr."]), ["Jr."]);
  assert.deepEqual(pick("jr", ["Junior", "Senior"]), ["Junior"]);
  assert.deepEqual(pick("sr", ["Jr.", "Sr."]), ["Sr."]);
  assert.deepEqual(pick("ii", roman), ["II"]);
  assert.deepEqual(pick("iii", roman), ["III"]);
  assert.deepEqual(pick("iv", roman), ["IV"]);
  assert.deepEqual(pick("v", roman), ["V"]);
  assert.deepEqual(pick("ii", ["1st", "2nd", "3rd"]), ["2nd"]);
  assert.deepEqual(pick("", roman), { kind: "leave" });
  const box = (nameSuffix: typeof testProfile.nameSuffix) => plan({ ...field("text", "Suffix"), haystack: "suffix | namesuffix" }, { ...testProfile, nameSuffix }).answer;
  assert.deepEqual(box("jr"), { kind: "text", text: "Jr", pick: undefined });
  assert.deepEqual(box("iii"), { kind: "text", text: "III", pick: undefined });
  assert.deepEqual(box(""), { kind: "leave" });
  // Never part of the first or last name.
  const named = { ...testProfile, nameSuffix: "jr" as const };
  assert.deepEqual(plan(field("text", "First name"), named).answer, { kind: "text", text: "Zelinda", pick: undefined });
  assert.deepEqual(plan(field("text", "Last name"), named).answer, { kind: "text", text: "Quarrington", pick: undefined });
});

test("credit repair and consent to calls and texts are recognised but always left to the user", () => {
  assert.equal(plan(field("radio", "", "Have you used credit repair services before?"), testProfile).answer, null);
  assert.equal(plan(field("checkbox", "I agree to the Consent to be Contacted by Telephone, Text, Email, or Postal Mail."), testProfile).answer, null);
  assert.equal(plan(field("checkbox", "I've read and agree to the above."), testProfile).answer, null);
  assert.equal(plan(field("checkbox", "I read, understand, and consent to: the Electronic Communications Agreement, Terms of Use, Consent to Receive Calls & SMS Messages, Avant's Privacy Notice, and WebBank's Privacy Notice."), testProfile).answer, null);
  // Working doesn't rule out studying, so only a student employment status answers this.
  assert.equal(plan(field("radio", "", "Are you a student? *"), { ...testProfile, employmentStatus: "employed" }).answer, null);
});

test("new profile answers and answers saved from sites fill what the profile used to leave", () => {
  const p: typeof testProfile = { ...testProfile, jobCategory: "Engineer", balanceTransfer: "no", cardPreference: "cash-back", agreeToTerms: "yes" };
  const pick = (f: FieldInfo, options: string[], profile = p) => {
    const answer = plan(f, profile).answer;
    return answer?.kind === "choice" ? options.filter((o) => answer.option.test(o)) : answer;
  };
  assert.deepEqual(pick(field("select", "Occupation"), ["Accountant", "Engineer", "Other"]), ["Engineer"]);
  assert.deepEqual(pick(field("radio", "", "Would you like to transfer a balance?"), ["Yes", "No"]), ["No"]);
  assert.deepEqual(pick(field("select", "What kind of card are you interested in? *"), ["Cash back", "Travel / Premium"]), ["Cash back"]);
  assert.deepEqual(plan(field("checkbox", "I agree to the Terms and Conditions"), p).answer, { kind: "check" });
  const saved = { ...testProfile, savedAnswers: [{ question: "gender", answer: "Prefer not to say" }] };
  assert.deepEqual(pick(field("select", "Gender *"), ["Female", "Male", "Prefer not to say"], saved), ["Prefer not to say"]);
});

test("a username is the profile's, else the user's; a box that takes only an email gets the email", () => {
  const f = field("text", "Create a username");
  assert.equal(plan(f, testProfile).answer, null);
  assert.deepEqual(plan(f, { ...testProfile, username: "zquarrington" }).answer, { kind: "text", text: "zquarrington", pick: undefined });
  assert.deepEqual(plan(field("text", "Username", "", "email"), { ...testProfile, username: "zquarrington" }).answer, { kind: "text", text: testProfile.email, pick: undefined });
});

test("page shapes and hand-offs never hold the username", () => {
  const redact = redactor({ ...testProfile, username: "zquarrington" });
  assert.equal(redact('Sorry, "ZQuarrington" is taken'), 'Sorry, "<username>" is taken');
});

test("a balance transfer is the user's choice for each application (U.S. Bank)", () => {
  assert.equal(plan(field("radio", "Yes", "Would you like to transfer a balance?"), testProfile).answer, null);
});

test("an age affirmation is ticked only when the date of birth reaches the oldest age it names (Ashley)", () => {
  const affirm = field("checkbox", "I affirm I am 13 years of age or older. CA Residents: I affirm I am 18 years of age or older.");
  assert.deepEqual(plan(affirm, testProfile), { question: "ageAffirmation", answer: { kind: "check" } });
  assert.equal(plan(affirm, { ...testProfile, dateOfBirth: `${new Date().getFullYear() - 15}-01-01` }).answer, null);
  assert.equal(ageOn("1990-06-15", new Date(2026, 5, 14)), 35);
  assert.equal(ageOn("1990-06-15", new Date(2026, 5, 15)), 36);
});

test("Regions' attestation and income confirmation follow the profile, as do its phone and student checkboxes", () => {
  const official = field("checkbox", "I am not a current or former foreign political official, or an associate or family member of one.");
  assert.equal(plan(official, testProfile).answer, null);
  assert.deepEqual(plan(official, { ...testProfile, politicallyExposed: "no" }).answer, { kind: "check" });
  assert.deepEqual(plan(official, { ...testProfile, politicallyExposed: "yes" }).answer, { kind: "leave" });
  // Confirmed only when the figure shown is the profile's income.
  assert.deepEqual(plan(field("checkbox", "Confirm Income: $ 85,000.00"), testProfile).answer, { kind: "check" });
  assert.equal(plan(field("checkbox", "Confirm Income: $ 0.00"), testProfile).answer, null);
  const notMobile = field("checkbox", "This is not a mobile phone number");
  assert.deepEqual(plan(notMobile, { ...testProfile, phoneType: "mobile" }).answer, { kind: "leave" });
  assert.deepEqual(plan(notMobile, { ...testProfile, phoneType: "home" }).answer, { kind: "check" });
  assert.deepEqual(plan(notMobile, { ...testProfile, phoneType: "work" }).answer, { kind: "check" });
  assert.equal(plan(notMobile, { ...testProfile, phoneType: "" }).answer, null);
  const student = field("checkbox", "I am a student");
  assert.deepEqual(plan(student, { ...testProfile, employmentStatus: "student" }).answer, { kind: "check" });
  assert.equal(plan(student, testProfile).answer, null);
});

test("page shapes and hand-offs never hold the income, even with thousands separators (Regions)", () => {
  const redact = redactor(testProfile);
  assert.equal(redact("Confirm Income: $ 85,000.00"), "Confirm Income: $ <annualIncome>.00");
  assert.equal(redact("Income 85000"), "Income <annualIncome>");
  assert.equal(redact("Payment $1,800"), "Payment $<monthlyHousingPayment>");
});

test("logs never hold the date of birth, SSN, phone or address as a site writes them back", () => {
  const redact = redactor(testProfile);
  // testProfile: born 1990-01-15, SSN 123456789, phone 2065550100, 1 Main St, test@example.com.
  for (const said of ["Date of Birth (01-15-1990)", "01/15/1990", "1/15/90", "15.01.1990", "1990/01/15", "01151990", "January 15, 1990", "15th January 1990", "Jan. 15 1990"]) {
    assert.equal(redact(said).includes("<dateOfBirth>"), true, said);
    assert.doesNotMatch(redact(said), /1990|\b15\b|january/i, said);
  }
  assert.equal(redact("Born in January 1990"), "Born in <dateOfBirth>");
  assert.equal(redact("Birthday Jan 15"), "Birthday <dateOfBirth>");
  assert.equal(redact("Month 01, Year 1990"), "Month 01, Year <dateOfBirth>");
  assert.equal(redact("SSN 123-45-6789"), "SSN <ssn>");
  assert.equal(redact("SSN ending in 6789"), "SSN ending in <ssn>");
  assert.equal(redact("Call (206) 555-0100 or +1 206.555.0100"), "Call <phone> or <phone>");
  assert.equal(redact("1  MAIN STREET is not a valid address"), "<addressLine1> STREET is not a valid address");
  assert.equal(redact("Sent to someone@else.com"), "Sent to <email>");
  // What isn't the profile's stays: other dates, numbers and the site's own wording.
  assert.equal(redact("Offer ends 03/31/2027. Step 2 of 5"), "Offer ends 03/31/2027. Step 2 of 5");
});

test("a site message holding profile values is logged redacted, a date's parts listed alone too (Credit One)", () => {
  const line = siteSays(testProfile, {
    invalid: ["Email Address (test@example.com)", "Month Field", "January", "15", "1990"],
    errors: ["Date of Birth (01-15-1990)*", "Please provide a valid Mailing Street Address: 1 Main St", "Zelinda Quarrington, we couldn't verify 123-45-6789"],
  });
  assert.deepEqual(JSON.parse(line), {
    invalid: ["Email Address (<email>)", "Month Field", "<dateOfBirth>", "<dateOfBirth>", "<dateOfBirth>"],
    errors: ["Date of Birth (<dateOfBirth>)*", "Please provide a valid Mailing Street Address: <addressLine1>", "<firstName> <lastName>, we couldn't verify <ssn>"],
  });
  for (const value of ["test@example.com", "1990", "January", "Zelinda", "123-45-6789", "1 Main St"]) assert.ok(!line.includes(value), value);
  assert.equal(siteSays(testProfile, "unavailable (no answer in 5 s)"), JSON.stringify("unavailable (no answer in 5 s)"));
});

test("a sign-up fills the boxes under a Mailing Address heading as its address, not a second one (Delta, Choice Hotels)", () => {
  const under = (control: Control, label: string) => field(control, label, "Mailing Address");
  assert.equal(planSignUp(under("text", "Address Line 1"), testProfile).question, "addressLine1");
  assert.equal(planSignUp(under("text", "City"), testProfile).question, "city");
  assert.equal(planSignUp(under("text", "Postal Code"), testProfile).question, "zip");
  assert.equal(planSignUp(under("select", "State/Province"), testProfile).question, "state");
  // A box that names itself a mailing address, and a prequalification's, are still left.
  assert.equal(planSignUp(field("text", "Mailing address"), testProfile).question, "mailingAddress");
  assert.equal(planSignUp(field("checkbox", "My mailing address is different", "Mailing Address"), testProfile).question, "mailingAddress");
  assert.equal(plan(under("text", "Address Line 1"), testProfile).question, "mailingAddress");
});

test("a sign-up unticks optional marketing boxes, and keeps required, bundled and other boxes", () => {
  const optional = (label: string) => ({ ...field("checkbox", label), required: false });
  const required = (label: string) => ({ ...field("checkbox", label), required: true });
  // Optional marketing, as the sites word it.
  for (const label of [
    "Sign up for emails & get 10% off today!",
    "receive all of our marketing emails",
    "Get updates on the latest products, trends, and events",
    "Sign up to receive exclusive offers + promotions",
    "Sign me up for promotional emails",
    "Sign up for emails to receive a special offer",
    "Yes, I would like to receive O'Reilly specific email offers and special promotions",
    "Email me KAYAK's favorite deals",
    "Yes, I would like to receive updates and special promotions via email",
    "Join our e-mail list for 25% off your order",
    "Add me to the email list.",
    "Please add me to the TEVA (US) email list. Be the first to know about new products and innovations. TEVA (US) does not share or sell personal information. Privacy Policy",
    "Add me to the PUMA mailing list",
    "Sign Me Up For Promotional Emails. Checking this box adds you to our mailing list, so you don't miss out on sales, special events and promotions throughout the year.",
    "I want to receive special email updates and coupons from Skechers",
    "I'd like to join Grandin Road's E-List for exclusive offers and product previews.",
    "Sign me up to receive emails.",
    "Yes, I would like to receive Bose emails and communications",
    "By checking this box, I consent to receiving marketing and promotional emails from Carnival. I may unsubscribe at any time. I understand that my personal information will be processed in accordance with the Carnival Privacy Notice .",
    "Subscribe to our newsletter",
    "Send me offers from our partners by email",
    "Sign up for marketing text messages",
    "I want personalized marketing from Logitech",
  ]) assert.deepEqual(planSignUp(optional(label), testProfile), { question: "marketingConsent", answer: uncheck() }, label);
  // Required boxes: terms are ticked, and a marketing box the site requires keeps what plan gives.
  assert.deepEqual(planSignUp(required("I agree to the Terms and Conditions"), testProfile), { question: "termsAgreement", answer: check() });
  // Terms are ticked whether the site marks them required or not, privacy policies and user
  // agreements included; a marketing box that mentions the privacy policy is still marketing.
  for (const label of ["I have read and agreed to the Program Terms. Read our Privacy Notice to learn more about our information practices and your rights.", "I agree to the Terms and Conditions", "I accept the Privacy Policy", "I have read and agree to the User Agreement", "I agree to the Program Rules & Regulations", "Yes, I accept the Terms of Use and the Privacy Notice", "I agree to the Bose Privacy Policy & Terms of Use."]) {
    assert.deepEqual(planSignUp(optional(label), testProfile), { question: "termsAgreement", answer: check() }, label);
  }
  assert.deepEqual(planSignUp(optional("I would like to receive updates on the latest products and promotions via email or other channels. See Privacy Policy"), testProfile), { question: "marketingConsent", answer: uncheck() });
  assert.deepEqual(planSignUp(required("Yes, send me Staples promotional emails"), testProfile), { question: null, answer: null, kept: "required" });
  // A box bundling terms with marketing is never unticked, required or not; one the site requires
  // is ticked, and says so, on a sign-up as on a prequalification (First Progress').
  const bundled = "I agree to the Rewards Terms and Conditions and to receive marketing emails";
  assert.deepEqual(planSignUp(required(bundled), testProfile), { question: "termsAgreement", answer: check(), bundled: true });
  const firstProgress = required("I certify that I am a U.S. resident over the age of 18 and agree to the First Progress Digital Privacy Policy I agree to receive periodic marketing and account notification messages from First Progress. Message frequency will vary. SMS Message and data rates may apply - reply STOP to cancel or HELP for help. Terms & Conditions. *");
  assert.deepEqual(plan(firstProgress, testProfile), { question: "termsAgreement", answer: check(), bundled: true });
  assert.deepEqual(plan(optional(firstProgress.label), testProfile).answer?.kind === "check", false);
  assert.equal(planSignUp(optional(bundled), testProfile).kept, "unsure");
  assert.equal(planSignUp(optional("Sign me up for text alerts. I agree to the Terms of Use"), testProfile).kept, "unsure");
  assert.equal(planSignUp(optional("I am 18 or older and want to receive promotional emails"), testProfile).kept, "unsure");
  // Optional boxes that aren't marketing are left as they are.
  for (const label of ["Keep me signed in", "Join the REVOLVE Loyalty Program", "Subscribe to email notifications", "Flight updates by text", "Billing and Shipping Addresses are the same.", "Sign up for Michaels Rewards"]) {
    assert.deepEqual(planSignUp(optional(label), testProfile), plan(optional(label), testProfile), label);
  }
  // Questions recognised as something else keep their own answer.
  const paperless = optional("Sign up for eStatements");
  assert.deepEqual(planSignUp(paperless, testProfile), plan(paperless, testProfile));
});

test("the US by the names country lists give it: \"United States of America (the)\", and \"United States\" in a list of calling codes (MGM)", () => {
  const country = plan(field("select", "Country"), testProfile).answer;
  assert.ok(country?.kind === "choice" && country.option.test("United States of America (the)"));
  assert.ok(country?.kind === "choice" && !country.option.test("United States Minor Outlying Islands (the)"));
  const code = plan(field("select", "Country code"), testProfile).answer;
  assert.ok(code?.kind === "choice" && code.option.test("United States") && code.option.test("+1") && !code.option.test("Canada") && !code.option.test("United Kingdom"));
});

test("quote questions answer from the Driver, Vehicle, Pet, Home and Health fields, and wait for the user while unset", () => {
  const unset = plan(field("text", "Driver's license number"), testProfile);
  assert.equal(unset.question, "driversLicenseNumber");
  assert.equal(unset.answer, null);
  const p = { ...testProfile, driversLicenseNumber: "X1234567", driversLicenseState: "NV", driversLicenseExpires: "2030-05-06", vehicleYear: 2019, vehicleMake: "Toyota", petSpecies: "cat" as const };
  assert.deepEqual(plan(field("text", "Driver's license number"), p).answer, { kind: "text", text: "X1234567", pick: undefined });
  assert.equal(plan(field("select", "License state"), p).question, "driversLicenseState");
  assert.equal(plan(field("select", "State"), p).question, "state");
  assert.deepEqual(plan(field("text", "License expiration date"), p).answer, { kind: "text", text: "05/06/2030", pick: undefined });
  assert.deepEqual(plan(field("text", "Vehicle year"), p).answer, { kind: "text", text: "2019", pick: undefined });
  assert.equal(plan(field("radio", "Cat", "Dog or cat?"), p).answer?.kind, "choice");
  assert.equal(plan(field("select", "Make"), testProfile).answer, null);
});

test("a breed is picked from a list as the profile names it, then without its 'mix', then as a mixed breed of the pet's size; a purebred never as a mix", () => {
  const best = (ranks: Matcher[], options: string[]) => ranks.map((r) => options.find((o) => r.test(o))).find(Boolean);
  const mix = breedRanking("Labrador Retriever mix", "medium");
  const sized = ["Mixed Breed (Less than 10 lbs)", "Mixed Breed (10 - 20 lbs)", "Mixed Breed (20 - 55 lbs)", "Mixed Breed (56 - 90 lbs)", "Mixed Breed (90 lbs +)"];
  assert.equal(best(mix, ["Golden Retriever", "Labrador Retriever", "Labrador Retriever Mix", ...sized]), "Labrador Retriever Mix");
  assert.equal(best(mix, ["Golden Retriever", "Labrador Retriever", ...sized]), "Labrador Retriever");
  assert.equal(best(mix, ["Labrador Retriever (Yellow)", ...sized]), "Labrador Retriever (Yellow)");
  assert.equal(best(mix, ["Labrador Mix", ...sized]), "Labrador Mix");
  assert.equal(best(mix, ["Golden Retriever", ...sized]), "Mixed Breed (20 - 55 lbs)");
  assert.equal(best(breedRanking("Labrador Retriever mix", "large"), ["Golden Retriever", ...sized]), "Mixed Breed (56 - 90 lbs)");
  assert.equal(best(breedRanking("Labrador Retriever mix", "small"), ["Mixed Breed - Medium", "Mixed Breed - Small"]), "Mixed Breed - Small");
  assert.equal(best(breedRanking("Labrador Retriever mix", ""), ["Golden Retriever", "Mixed Breed", "Other"]), "Mixed Breed");
  assert.equal(best(mix, ["Golden Retriever", "Breed not listed"]), "Breed not listed");
  const pure = breedRanking("Beagle", "medium");
  assert.equal(best(pure, ["Beagle Mix", "Beagle", ...sized]), "Beagle");
  assert.equal(best(pure, ["Beagle Mix", ...sized, "Other"]), "Other");
  assert.equal(best(breedRanking("Mixed", "medium"), ["Golden Retriever", ...sized]), "Mixed Breed (20 - 55 lbs)");
  // A breed list answers with its best option; a breed lookup is asked for the breed without its "mix" first.
  const p = { ...testProfile, petBreed: "Labrador Retriever mix", petSize: "medium" as const };
  const listed = plan(field("select", "Breed"), p).answer;
  assert.ok(listed?.kind === "choice" && listed.then?.length);
  const lookup = plan({ ...field("text", "Breed"), combobox: true }, p).answer;
  assert.ok(lookup?.kind === "text" && lookup.text === "Labrador Retriever" && lookup.also?.[0] === "Labrador Retriever mix" && lookup.pick?.length);
  assert.deepEqual(plan(field("text", "Breed"), p).answer, { kind: "text", text: "Labrador Retriever mix", pick: undefined });
});

test("a question asked of the pet by its name reads as asked of the pet (ASPCA's \"How old is Max?\"), and logs never hold the name", () => {
  const p = { ...testProfile, petName: "Max", petAge: 3, petSpecies: "dog" as const, petSex: "male" as const };
  assert.equal(plan(field("select", "How old is Max? *", "Basic Pet Info"), p).question, "petAge");
  assert.equal(plan(field("radio", "Dog", "Basic Pet Info | petspecies"), p).question, "petSpecies");
  assert.equal(plan(field("radio", "Male", "Gender Male Female | petdata.sex"), p).question, "petSex");
  assert.equal(plan(field("radio", "Yes", "Do you have a cat or dog at home?"), p).answer?.kind, "choice");
  assert.equal(plan(field("radio", "Yes", "Do you have a cat or dog at home?"), testProfile).answer, null);
  assert.equal(redactor(p)("What breed is Max? Maximum 3 words, MAX's toy"), "What breed is <petName>? Maximum 3 words, <petName>'s toy");
});

test("a street box the site requires that names itself the mailing address gets the home street (Credit One); others are left", () => {
  const required = { ...field("text", "Mailing Address* Mailing Address"), required: true };
  const street = plan(required, testProfile).answer;
  assert.ok(street?.kind === "text" && street.text === "1 Main St" && street.pick?.length);
  assert.deepEqual(plan(field("text", "Mailing address"), testProfile).answer, { kind: "leave" });
  assert.deepEqual(plan({ ...field("checkbox", "My mailing address is different"), required: true }, testProfile).answer, { kind: "leave" });
});

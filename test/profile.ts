import type { Profile } from "../src/shared/types";

/** A fictional applicant used by every test. */
export const testProfile: Profile = {
  firstName: "Zelinda",
  middleName: "",
  lastName: "Quarrington",
  dateOfBirth: "1990-01-15",
  ssn: "123456789",
  email: "test@example.com",
  phone: "2065550100",
  addressLine1: "1 Main St",
  addressLine2: "Apt 2",
  city: "Seattle",
  state: "WA",
  zip: "98101",
  annualIncome: 85000,
  monthlyHousingPayment: 1800,
  housingStatus: "rent",
  employmentStatus: "employed",
  occupation: "Software Engineer",
  employmentLength: "2-5",
  education: "bachelors",
  bankAccounts: "checking-and-savings",
  cashAdvance: "no",
  usCitizen: "yes",
  otherCitizenship: "no",
  preferredLanguage: "english",
};

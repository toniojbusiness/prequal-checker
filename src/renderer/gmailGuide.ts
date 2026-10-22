import type { GmailGuideLink } from "../shared/gmailClient";
import type { GmailStatus } from "../shared/types";

/**
 * The Gmail setup guide's content and its moves, kept apart from the card that shows it
 * (gmail.ts) so they can be tested. docs/gmail-codes.md says the same, step for step.
 */

export type GuideStepId = "welcome" | "project" | "gmailApi" | "consentScreen" | "testUsers" | "scopes" | "newClient" | "client" | "connect" | "done";

export interface GuideStep {
  id: GuideStepId;
  title: string;
  intro: string;
  /** The Google page the step happens on, opened in the browser. */
  link?: { name: GmailGuideLink; label: string };
  /** What the user sees there and what to click, in order. */
  todo: string[];
  /** A reassurance or a way out, under the steps. */
  tip?: string;
}

export const GUIDE_STEPS: readonly GuideStep[] = [
  {
    id: "welcome",
    title: "Let OneProfile read your sign-up codes",
    intro: "Many sites email a code to finish a sign-up. Once Gmail is connected, OneProfile finds the code in your inbox and types it in for you.",
    todo: [
      "It takes about 10 minutes, once, and costs nothing.",
      "You make one Google Cloud app of your own, so no other company's app ever gets into your mail.",
      "One app serves all your profiles: you add each profile's Gmail to it as a test user, then each profile connects its own Gmail.",
      "Sign in to Google Cloud with one Google account, and keep using it for every step here.",
      "OneProfile can only read mail. It can't send, change or delete anything.",
    ],
  },
  {
    id: "project",
    title: "Create a Google Cloud project",
    intro: "A project is a free space in Google Cloud that holds your app.",
    link: { name: "newProject", label: "Open Create a project" },
    todo: [
      "Sign in with one Google account, your own Gmail say. If Google asks, agree to its terms of service.",
      "For Project name, type OneProfile. Leave Location as it is.",
      "Click Create, and wait a few seconds for the project to be ready.",
      "Check that the project picker at the top of the page says OneProfile.",
    ],
    tip: "You don't need billing or a free trial. If Google offers one, you can close it.",
  },
  {
    id: "gmailApi",
    title: "Turn on the Gmail API",
    intro: "This lets your app ask Gmail for messages.",
    link: { name: "gmailApi", label: "Open the Gmail API page" },
    todo: ["Check that the project picker at the top says OneProfile.", "Click Enable.", "The page then shows the API's details: it's on."],
    tip: "If the button says Manage instead of Enable, it's on already.",
  },
  {
    id: "consentScreen",
    title: "Name your app for Google's sign-in",
    intro: "Google shows this name when you sign in to connect Gmail.",
    link: { name: "consentScreen", label: "Open Google Auth Platform" },
    todo: [
      "Click Get started.",
      "App name: type OneProfile. User support email: choose your address. Click Next.",
      "Audience: choose External. Click Next.",
      "Contact information: type your address. Click Next.",
      "Tick the box to agree to Google's user data policy, then click Continue and Create.",
    ],
    tip: "If you see an overview page instead of Get started, this part is done already.",
  },
  {
    id: "testUsers",
    title: "Add each profile's Gmail as a test user",
    intro: "Your app stays in testing mode, private to you. Only the Gmail accounts added here can connect to it.",
    link: { name: "testUsers", label: "Open the Audience page" },
    todo: [
      "Leave Publishing status as Testing. Don't click Publish app.",
      "Under Test users, click Add users.",
      "Type the Gmail address of each profile that should get its codes read, and click Save.",
    ],
    tip: "Add a profile you make later here too. A Gmail that isn't on this list gets “Access blocked” when it connects.",
  },
  {
    id: "scopes",
    title: "Allow reading your mail",
    intro: "This is the one permission OneProfile asks for: read-only access to Gmail.",
    link: { name: "scopes", label: "Open the Data access page" },
    todo: [
      "Click Add or remove scopes.",
      "In the filter box, type gmail.readonly, and tick the row ending in /auth/gmail.readonly.",
      "Click Update at the bottom of the panel, then Save at the bottom of the page.",
    ],
    tip: "Tick only gmail.readonly. OneProfile never needs to send, change or delete mail.",
  },
  {
    id: "newClient",
    title: "Create the app's key",
    intro: "OneProfile signs in to Google with a client ID and a client secret, which you make now.",
    link: { name: "newClient", label: "Open the Create client page" },
    todo: ["Application type: choose Desktop app.", "Name: type OneProfile, and click Create.", "A box shows your Client ID and Client secret. Leave it open for the next step."],
    tip: "Closed it already? Open the OneProfile client on the Clients page. If its secret is hidden, click Add secret to make a new one.",
  },
  {
    id: "client",
    title: "Paste the client ID and secret",
    intro: "Copy each one with the copy button next to it on the Google Cloud page, and paste it here.",
    link: { name: "clients", label: "Open the Clients page" },
    todo: [],
    tip: "Your other profiles use the same app, so you paste these once. OneProfile keeps them encrypted on this computer and never shares them.",
  },
  {
    id: "connect",
    title: "Connect this profile's Gmail",
    intro: "Click Connect. Google's sign-in opens in your browser.",
    todo: [
      "Choose this profile's Gmail, the one you added as a test user. Not listed? Click Use another account and sign in to it.",
      "Google says “Google hasn't verified this app”. That's expected: it's your own app, in testing mode. Click Continue.",
      "Allow “View your email messages and settings”, and click Continue.",
      "When the browser says you can close the tab, come back here.",
    ],
  },
  {
    id: "done",
    title: "Gmail is connected",
    intro: "Sign-ups that email a code or link now get it read from this profile's inbox for you.",
    todo: [
      "OneProfile reads only the site's own email, from the last few minutes, and keeps none of it.",
      "It looks in Spam too, so codes filed there are found.",
      "More profiles? The Gmail codes card lists each one: click Connect by it and choose its own Gmail.",
      "Google ends a testing-mode connection 7 days after connecting. The card then says Reconnect Gmail: click it and choose the same Gmail.",
    ],
  },
];

/** What can go wrong while connecting, and what to do about it. */
export const GUIDE_TROUBLESHOOTING: ReadonlyArray<{ problem: string; fix: string; link?: { name: GmailGuideLink; label: string } }> = [
  {
    problem: "“Access blocked”, or the app “has not completed the Google verification process”",
    fix: "The Gmail you chose isn't a test user of your app. Add it on the Audience page, then Cancel here and Connect again.",
    link: { name: "testUsers", label: "Open the Audience page" },
  },
  {
    problem: "The wrong Gmail was connected",
    fix: "The card says so when a profile's Gmail isn't the address it signs up with. Click Connect another, and choose the right one, or Use another account.",
  },
  {
    problem: "“Gmail access wasn't allowed”, or reading mail isn't offered",
    fix: "Allow “View your email messages and settings” when Google asks. If it isn't offered, add the gmail.readonly scope on the Data access page, then Connect again.",
    link: { name: "scopes", label: "Open the Data access page" },
  },
  {
    problem: "“invalid_client”, or Google says the client wasn't found",
    fix: "The client ID or secret wasn't copied whole. Paste both again from the Clients page.",
    link: { name: "clients", label: "Open the Clients page" },
  },
  {
    problem: "Codes don't arrive",
    fix: "Check that the card lists this profile's own Gmail. OneProfile looks in Spam too and waits 45 seconds for each code; a YOLO run looks once more at its end for codes that came later.",
  },
  {
    problem: "It worked, then stopped about a week later",
    fix: "That's testing mode's 7-day limit. Click Reconnect Gmail.",
  },
];

export const LAST_STEP = GUIDE_STEPS.length - 1;

/** Where step `id` is in the guide. */
export function stepIndex(id: GuideStepId): number {
  return GUIDE_STEPS.findIndex((step) => step.id === id);
}

/** Whether Next can leave step `index`: the client must be saved, and Gmail connected, first. */
export function canGoNext(index: number, status: GmailStatus): boolean {
  const id = GUIDE_STEPS[index]?.id;
  if (id === "client") return !!status.clientId;
  if (id === "connect") return status.connected && !status.connecting;
  return index < LAST_STEP;
}

/** Whether Back can leave step `index`: not from the first, nor while a sign-in is open. */
export function canGoBack(index: number, status: GmailStatus): boolean {
  return index > 0 && !status.connecting;
}

export function nextStep(index: number, status: GmailStatus): number {
  return canGoNext(index, status) ? index + 1 : index;
}

export function backStep(index: number, status: GmailStatus): number {
  return canGoBack(index, status) ? index - 1 : index;
}

/**
 * The step to show once Gmail's status changes on step `index`: a finished sign-in moves on to done,
 * unless the Gmail connected isn't the profile's address (the connect step says so).
 */
export function stepOnStatus(index: number, status: GmailStatus): number {
  return GUIDE_STEPS[index]?.id === "connect" && status.connected && !status.connecting && !status.mismatch ? stepIndex("done") : index;
}

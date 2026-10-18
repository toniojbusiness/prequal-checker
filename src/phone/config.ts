/**
 * The environment the phone app was published for (scripts/phone-app.mjs puts it in as
 * __PHONE_CONFIG__, from the stack's outputs): its API, the user pool and the phone app's client of
 * it. Public identifiers, as the desktop app's config/backend.json entries are.
 */
export interface PhoneConfig {
  environment: string;
  apiUrl: string;
  region: string;
  userPoolId: string;
  clientId: string;
}

declare const __PHONE_CONFIG__: PhoneConfig | undefined;

/** The build's config; a test's stand-in where the build put none in (its modules are given their own). */
export const CONFIG: PhoneConfig = typeof __PHONE_CONFIG__ === "undefined" ? { environment: "test", apiUrl: "http://127.0.0.1", region: "us-east-1", userPoolId: "us-east-1_TestPool1", clientId: "testclient" } : __PHONE_CONFIG__;

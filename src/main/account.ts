import { ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import type { AuthView, PlanView } from "../shared/types";
import type { AuthService } from "./api/authService";
import { type SubscriptionService, UNKNOWN_PLAN } from "./api/subscriptionService";

/** A value the renderer sent, as the text it should be: anything else is empty. */
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/**
 * The sidebar's Account card (docs/aws-architecture.md, "Signing in"), from its own page only
 * (`fromSidebar`): narrow calls that each answer an AuthView, never a token. A password or code
 * crosses from the renderer once, to the step it was typed for. Changes no request answered (a
 * sign-in that ended) are pushed to it. And the account's plan and state, asked of the backend
 * when the card shows a signed-in account: "unknown" offline, as nothing waits on it.
 */
export function registerAccountIpc(fromSidebar: (event: IpcMainInvokeEvent | IpcMainEvent) => void, send: (view: AuthView) => void, auth: () => AuthService, subscription: () => SubscriptionService): void {
  let watching = false;
  const handle = (channel: string, work: (...args: unknown[]) => Promise<AuthView> | AuthView) =>
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      fromSidebar(event);
      if (!watching) {
        watching = true;
        auth().onChange(send);
      }
      return work(...args);
    });
  handle("auth:get", () => auth().current());
  handle("auth:sign-up", (email, password, agreed) => auth().signUp(text(email), text(password), agreed === true));
  handle("auth:confirm", (code) => auth().confirmSignUp(text(code)));
  handle("auth:resend", () => auth().resendCode());
  handle("auth:sign-in", (email, password) => auth().signIn(text(email), text(password)));
  handle("auth:new-password", (password) => auth().setNewPassword(text(password)));
  handle("auth:mfa", (code) => auth().submitMfaCode(text(code)));
  handle("auth:forgot", (email) => auth().forgotPassword(text(email)));
  handle("auth:reset", (code, password) => auth().resetPassword(text(code), text(password)));
  handle("auth:accept-terms", () => auth().acceptTerms());
  handle("auth:sign-out", () => auth().signOut());
  handle("auth:cancel", () => auth().cancel());
  ipcMain.handle("plan:get", (event): Promise<PlanView> => {
    fromSidebar(event);
    return subscription()
      .current({ timeoutMs: 5000, retries: 1 })
      .catch(() => UNKNOWN_PLAN);
  });
  ipcMain.on("auth:open", (event, document: unknown) => {
    fromSidebar(event);
    const url = document === "terms" || document === "privacy" ? auth().documentUrl(document) : null;
    if (url) void shell.openExternal(url);
  });
}

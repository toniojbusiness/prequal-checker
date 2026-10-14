import { SendEmailCommand, SESv2Client } from "@aws-sdk/client-sesv2";
import { CODE_MINUTES, platformName } from "./devices.ts";

/**
 * The codes emailed to the account (docs/aws-architecture.md, "Licensing and sharing"): for each new
 * device (measure 4), and to move the account's session to another computer (measure 3), sent with
 * Amazon SES from the environment's sending identity (infra/lib/environments.ts, `deviceCodes`),
 * which the functions may send from and nothing else. Plain text, and nothing the app sent in it: a
 * device's label could carry a link.
 */
export interface Mailer {
  /** Emails `code` to `to`, for a computer on `platform`. */
  sendDeviceCode(to: string, code: string, platform: string | undefined): Promise<void>;
  /** Emails `code` to `to`, to move the session to a computer on `platform`. */
  sendTakeoverCode(to: string, code: string, platform: string | undefined): Promise<void>;
}

/** What sends the email: SES's client, or a test's stand-in. */
export interface EmailSender {
  send(command: SendEmailCommand): Promise<unknown>;
}

/** The email that carries a device's code. */
export function deviceCodeEmail(code: string, platform: string | undefined): { subject: string; text: string } {
  return {
    subject: `Your OneProfile code: ${code}`,
    text: [
      `Your code to use OneProfile on a new computer (${platformName(platform)}) is ${code}.`,
      "",
      `Enter it in OneProfile within ${CODE_MINUTES} minutes. It works once, on that computer.`,
      "",
      "If you didn't just sign in to OneProfile on a computer, someone else may know your password: change it, and remove that computer from your account in the app.",
    ].join("\n"),
  };
}

/** The email that carries a takeover's code: entered on the computer that asked, the session moves to it. */
export function takeoverCodeEmail(code: string, platform: string | undefined): { subject: string; text: string } {
  return {
    subject: `Your OneProfile code: ${code}`,
    text: [
      `Your code to move OneProfile to the computer that asked for it (${platformName(platform)}) is ${code}.`,
      "",
      `Enter it there within ${CODE_MINUTES} minutes. OneProfile is used on one computer at a time: the computer using it now stops after the step it is on.`,
      "",
      "If you didn't just ask to use OneProfile on another computer, someone else may know your password: change it, and remove that computer from your account in the app.",
    ].join("\n"),
  };
}

let fromEnvironment: Mailer | undefined;

/** The mailer the infrastructure configures (CODE_EMAIL_FROM, CODE_EMAIL_FROM_NAME, CODE_EMAIL_REGION), made at the first send. */
export function mailerFromEnvironment(env: NodeJS.ProcessEnv = process.env, client?: EmailSender): Mailer {
  if (fromEnvironment && !client) return fromEnvironment;
  const send = async (to: string, { subject, text }: { subject: string; text: string }) => {
    if (!env.CODE_EMAIL_FROM) throw new Error("CODE_EMAIL_FROM isn't set: the infrastructure gives it to the functions that email codes");
    const from = env.CODE_EMAIL_FROM_NAME ? `"${env.CODE_EMAIL_FROM_NAME.replace(/["\\\r\n]/g, "")}" <${env.CODE_EMAIL_FROM}>` : env.CODE_EMAIL_FROM;
    await (client ?? new SESv2Client(env.CODE_EMAIL_REGION ? { region: env.CODE_EMAIL_REGION } : {})).send(
      new SendEmailCommand({
        FromEmailAddress: from,
        Destination: { ToAddresses: [to] },
        Content: { Simple: { Subject: { Data: subject, Charset: "UTF-8" }, Body: { Text: { Data: text, Charset: "UTF-8" } } } },
      }),
    );
  };
  const mailer: Mailer = {
    sendDeviceCode: (to, code, platform) => send(to, deviceCodeEmail(code, platform)),
    sendTakeoverCode: (to, code, platform) => send(to, takeoverCodeEmail(code, platform)),
  };
  if (!client) fromEnvironment = mailer;
  return mailer;
}

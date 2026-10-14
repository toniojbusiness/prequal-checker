import { SESClient, VerifyEmailIdentityCommand } from "@aws-sdk/client-ses";
import { GetAccountCommand, GetEmailIdentityCommand, SESv2Client } from "@aws-sdk/client-sesv2";

/**
 * Who the device codes can reach while the environment's SES is in its sandbox (docs/deployment.md,
 * section 10), where it mails only addresses verified in it: until production access, a tester the
 * owner invites can't be sent a code until theirs is. So the invite starts its verification too:
 * SES emails the address a link, and once it is opened, codes reach it.
 *
 * Only an environment whose sender says it is in the sandbox (CODE_EMAIL_SANDBOX, from
 * infra/lib/environments.ts) asks, and only while SES still says so: once production access is
 * granted, nothing is sent.
 */

/**
 * What an invite did for the address: `not_needed`, SES sends to any address; `verified`, it is
 * already; `sent`, SES emailed it the link (again, for one not yet opened).
 */
export type AddressApproval = "not_needed" | "verified" | "sent";

export interface Recipients {
  /** Starts the verification of `email` in SES's sandbox, where it is needed and not done (AddressApproval). */
  approve(email: string): Promise<AddressApproval>;
}

/** What SES is sent through: its v2 client for the account and the identity, v1 for the verification (v2 can't send one again), or a test's stand-ins. */
export interface RecipientSenders {
  v2: { send(command: GetAccountCommand | GetEmailIdentityCommand): Promise<unknown> };
  v1: { send(command: VerifyEmailIdentityCommand): Promise<unknown> };
}

let fromEnvironment: Recipients | undefined;

/** The recipients of the environment the infrastructure configures (CODE_EMAIL_SANDBOX, CODE_EMAIL_REGION), its clients made at the first call. */
export function recipientsFromEnvironment(env: NodeJS.ProcessEnv = process.env, clients?: RecipientSenders): Recipients {
  if (fromEnvironment && !clients) return fromEnvironment;
  let ses: RecipientSenders | undefined = clients;
  const senders = () => {
    const region = env.CODE_EMAIL_REGION ? { region: env.CODE_EMAIL_REGION } : {};
    ses ??= { v2: new SESv2Client(region), v1: new SESClient(region) };
    return ses;
  };
  const recipients: Recipients = {
    async approve(email) {
      if (env.CODE_EMAIL_SANDBOX !== "true") return "not_needed";
      const { v2, v1 } = senders();
      const account = (await v2.send(new GetAccountCommand({}))) as { ProductionAccessEnabled?: boolean };
      if (account.ProductionAccessEnabled === true) return "not_needed";
      try {
        const identity = (await v2.send(new GetEmailIdentityCommand({ EmailIdentity: email }))) as { VerifiedForSendingStatus?: boolean };
        if (identity.VerifiedForSendingStatus === true) return "verified";
      } catch (err) {
        if ((err as { name?: string }).name !== "NotFoundException") throw err;
      }
      // Makes the identity, or for one whose link wasn't opened, emails the link again.
      await v1.send(new VerifyEmailIdentityCommand({ EmailAddress: email }));
      return "sent";
    },
  };
  if (!clients) fromEnvironment = recipients;
  return recipients;
}

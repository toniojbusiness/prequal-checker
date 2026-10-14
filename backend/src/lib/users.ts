import { AdminForgetDeviceCommand, AdminGetUserCommand, CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";

/**
 * What the device routes ask of the user pool (USER_POOL_ID), with the calls each function is
 * granted alone: an account's verified email, which its device codes go to (never an address the
 * app sends), and forgetting a device, which ends the sign-in bound to it: its refresh token is
 * refused (docs/aws-architecture.md, "Phase 3, as built").
 */
export interface Users {
  /** The user's email, where Cognito has it verified; null otherwise. */
  verifiedEmail(username: string): Promise<string | null>;
  /** Forgets the user's Cognito device `deviceKey`; one already forgotten is no error. */
  forgetDevice(username: string, deviceKey: string): Promise<void>;
}

/** What the user pool is sent through: Cognito's client, or a test's stand-in. */
export interface UserPoolSender {
  send(command: AdminGetUserCommand | AdminForgetDeviceCommand): Promise<unknown>;
}

let fromEnvironment: Users | undefined;

/** The user pool the infrastructure names (USER_POOL_ID), made at the first call. */
export function usersFromEnvironment(env: NodeJS.ProcessEnv = process.env, client?: UserPoolSender): Users {
  if (fromEnvironment && !client) return fromEnvironment;
  let cognito: UserPoolSender | undefined = client;
  const pool = () => {
    if (!env.USER_POOL_ID) throw new Error("USER_POOL_ID isn't set: the infrastructure gives it to the functions that ask the user pool");
    cognito ??= new CognitoIdentityProviderClient({});
    return { id: env.USER_POOL_ID, cognito };
  };
  const users: Users = {
    async verifiedEmail(username) {
      const { id, cognito } = pool();
      const found = (await cognito.send(new AdminGetUserCommand({ UserPoolId: id, Username: username }))) as { UserAttributes?: { Name?: string; Value?: string }[] };
      const attribute = (name: string) => found.UserAttributes?.find((a) => a.Name === name)?.Value;
      return attribute("email_verified") === "true" && attribute("email") ? (attribute("email") as string) : null;
    },
    async forgetDevice(username, deviceKey) {
      const { id, cognito } = pool();
      try {
        await cognito.send(new AdminForgetDeviceCommand({ UserPoolId: id, Username: username, DeviceKey: deviceKey }));
      } catch (err) {
        if ((err as { name?: string }).name !== "ResourceNotFoundException") throw err;
      }
    },
  };
  if (!client) fromEnvironment = users;
  return users;
}

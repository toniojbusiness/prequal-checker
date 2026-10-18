import { AdminDeleteUserCommand, AdminForgetDeviceCommand, AdminGetUserCommand, AdminListDevicesCommand, CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";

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
  send(command: AdminGetUserCommand | AdminForgetDeviceCommand | AdminListDevicesCommand | AdminDeleteUserCommand): Promise<unknown>;
}

/** A user's sign-in as the user pool keeps it, for GET /account/data: never its password verifier or an authenticator's secret, which Cognito never gives out. */
export interface UserProfile {
  email: string | null;
  emailVerified: boolean;
  createdAt: string | null;
  changedAt: string | null;
  /** Cognito's status of the sign-in: CONFIRMED, FORCE_CHANGE_PASSWORD, RESET_REQUIRED. */
  status: string | null;
  enabled: boolean;
  /** The two-step sign-ins turned on (SOFTWARE_TOKEN_MFA, an authenticator app): none, mostly. */
  twoStepSignIn: string[];
}

/** A sign-in device the user pool remembers (every computer that signed in): its name, the address it last signed in from, and when. */
export interface UserDevice {
  name: string | null;
  lastIpAddress: string | null;
  remembered: boolean;
  createdAt: string | null;
  lastSignInAt: string | null;
}

/**
 * What GET /account/data and DELETE /account ask of the user pool (USER_POOL_ID), the first
 * granted AdminGetUser and AdminListDevices, the second AdminDeleteUser alone: the user's sign-in
 * and its devices as Cognito keeps them, and the user deleted.
 */
export interface UserRecords {
  /** The user's sign-in; null where the pool has no such user (deleted). */
  profile(username: string): Promise<UserProfile | null>;
  /** The sign-in devices the pool remembers for the user, every page of them. */
  devices(username: string): Promise<UserDevice[]>;
  /** Deletes the user, and so every sign-in of theirs: one already gone is no error. */
  deleteUser(username: string): Promise<void>;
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

const iso = (date: Date | undefined) => (date instanceof Date && !Number.isNaN(date.getTime()) ? date.toISOString().replace(/\.\d{3}Z$/, "Z") : null);
const missing = (err: unknown) => (err as { name?: string }).name === "UserNotFoundException";

/** The user pool's records of its users (USER_POOL_ID), for GET /account/data and DELETE /account. */
export function userRecordsFromEnvironment(env: NodeJS.ProcessEnv = process.env, client?: UserPoolSender): UserRecords {
  let cognito: UserPoolSender | undefined = client;
  const pool = () => {
    if (!env.USER_POOL_ID) throw new Error("USER_POOL_ID isn't set: the infrastructure gives it to the functions that ask the user pool");
    cognito ??= new CognitoIdentityProviderClient({});
    return { id: env.USER_POOL_ID, cognito };
  };
  return {
    async profile(username) {
      const { id, cognito } = pool();
      let found: { UserAttributes?: { Name?: string; Value?: string }[]; UserCreateDate?: Date; UserLastModifiedDate?: Date; UserStatus?: string; Enabled?: boolean; UserMFASettingList?: string[] };
      try {
        found = (await cognito.send(new AdminGetUserCommand({ UserPoolId: id, Username: username }))) as typeof found;
      } catch (err) {
        if (missing(err)) return null;
        throw err;
      }
      const attribute = (name: string) => found.UserAttributes?.find((a) => a.Name === name)?.Value;
      return {
        email: attribute("email") ?? null,
        emailVerified: attribute("email_verified") === "true",
        createdAt: iso(found.UserCreateDate),
        changedAt: iso(found.UserLastModifiedDate),
        status: found.UserStatus ?? null,
        enabled: found.Enabled !== false,
        twoStepSignIn: found.UserMFASettingList ?? [],
      };
    },
    async devices(username) {
      const { id, cognito } = pool();
      const devices: UserDevice[] = [];
      let token: string | undefined;
      do {
        let page: { Devices?: { DeviceAttributes?: { Name?: string; Value?: string }[]; DeviceCreateDate?: Date; DeviceLastAuthenticatedDate?: Date }[]; PaginationToken?: string };
        try {
          page = (await cognito.send(new AdminListDevicesCommand({ UserPoolId: id, Username: username, Limit: 60, ...(token ? { PaginationToken: token } : {}) }))) as typeof page;
        } catch (err) {
          if (missing(err)) return devices;
          throw err;
        }
        for (const device of page.Devices ?? []) {
          const attribute = (name: string) => device.DeviceAttributes?.find((a) => a.Name === name)?.Value ?? null;
          devices.push({ name: attribute("device_name"), lastIpAddress: attribute("last_ip_used"), remembered: attribute("dev:device_remembered_status") === "remembered", createdAt: iso(device.DeviceCreateDate), lastSignInAt: iso(device.DeviceLastAuthenticatedDate) });
        }
        token = page.PaginationToken;
      } while (token);
      return devices;
    },
    async deleteUser(username) {
      const { id, cognito } = pool();
      try {
        await cognito.send(new AdminDeleteUserCommand({ UserPoolId: id, Username: username }));
      } catch (err) {
        if (!missing(err)) throw err;
      }
    },
  };
}

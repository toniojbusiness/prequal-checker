import { CognitoIdentityProviderClient, ListUsersCommand, ListUsersInGroupCommand } from "@aws-sdk/client-cognito-identity-provider";
import { OWNER_GROUP } from "./roles.ts";

/**
 * Every account in the user pool (USER_POOL_ID), for the owner's Admin panels: who signed up and
 * when, from Cognito's listing, which holds each one's email (the table keeps none). Read only: the
 * functions that list are granted ListUsers and ListUsersInGroup alone.
 */

/** An account as the user pool lists it. */
export interface Person {
  userId: string;
  email: string | null;
  /** When the account was made in the user pool, ISO 8601. */
  createdAt: string | null;
  /** Whether it has signed in (chosen its own password), or a temporary password the owner handed on is still unused. */
  signedIn: boolean;
}

export interface People {
  /** Every account in the user pool. */
  list(): Promise<Person[]>;
  /** The user ids of the owner's group (roles.ts): the owner's accounts. */
  owners(): Promise<Set<string>>;
}

/** What the user pool is sent through: Cognito's client, or a test's stand-in. */
export interface PeopleSender {
  send(command: ListUsersCommand | ListUsersInGroupCommand): Promise<unknown>;
}

interface Listed {
  Users?: { Username?: string; UserStatus?: string; UserCreateDate?: Date | string; Attributes?: { Name?: string; Value?: string }[] }[];
  PaginationToken?: string;
  NextToken?: string;
}

/** `listed`'s accounts. */
export function peopleOf(listed: Listed["Users"]): Person[] {
  return (listed ?? []).flatMap((user) => {
    const attribute = (name: string) => user.Attributes?.find((a) => a.Name === name)?.Value;
    const userId = attribute("sub") ?? user.Username;
    if (!userId) return [];
    const created = user.UserCreateDate ? new Date(user.UserCreateDate) : null;
    return [{ userId, email: attribute("email") ?? null, createdAt: created && !Number.isNaN(created.getTime()) ? created.toISOString().replace(/\.\d{3}Z$/, "Z") : null, signedIn: user.UserStatus !== "FORCE_CHANGE_PASSWORD" }];
  });
}

let fromEnvironment: People | undefined;

/** The user pool the infrastructure names (USER_POOL_ID), made at the first call. */
export function peopleFromEnvironment(env: NodeJS.ProcessEnv = process.env, client?: PeopleSender): People {
  if (fromEnvironment && !client) return fromEnvironment;
  let cognito: PeopleSender | undefined = client;
  const pool = () => {
    if (!env.USER_POOL_ID) throw new Error("USER_POOL_ID isn't set: the infrastructure gives it to the functions that ask the user pool");
    cognito ??= new CognitoIdentityProviderClient({});
    return { id: env.USER_POOL_ID, cognito };
  };
  const people: People = {
    async list() {
      const { id, cognito } = pool();
      const found: Person[] = [];
      let token: string | undefined;
      do {
        // 60 a page, Cognito's most.
        const page = (await cognito.send(new ListUsersCommand({ UserPoolId: id, Limit: 60, AttributesToGet: ["sub", "email"], ...(token ? { PaginationToken: token } : {}) }))) as Listed;
        found.push(...peopleOf(page.Users));
        token = page.PaginationToken;
      } while (token);
      return found;
    },
    async owners() {
      const { id, cognito } = pool();
      const found = new Set<string>();
      let token: string | undefined;
      do {
        const page = (await cognito.send(new ListUsersInGroupCommand({ UserPoolId: id, GroupName: OWNER_GROUP, Limit: 60, ...(token ? { NextToken: token } : {}) }))) as Listed;
        for (const person of peopleOf(page.Users)) found.add(person.userId);
        token = page.NextToken;
      } while (token);
      return found;
    },
  };
  if (!client) fromEnvironment = people;
  return people;
}

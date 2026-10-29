import { Duration, RemovalPolicy } from "aws-cdk-lib";
import {
  AccountRecovery,
  type CfnUserPool,
  type CfnUserPoolClient,
  CfnUserPoolGroup,
  FeaturePlan,
  Mfa,
  UserPool,
  type UserPoolClient,
  UserPoolClientIdentityProvider,
  UserPoolEmail,
  VerificationEmailStyle,
} from "aws-cdk-lib/aws-cognito";
import { Policy, PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * Signing in: the Cognito user pool of customers' accounts, and the desktop app's client of it. The
 * app is a public client: it holds no secret, as anything in it can be read. Customers sign up and
 * sign in inside the app, through the user pool's API (docs/aws-architecture.md, "Signing in"): no
 * code is emailed at sign-up, as the pre sign-up trigger checks the address and confirms the account.
 * The user pool's emails are its codes, with Cognito's own sender: a forgotten password's, a password
 * reset with which signs out every computer on the account (the post confirmation trigger); and a
 * changed email's, to the new address alone (POST /account/email, backend/src/lib/accountEmail.ts).
 * And the owners group: the owner's account, unrestricted and never billed (backend/src/lib/roles.ts);
 * and the phone app's own client, the phone companion's.
 */
export class Auth extends Construct {
  /** The group of the owner's account (backend/src/lib/roles.ts' OWNER_GROUP): only the admin script, with the operator's own credentials, puts an account in it. */
  static readonly OWNER_GROUP = "owners";
  /** The owners group's logical id in the stack: the one CDK gave it at its first deploy, fixed. */
  static readonly OWNERS_GROUP_ID = "AuthOwnersGroupAA681D42";
  readonly userPool: UserPool;
  readonly appClient: UserPoolClient;
  /** The phone app's client (docs/aws-architecture.md, "The phone companion, as built"): its tokens are for the phone's routes alone (api.ts, PhoneJwt). */
  readonly phoneClient: UserPoolClient;

  constructor(scope: Construct, id: string, props: FeatureProps & { data: Data }) {
    super(scope, id);
    const { config, prefix, data } = props;
    // Checks a new account's email (its shape, and that its domain takes email) and confirms the
    // account at once (backend/src/handlers/preSignUp.ts). It asks DNS alone: it is granted nothing.
    const preSignUp = new BackendFunction(this, "PreSignUp", { ...props, handler: "preSignUp", description: "Cognito's pre sign-up trigger: checks a new account's email, and confirms the account" });
    // After a forgotten password is reset, signs out every computer on the account (Cognito's global
    // sign-out) and records when, so the backend refuses the access tokens they still hold
    // (backend/src/handlers/postConfirmation.ts): an update of the ACCOUNT item; its sign-out call is
    // granted below, once the user pool exists.
    const postConfirmation = new BackendFunction(this, "PostConfirmation", {
      ...props,
      handler: "postConfirmation",
      description: "Cognito's post confirmation trigger: a password reset signs out every computer on the account",
      environment: { TABLE_NAME: data.table.tableName },
    });
    data.grant(postConfirmation.role, "dynamodb:UpdateItem");
    this.userPool = new UserPool(this, "UserPool", {
      userPoolName: prefix,
      // Free up to 10,000 monthly users; the paid Plus plan's threat protection isn't needed at this size.
      featurePlan: FeaturePlan.ESSENTIALS,
      // The app signs customers up, accepting the terms as it does; an administrator can still make an account.
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      // The trigger verifies a new account's email itself; an administrator's are made verified.
      autoVerify: { email: true },
      // A changed email takes effect only once its code is entered, so an unverified address can't take an account over.
      keepOriginal: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      passwordPolicy: { minLength: 12, requireLowercase: true, requireUppercase: true, requireDigits: true, requireSymbols: true, tempPasswordValidity: Duration.days(3), passwordHistorySize: 5 },
      mfa: Mfa.OPTIONAL,
      mfaSecondFactor: { otp: true, sms: false },
      accountRecovery: AccountRecovery.EMAIL_ONLY,
      // Every device a customer signs in on is remembered, and its refresh token bound to it: a device
      // forgotten (AdminForgetDevice, as removing a device will) can't refresh. A remembered device
      // proves itself with its own key (DEVICE_SRP_AUTH), in place of the authenticator code where
      // the customer turned one on.
      deviceTracking: { challengeRequiredOnNewDevice: true, deviceOnlyRememberedOnUserPrompt: false },
      // Cognito's own sender (COGNITO_DEFAULT), from no-reply@verificationemail.com: no domain or SES
      // to set up, and its 50 emails a day are plenty for forgotten passwords and changed emails.
      email: UserPoolEmail.withCognito(),
      // The code emailed for a forgotten password, and for a changed email (to the new address).
      userVerification: { emailStyle: VerificationEmailStyle.CODE, emailSubject: "Your OneProfile code", emailBody: "Your OneProfile code is {####}. If you didn't ask for it, you can ignore this email." },
      // An account an administrator makes has a temporary password, shown to whoever made it and
      // never emailed (MessageAction SUPPRESS), changed at its first sign-in.
      lambdaTriggers: { preSignUp: preSignUp.function, postConfirmation: postConfirmation.function },
      deletionProtection: config.deletionProtection,
      removalPolicy: config.dataRemovalPolicy,
    });
    this.appClient = this.userPool.addClient("DesktopClient", {
      userPoolClientName: `${prefix}-desktop`,
      generateSecret: false,
      // SRP never sends the password. The app signs in through the user pool's API (docs/aws-architecture.md, "Signing in").
      authFlows: { userSrp: true },
      disableOAuth: true,
      supportedIdentityProviders: [UserPoolClientIdentityProvider.COGNITO],
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      // How long a sign-in may wait on the customer between its steps (a new password, an authenticator code).
      authSessionValidity: Duration.minutes(10),
      accessTokenValidity: Duration.hours(1),
      idTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30),
    });
    // The phone app's (src/phone/), as public as the desktop's and signing in the same way (SRP,
    // its device remembered), a client of its own so its tokens open the phone's routes and no
    // other: the API's default authorizer takes the desktop's alone.
    this.phoneClient = this.userPool.addClient("PhoneClient", {
      userPoolClientName: `${prefix}-phone`,
      generateSecret: false,
      authFlows: { userSrp: true },
      disableOAuth: true,
      supportedIdentityProviders: [UserPoolClientIdentityProvider.COGNITO],
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      authSessionValidity: Duration.minutes(10),
      accessTokenValidity: Duration.hours(1),
      idTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30),
    });
    // The owner's account, named in its access token's cognito:groups. No function may add a user
    // to it (none is granted a group call), so nothing in the app or the API can grant the role.
    const owners = new CfnUserPoolGroup(this, "OwnersGroup", {
      userPoolId: this.userPool.userPoolId,
      groupName: Auth.OWNER_GROUP,
      description: "The owner's account: unrestricted, never billed. Only the admin script puts an account here.",
    });
    // Its members are the owner's role, which only the admin script gives back: a group deleted is
    // its members gone. So it is retained (a deploy from a branch that predates it leaves it, as dev's
    // of 2026-10-14 didn't), and its logical id is fixed at the one it was first deployed with (a
    // changed one would make CloudFormation create the group again, which its name, taken, refuses).
    owners.applyRemovalPolicy(RemovalPolicy.RETAIN);
    owners.overrideLogicalId(Auth.OWNERS_GROUP_ID);
    // Their logical ids are fixed, apart from where the construct sits: a changed one would make
    // CloudFormation create a new, empty user pool, and passwords can't be moved to it.
    (this.userPool.node.defaultChild as CfnUserPool).overrideLogicalId("UserPool");
    // The trigger's sign-out of this user pool alone, in a policy of its own: in the function's own
    // policy it would make the pool (which names the function) and the function wait on each other.
    new Policy(this, "PostConfirmationSignOut", {
      roles: [postConfirmation.role],
      statements: [new PolicyStatement({ actions: ["cognito-idp:AdminUserGlobalSignOut"], resources: [this.userPool.userPoolArn] })],
    });
    (this.appClient.node.defaultChild as CfnUserPoolClient).overrideLogicalId("DesktopClient");
    // Fixed as the desktop's is: a new one would sign every phone out.
    (this.phoneClient.node.defaultChild as CfnUserPoolClient).overrideLogicalId("PhoneClient");
  }
}

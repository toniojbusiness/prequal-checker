import { Duration } from "aws-cdk-lib";
import { AccountRecovery, type CfnUserPool, type CfnUserPoolClient, FeaturePlan, Mfa, UserPool, type UserPoolClient, UserPoolClientIdentityProvider, UserPoolEmail, VerificationEmailStyle } from "aws-cdk-lib/aws-cognito";
import { Construct } from "constructs";
import type { FeatureProps } from "./feature.ts";

/**
 * Signing in: the Cognito user pool of customers' accounts, and the desktop app's client of it. The
 * app is a public client: it holds no secret, as anything in it can be read.
 */
export class Auth extends Construct {
  readonly userPool: UserPool;
  readonly appClient: UserPoolClient;

  constructor(scope: Construct, id: string, { config, prefix }: FeatureProps) {
    super(scope, id);
    this.userPool = new UserPool(this, "UserPool", {
      userPoolName: prefix,
      // Free up to 10,000 monthly users; the paid Plus plan's threat protection isn't needed at this size.
      featurePlan: FeaturePlan.ESSENTIALS,
      // Turned on once the app can sign customers up: until then an administrator makes accounts.
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      autoVerify: { email: true },
      // A changed email takes effect only once its code is entered, so an unverified address can't take an account over.
      keepOriginal: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      passwordPolicy: { minLength: 12, requireLowercase: true, requireUppercase: true, requireDigits: true, requireSymbols: true, tempPasswordValidity: Duration.days(3), passwordHistorySize: 5 },
      mfa: Mfa.OPTIONAL,
      mfaSecondFactor: { otp: true, sms: false },
      accountRecovery: AccountRecovery.EMAIL_ONLY,
      email: UserPoolEmail.withCognito(),
      userVerification: { emailStyle: VerificationEmailStyle.CODE, emailSubject: "Your Prequal Checker code", emailBody: "Your Prequal Checker verification code is {####}" },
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
      accessTokenValidity: Duration.hours(1),
      idTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30),
    });
    // Their logical ids are fixed, apart from where the construct sits: a changed one would make
    // CloudFormation create a new, empty user pool, and passwords can't be moved to it.
    (this.userPool.node.defaultChild as CfnUserPool).overrideLogicalId("UserPool");
    (this.appClient.node.defaultChild as CfnUserPoolClient).overrideLogicalId("DesktopClient");
  }
}

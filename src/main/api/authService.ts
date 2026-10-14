/**
 * Signing in to the backend, with Cognito (docs/aws-architecture.md, "Signing in"). Not yet: until
 * the app signs in, no one is, and the API is called without a token. When it does, the tokens
 * stay in the main process, the refresh token encrypted with the OS key as Gmail's is, and the
 * renderer never sees one.
 */
export class AuthService {
  /** Whether someone is signed in. */
  signedIn(): boolean {
    return false;
  }

  /** An access token for the API, fresh, or null while no one is signed in. */
  async accessToken(): Promise<string | null> {
    return null;
  }
}

/** Thrown when the media encryption secret is not configured. Typed so callers never match message text. */
export class SocialMediaEncryptionUnavailableError extends Error {
  constructor() {
    super("Social media encryption is unavailable");
    this.name = "SocialMediaEncryptionUnavailableError";
  }
}

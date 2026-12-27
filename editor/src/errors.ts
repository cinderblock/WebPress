/**
 * An error whose message is meant for the person using the editor. Anything
 * else is logged and shown as "Internal error", so GitHub's raw responses never
 * reach the browser.
 */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Extra fields for the response body. */
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

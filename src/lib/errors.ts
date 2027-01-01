/** An error whose message is written for the user and shown as is. */
export class ShareError extends Error {
  override name = 'ShareError';
}

export function userMessage(error: unknown): string {
  if (error instanceof ShareError) return error.message;
  console.error(error);
  return 'Something went wrong. Please try again.';
}

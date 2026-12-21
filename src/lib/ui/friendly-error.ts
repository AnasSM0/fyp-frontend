const NETWORK_PATTERN = /failed to fetch|networkerror|load failed/i;

export function friendlyError(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message.trim();
    if (!message) return "Something went wrong. Try again.";
    if (NETWORK_PATTERN.test(message)) {
      return "Couldn't reach HirdUp. Check the backend is running, then retry.";
    }
    return message;
  }
  return "Something went wrong. Try again.";
}

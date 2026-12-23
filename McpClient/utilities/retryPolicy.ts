import { AppConstants } from "./appConstants";
import { Logger } from "./logger";

export interface RetryPolicy {
  maxAttempts: number;
  initialDelayMs: number;
  backoffFactor: number;
  maxDelayMs: number;
  /** Return false to stop retrying for a given error. Defaults to always retry. */
  shouldRetry?: (error: unknown, attempt: number) => boolean;
}

export const PAGE_LOAD_RETRY_POLICY: RetryPolicy = {
  maxAttempts: AppConstants.RETRY.PAGE_LOAD_MAX_ATTEMPTS,
  initialDelayMs: AppConstants.RETRY.PAGE_LOAD_INITIAL_DELAY_MS,
  backoffFactor: AppConstants.RETRY.PAGE_LOAD_BACKOFF_FACTOR,
  maxDelayMs: AppConstants.RETRY.PAGE_LOAD_MAX_DELAY_MS,
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `operation` (e.g. a page-load wait) and retries with exponential backoff
 * when it throws. Rethrows the last error once attempts are exhausted.
 */
export async function withRetry<T>(
  operation: (attempt: number) => Promise<T>,
  policy: RetryPolicy = PAGE_LOAD_RETRY_POLICY,
  context = "RetryPolicy",
): Promise<T> {
  const maxAttempts = Math.max(1, policy.maxAttempts);

  for (let attempt = 1; ; attempt++) {
    try {
      return await operation(attempt);
    } catch (error) {
      const canRetry = attempt < maxAttempts && (policy.shouldRetry?.(error, attempt) ?? true);
      if (!canRetry) throw error;

      const delayMs = Math.min(
        policy.initialDelayMs * Math.pow(policy.backoffFactor, attempt - 1),
        policy.maxDelayMs,
      );
      Logger.warn(
        `Attempt ${attempt}/${maxAttempts} failed: ${error instanceof Error ? error.message : String(error)}. Retrying in ${delayMs}ms`,
        context,
        { attempt, delayMs },
      );
      await sleep(delayMs);
    }
  }
}

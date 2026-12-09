import type { LanguageModelV3 } from "@openrouter/ai-sdk-provider";
import { NoObjectGeneratedError, wrapLanguageModel } from "ai";

const INVALID_OUTPUT_RETRIES = 2;

/**
 * Runs a structured-output call, retrying when the model ends with text that
 * isn't valid JSON for the schema. One deadline covers every attempt, so a
 * retry never stretches the caller's time budget (upstream OpenSEO #971).
 */
export async function retryInvalidOutput<T>(
  timeoutMs: number,
  generate: (abortSignal: AbortSignal) => Promise<T>,
): Promise<T> {
  const abortSignal = AbortSignal.timeout(timeoutMs);
  for (let attempt = 0; ; attempt++) {
    try {
      return await generate(abortSignal);
    } catch (error) {
      if (
        abortSignal.aborted ||
        attempt === INVALID_OUTPUT_RETRIES ||
        !NoObjectGeneratedError.isInstance(error)
      )
        throw error;
    }
  }
}

/**
 * Wraps a model so every provider response reports its usage, including
 * attempts that retryInvalidOutput discards and calls that end in an error.
 * Metering only the final result would leave those unbilled.
 */
export function reportEveryResponse(
  model: LanguageModelV3,
  onUsage: (providerMetadata: unknown) => Promise<void>,
) {
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v3",
      wrapGenerate: async ({ doGenerate }) => {
        const result = await doGenerate();
        await onUsage(result.providerMetadata);
        return result;
      },
    },
  });
}

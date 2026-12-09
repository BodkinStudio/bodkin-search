import { NoObjectGeneratedError } from "ai";
import { describe, expect, it, vi } from "vitest";
import { retryInvalidOutput } from "@/server/lib/structuredOutput";

function invalidJson() {
  return new NoObjectGeneratedError({
    message: "No object generated: could not parse the response.",
    text: "{ not json",
    response: { id: "r", timestamp: new Date(0), modelId: "m" },
    usage: {
      inputTokens: undefined,
      inputTokenDetails: {
        noCacheTokens: undefined,
        cacheReadTokens: undefined,
        cacheWriteTokens: undefined,
      },
      outputTokens: undefined,
      outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
      totalTokens: undefined,
    },
    finishReason: "stop",
  });
}

describe("retryInvalidOutput", () => {
  it("retries a response that isn't valid JSON", async () => {
    const generate = vi
      .fn()
      .mockRejectedValueOnce(invalidJson())
      .mockResolvedValueOnce("ok");

    await expect(retryInvalidOutput(1_000, generate)).resolves.toBe("ok");
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("gives up after two retries", async () => {
    const generate = vi.fn().mockRejectedValue(invalidJson());

    await expect(retryInvalidOutput(1_000, generate)).rejects.toThrow(
      NoObjectGeneratedError,
    );
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it("does not retry other failures", async () => {
    const generate = vi.fn().mockRejectedValue(new Error("provider down"));

    await expect(retryInvalidOutput(1_000, generate)).rejects.toThrow(
      "provider down",
    );
    expect(generate).toHaveBeenCalledTimes(1);
  });
});

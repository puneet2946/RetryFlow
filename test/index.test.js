
import { describe, it, expect, vi, afterEach } from "vitest";
import retry, { RetryError } from "../src/index.js";

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("RetryFlow", () => {
    it("returns the result when an operation succeeds", async () => {
        await expect(retry(async () => "success")).resolves.toBe("success");
    });

    it("executes successful operations only once", async () => {
        const operation = vi.fn().mockResolvedValue("done");

        await retry(operation);

        expect(operation).toHaveBeenCalledTimes(1);
    });

    it("retries after a failed attempt", async () => {
        const operation = vi.fn()
            .mockRejectedValueOnce(new Error("Failed"))
            .mockResolvedValue("success");

        const result = await retry(operation, {
            retries: 2,
            delay: 0
        });

        expect(result).toBe("success");
        expect(operation).toHaveBeenCalledTimes(2);
    });

    it("respects the configured retry count", async () => {
        const operation = vi.fn().mockRejectedValue(new Error("Failed"));

        await expect(
            retry(operation, { retries: 3, delay: 0 })
        ).rejects.toMatchObject({
            attempts: 4,
            retries: 3
        });

        expect(operation).toHaveBeenCalledTimes(4);
    });

    it("provides detailed information in RetryError", async () => {
        const operation = vi.fn().mockRejectedValue(new Error("Network error"));

        try {
            await retry(operation, { retries: 2, delay: 0 });
        } catch (error) {
            expect(error).toBeInstanceOf(RetryError);
            expect(error.attempts).toBe(3);
            expect(error.retries).toBe(2);
            expect(error.lastError.message).toBe("Network error");
        }
    });

    it("supports fixed backoff", async () => {
        vi.useFakeTimers();

        const operation = vi.fn()
            .mockRejectedValueOnce(new Error("Fail"))
            .mockResolvedValue("done");

        const promise = retry(operation, {
            retries: 1,
            delay: 100,
            backoff: "fixed"
        });

        await vi.advanceTimersByTimeAsync(100);

        await expect(promise).resolves.toBe("done");
    });

    it("supports exponential backoff", async () => {
        vi.useFakeTimers();

        const operation = vi.fn()
            .mockRejectedValueOnce(new Error("Fail"))
            .mockRejectedValueOnce(new Error("Fail"))
            .mockResolvedValue("done");

        const promise = retry(operation, {
            retries: 2,
            delay: 100,
            factor: 2
        });

        await vi.advanceTimersByTimeAsync(100);
        await vi.advanceTimersByTimeAsync(200);

        await expect(promise).resolves.toBe("done");
    });

    it("calls onRetry with retry details", async () => {
        const onRetry = vi.fn();

        const operation = vi.fn()
            .mockRejectedValueOnce(new Error("Fail"))
            .mockResolvedValue("done");

        await retry(operation, {
            retries: 1,
            delay: 0,
            onRetry
        });

        expect(onRetry).toHaveBeenCalledWith(
            expect.objectContaining({
                attempt: 1,
                nextAttempt: 2,
                delay: 0
            })
        );
    });

    it("stops retrying when shouldRetry returns false", async () => {
        const operation = vi.fn().mockRejectedValue(new Error("Fail"));

        await expect(
            retry(operation, {
                retries: 5,
                delay: 0,
                shouldRetry: () => false
            })
        ).rejects.toBeInstanceOf(RetryError);

        expect(operation).toHaveBeenCalledTimes(1);
    });

    it("supports custom retry conditions", async () => {
        const operation = vi.fn()
            .mockRejectedValueOnce(new Error("Temporary"))
            .mockResolvedValue("done");

        const result = await retry(operation, {
            retries: 2,
            delay: 0,
            shouldRetry: (error) => error.message === "Temporary"
        });

        expect(result).toBe("done");
    });

    it("rejects invalid retry counts", async () => {
        await expect(
            retry(async () => "done", { retries: -1 })
        ).rejects.toThrow(TypeError);
    });

    it("rejects invalid backoff strategies", async () => {
        await expect(
            retry(async () => "done", { backoff: "random" })
        ).rejects.toThrow(TypeError);
    });

    it("rejects non-function operations", async () => {
        await expect(retry("invalid")).rejects.toThrow(TypeError);
    });

    it("handles operation timeouts", async () => {
        const operation = () =>
            new Promise((resolve) => setTimeout(resolve, 50));

        await expect(
            retry(operation, {
                retries: 0,
                timeout: 5
            })
        ).rejects.toMatchObject({
            name: "RetryError",
            cause: expect.objectContaining({
                name: "TimeoutError"
            })
        });
    });

    it("supports AbortController cancellation", async () => {
        const controller = new AbortController();

        let markStarted;
        const started = new Promise((resolve) => {
            markStarted = resolve;
        });

        const promise = retry(
            () => {
                markStarted();
                return new Promise((resolve) => setTimeout(resolve, 1000));
            },
            { signal: controller.signal }
        );

        await started;
        controller.abort();

        await expect(promise).rejects.toMatchObject({
            name: "AbortError"
        });
    });
});

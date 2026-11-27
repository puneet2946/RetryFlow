
/**
 * RetryFlow
 * A configurable async retry utility.
 */

const DEFAULT_OPTIONS = {
    retries: 3,
    delay: 1000,
    backoff: "exponential",
    factor: 2,
    maxDelay: Infinity,
    jitter: false,
    timeout: 0,
    signal: undefined,
    shouldRetry: () => true,
    onRetry: undefined
};

export class RetryError extends Error {
    constructor(message, options = {}) {
        super(message, { cause: options.cause });

        this.name = "RetryError";
        this.attempts = options.attempts ?? 0;
        this.retries = options.retries ?? 0;
        this.lastError = options.lastError;
    }
}

function validateOptions(options) {
    if (!Number.isInteger(options.retries) || options.retries < 0) {
        throw new TypeError("retries must be a non-negative integer");
    }

    if (!Number.isFinite(options.delay) || options.delay < 0) {
        throw new TypeError("delay must be a non-negative number");
    }

    if (!Number.isFinite(options.factor) || options.factor < 1) {
        throw new TypeError("factor must be at least 1");
    }

    if (
        options.maxDelay !== Infinity &&
        (!Number.isFinite(options.maxDelay) || options.maxDelay < 0)
    ) {
        throw new TypeError("maxDelay must be a non-negative number");
    }

    if (!["fixed", "exponential"].includes(options.backoff)) {
        throw new TypeError('backoff must be "fixed" or "exponential"');
    }

    if (!Number.isFinite(options.timeout) || options.timeout < 0) {
        throw new TypeError("timeout must be a non-negative number");
    }

    if (typeof options.shouldRetry !== "function") {
        throw new TypeError("shouldRetry must be a function");
    }

    if (
        options.onRetry !== undefined &&
        typeof options.onRetry !== "function"
    ) {
        throw new TypeError("onRetry must be a function");
    }

    if (typeof options.jitter !== "boolean") {
        throw new TypeError("jitter must be a boolean");
    }

    if (
        options.signal !== undefined &&
        (
            !options.signal ||
            typeof options.signal.aborted !== "boolean" ||
            typeof options.signal.addEventListener !== "function" ||
            typeof options.signal.removeEventListener !== "function"
        )
    ) {
        throw new TypeError("signal must be an AbortSignal");
    }
}

function createAbortError() {
    const error = new Error("The operation was aborted");
    error.name = "AbortError";
    return error;
}

function wait(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(createAbortError());
            return;
        }

        if (ms === 0) {
            resolve();
            return;
        }

        const timer = setTimeout(() => {
            cleanup();
            resolve();
        }, ms);

        function onAbort() {
            clearTimeout(timer);
            cleanup();
            reject(createAbortError());
        }

        function cleanup() {
            signal?.removeEventListener("abort", onAbort);
        }

        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

function calculateDelay(attempt, options) {
    const baseDelay =
        options.backoff === "exponential"
            ? options.delay * Math.pow(options.factor, attempt - 1)
            : options.delay;

    const cappedDelay = Math.min(baseDelay, options.maxDelay);

    return options.jitter
        ? Math.random() * cappedDelay
        : cappedDelay;
}

function executeAttempt(operation, timeout, externalSignal) {
    if (externalSignal?.aborted) {
        return Promise.reject(createAbortError());
    }

    const controller = new AbortController();

    return new Promise((resolve, reject) => {
        let settled = false;
        let timer;

        function cleanup() {
            clearTimeout(timer);

            externalSignal?.removeEventListener(
                "abort",
                onExternalAbort
            );
        }

        function finish(callback, value) {
            if (settled) return;

            settled = true;
            cleanup();
            callback(value);
        }

        function onExternalAbort() {
            controller.abort();
            finish(reject, createAbortError());
        }

        externalSignal?.addEventListener(
            "abort",
            onExternalAbort,
            { once: true }
        );

        if (timeout > 0) {
            timer = setTimeout(() => {
                const error = new Error(
                    `Operation timed out after ${timeout}ms`
                );

                error.name = "TimeoutError";

                // Stop cancellation-aware operations.
                controller.abort(error);

                finish(reject, error);
            }, timeout);
        }

        if (externalSignal?.aborted) {
            onExternalAbort();
            return;
        }

        Promise.resolve()
            .then(() => operation(controller.signal))
            .then(
                (value) => finish(resolve, value),
                (error) => finish(reject, error)
            );
    });
}

/**
 * Executes an async operation with automatic retries.
 *
 * @param {Function} operation
 * @param {Object} userOptions
 * @returns {Promise<*>}
 */
export async function retry(operation, userOptions = {}) {
    if (typeof operation !== "function") {
        throw new TypeError("operation must be a function");
    }

    if (
        userOptions === null ||
        typeof userOptions !== "object" ||
        Array.isArray(userOptions)
    ) {
        throw new TypeError("options must be an object");
    }

    const options = {
        ...DEFAULT_OPTIONS,
        ...userOptions
    };

    validateOptions(options);

    let lastError;
    let attemptsMade = 0;

    for (
        let attempt = 1;
        attempt <= options.retries + 1;
        attempt++
    ) {
        if (options.signal?.aborted) {
            throw createAbortError();
        }

        attemptsMade = attempt;

        try {
            return await executeAttempt(
                operation,
                options.timeout,
                options.signal
            );
        } catch (error) {
            if (error.name === "AbortError") {
                throw error;
            }

            lastError = error;

            if (attempt > options.retries) {
                break;
            }

            let canRetry;

            try {
                canRetry = await options.shouldRetry(error, attempt);
            } catch (conditionError) {
                throw new RetryError("Retry condition failed", {
                    cause: conditionError,
                    attempts: attemptsMade,
                    retries: attemptsMade - 1,
                    lastError
                });
            }

            if (options.signal?.aborted) {
                throw createAbortError();
            }

            if (!canRetry) {
                break;
            }

            const delay = calculateDelay(attempt, options);

            if (options.onRetry) {
                try {
                    await options.onRetry({
                        error,
                        attempt,
                        nextAttempt: attempt + 1,
                        delay
                    });
                } catch (callbackError) {
                    throw new RetryError("Retry callback failed", {
                        cause: callbackError,
                        attempts: attemptsMade,
                        retries: attemptsMade - 1,
                        lastError
                    });
                }
            }

            await wait(delay, options.signal);
        }
    }

    throw new RetryError(
        `Operation failed after ${attemptsMade} attempts`,
        {
            cause: lastError,
            attempts: attemptsMade,
            retries: attemptsMade - 1,
            lastError
        }
    );
}

export default retry;

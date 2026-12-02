# RetryFlow

A lightweight and configurable async retry utility for JavaScript applications.

RetryFlow helps developers handle temporary failures in asynchronous operations with automatic retries, exponential backoff, jitter, timeouts, and cancellation support.

## Features

- Configurable retry attempts
- Fixed and exponential backoff strategies
- Optional random jitter
- Maximum delay configuration
- Operation timeout support
- AbortSignal-based cancellation
- Custom retry conditions
- Retry lifecycle callbacks
- Detailed error information through `RetryError`
- Zero runtime dependencies

## Installation

```bash
npm install @puneet2946/retryflow
```

## Quick Start

```javascript
import retry from "@puneet2946/retryflow";

const result = await retry(
  async () => {
    const response = await fetch("https://api.example.com/data");

    if (!response.ok) {
      throw new Error(`HTTP error: ${response.status}`);
    }

    return response.json();
  },
  {
    retries: 3,
    delay: 1000
  }
);

console.log(result);
```

If an operation fails, RetryFlow automatically retries it according to the configured options.

## Configuration

| Option | Type | Default | Description |
|---|---|---|---|
| `retries` | Number | `3` | Number of additional retry attempts |
| `delay` | Number | `1000` | Initial delay in milliseconds |
| `backoff` | String | `"exponential"` | `"fixed"` or `"exponential"` |
| `factor` | Number | `2` | Exponential backoff multiplier |
| `maxDelay` | Number | `Infinity` | Maximum delay between attempts |
| `jitter` | Boolean | `false` | Adds randomised delay |
| `timeout` | Number | `0` | Maximum duration of one attempt; `0` disables timeout |
| `signal` | AbortSignal | `undefined` | External cancellation signal |
| `shouldRetry` | Function | `() => true` | Determines whether an error should be retried |
| `onRetry` | Function | `undefined` | Callback executed before the next attempt |

## Backoff Strategies

### Fixed Backoff

Uses the same delay between every retry.

```javascript
await retry(operation, {
  retries: 3,
  delay: 1000,
  backoff: "fixed"
});
```

### Exponential Backoff

Increases the delay after each failed attempt.

```javascript
await retry(operation, {
  retries: 4,
  delay: 500,
  backoff: "exponential",
  factor: 2,
  maxDelay: 5000
});
```

## Conditional Retries

Use `shouldRetry` to decide whether a particular error should trigger another attempt.

```javascript
await retry(operation, {
  retries: 5,
  shouldRetry: (error) => error.message !== "Invalid credentials"
});
```

## Retry Callback

Use `onRetry` to monitor retry activity.

```javascript
await retry(operation, {
  retries: 3,
  delay: 1000,

  onRetry: ({ error, attempt, nextAttempt, delay }) => {
    console.log(`Attempt ${attempt} failed:`, error.message);
    console.log(`Next attempt: ${nextAttempt}`);
    console.log(`Waiting ${delay}ms`);
  }
});
```

## Timeout Support

Set a timeout for each individual operation attempt.

```javascript
await retry(operation, {
  retries: 2,
  timeout: 3000
});
```

A timed-out attempt is rejected with a `TimeoutError`.

**Note:** JavaScript cannot forcibly terminate arbitrary asynchronous work. RetryFlow aborts the signal passed to the operation and stops waiting for the timed-out attempt. Operations should respect the provided signal to support actual cancellation.

## Cancellation

RetryFlow supports external cancellation through `AbortController`.

```javascript
const controller = new AbortController();

const task = retry(
  async (signal) => {
    const response = await fetch(
      "https://api.example.com/data",
      { signal }
    );

    return response.json();
  },
  {
    retries: 5,
    delay: 1000,
    signal: controller.signal
  }
);

// Cancel the operation when required.
setTimeout(() => controller.abort(), 2000);

try {
  const result = await task;
  console.log(result);
} catch (error) {
  console.error(error);
}
```

Cancellation rejects the retry operation with an `AbortError`.

## Error Handling

RetryFlow exports a custom `RetryError` class.

```javascript
import retry, { RetryError } from "@puneet2946/retryflow";

try {
  await retry(operation, {
    retries: 3
  });
} catch (error) {
  if (error instanceof RetryError) {
    console.log("Attempts:", error.attempts);
    console.log("Retries:", error.retries);
    console.log("Last error:", error.lastError);
  }
}
```

`RetryError` provides:

- `attempts`: Total number of attempts made.
- `retries`: Number of retries performed.
- `lastError`: The last operation error.
- `cause`: The underlying error when available.

## Requirements

- Node.js 18 or higher.
- JavaScript ES Modules support.

## Development

Clone the repository:

```bash
git clone https://github.com/puneet2946/RetryFlow.git
cd RetryFlow
npm install
```

Run the test suite:

```bash
npm test
```

Run tests in watch mode:

```bash
npm run test:watch
```

## Project Structure

```text
retryflow/
├── src/
│   └── index.js
├── test/
│   └── index.test.js
├── README.md
├── package.json
└── .gitignore
```

## License

This project is licensed under the MIT License.

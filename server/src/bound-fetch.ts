const MARK = Symbol.for("muse.boundFetch");

type MarkedFetch = typeof fetch & { [MARK]?: boolean };

/**
 * Call the global fetch with its real receiver.
 * A bare `const f = fetch` or a default parameter `fetchImpl = fetch` throws
 * "Illegal invocation" on Workers when the compat flag is off.
 */
export function boundFetch(impl?: typeof fetch): typeof fetch {
  const chosen = (impl ?? globalThis.fetch) as MarkedFetch;
  if (chosen[MARK]) return chosen;
  return chosen.bind(globalThis);
}

/**
 * Replace the global fetch with a plain function so library code that stores
 * `fetch` (`fetchImpl = fetch`, `{ fetch }`) still calls it with the Workers receiver.
 */
export function installBoundFetch(): void {
  const current = globalThis.fetch as MarkedFetch | undefined;
  if (!current || current[MARK]) return;
  const bound = current.bind(globalThis);
  const wrapped = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    return bound(input, init);
  } as MarkedFetch;
  wrapped[MARK] = true;
  globalThis.fetch = wrapped;
}

installBoundFetch();

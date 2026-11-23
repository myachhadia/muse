/** Call the global fetch with its real receiver. A bare `const f = fetch` throws Illegal invocation on Workers. */
export function boundFetch(impl?: typeof fetch): typeof fetch {
  return impl ?? fetch.bind(globalThis);
}

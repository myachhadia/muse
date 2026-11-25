import { AsyncLocalStorage } from "node:async_hooks";

/** OAuth client that wrote a pick or is reading feedback. Never taken from tool input. */
export interface AgentStamp {
  clientId: string;
  name: string;
}

export interface AgentLookup {
  clientName?: string;
}

const CLIENT_ID_MAX = 200;
const AGENT_NAME_MAX = 120;

export function clampClientId(clientId: string): string | null {
  const trimmed = clientId.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, CLIENT_ID_MAX);
}

export function clampAgentName(name: string): string | null {
  const trimmed = name.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  return trimmed.slice(0, AGENT_NAME_MAX);
}

/** Hostname of a URL client id. Empty when the client id is not a URL. */
export function clientIdHost(clientId: string): string {
  try {
    return new URL(clientId.trim()).hostname;
  } catch {
    return "";
  }
}

/**
 * Registered client name, otherwise the client id's host.
 * A client id that is not a URL keeps its own text, trimmed to the name column.
 */
export function agentDisplayName(clientId: string, clientName?: string | null): string {
  const named = clientName ? clampAgentName(clientName) : null;
  if (named) return named;
  const host = clampAgentName(clientIdHost(clientId));
  if (host) return host;
  return clampClientId(clientId)?.slice(0, AGENT_NAME_MAX) ?? "";
}

export function storedAgent(input: { clientId: string; name?: string | null } | null | undefined): AgentStamp | null {
  if (!input?.clientId) return null;
  const clientId = clampClientId(input.clientId);
  const name = clampAgentName(agentDisplayName(input.clientId, input.name));
  if (!clientId || !name) return null;
  return { clientId, name };
}

interface AgentScope {
  clientId?: string;
  lookupClient?: (clientId: string) => Promise<AgentLookup | null>;
  /** One lookup for every tool call in this request. */
  resolved?: Promise<AgentStamp | null>;
}

const agentStorage = new AsyncLocalStorage<AgentScope>();

export function runWithAgentRequest<T>(
  scope: { clientId?: string; lookupClient?: AgentScope["lookupClient"] },
  fn: () => T,
): T {
  return agentStorage.run({ clientId: scope.clientId, lookupClient: scope.lookupClient }, fn);
}

/** The grant's client, with its name resolved at most once for this request. */
export function currentAgent(): Promise<AgentStamp | null> {
  const scope = agentStorage.getStore();
  if (!scope?.clientId?.trim()) return Promise.resolve(null);
  scope.resolved ??= resolveAgent(scope.clientId, scope.lookupClient);
  return scope.resolved;
}

async function resolveAgent(clientId: string, lookup?: AgentScope["lookupClient"]): Promise<AgentStamp | null> {
  let clientName: string | undefined;
  if (lookup) {
    try {
      const client = await lookup(clientId);
      clientName = client?.clientName;
    } catch {
      console.error(JSON.stringify({ message: "oauth client lookup failed" }));
    }
  }
  return storedAgent({ clientId, name: clientName });
}

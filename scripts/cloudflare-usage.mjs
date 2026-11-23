#!/usr/bin/env node
// Read Worker requests and KV operations for muse-mcp.
// Token: CLOUDFLARE_API_TOKEN with Analytics Read.
// Account: CLOUDFLARE_ACCOUNT_ID.
// The script prints counts only. It never prints the token or the account id.

const token = process.env.CLOUDFLARE_API_TOKEN || "";
const account = process.env.CLOUDFLARE_ACCOUNT_ID || "";
if (!token || !account) {
  console.error("Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. Analytics Read is enough.");
  process.exit(1);
}

const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
const query = `
  query MuseUsage($account: String!, $since: Time!) {
    viewer {
      accounts(filter: { accountTag: $account }) {
        workers: workersInvocationsAdaptive(
          limit: 1000
          filter: { datetime_geq: $since, scriptName: "muse-mcp" }
        ) {
          sum { requests errors }
          dimensions { date }
        }
      }
    }
  }
`;

const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
  method: "POST",
  headers: {
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
  },
  body: JSON.stringify({ query, variables: { account, since } }),
});

const payload = await response.json();
if (!response.ok || payload.errors?.length) {
  const message = payload.errors?.map((error) => error.message).join("; ") || `HTTP ${response.status}`;
  console.error(`Cloudflare analytics failed: ${message}`);
  console.error("KV operation totals are on the KV metrics page. This token can read Worker invocations when Analytics Read is granted.");
  process.exit(1);
}

const groups = payload.data?.viewer?.accounts?.[0]?.workers || [];
const rows = groups
  .map((group) => ({
    date: group.dimensions?.date || "",
    requests: group.sum?.requests || 0,
    errors: group.sum?.errors || 0,
  }))
  .sort((left, right) => right.date.localeCompare(left.date));

console.log(JSON.stringify({ script: "muse-mcp", since, days: rows }, null, 2));

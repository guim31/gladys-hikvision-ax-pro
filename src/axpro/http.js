// -----------------------------------------------------------------------------
// The HTTP seam of the client: Node's fetch, a 10-second timeout, no redirect
// followed, and the answer as plain data `{ status, headers, text }` (header
// names in lower case, `set-cookie` as a list).
// -----------------------------------------------------------------------------

export const REQUEST_TIMEOUT_MS = 10_000;

export async function httpRequest(url, { method = 'GET', headers = {}, body } = {}) {
  const response = await fetch(url, {
    method,
    headers,
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const plain = {};
  for (const [name, value] of response.headers) plain[name.toLowerCase()] = value;
  const cookies = response.headers.getSetCookie?.() ?? [];
  if (cookies.length > 0) plain['set-cookie'] = cookies;
  // A panel answer is a few kilobytes; cap what is kept in memory.
  const text = (await response.text()).slice(0, 2_000_000);
  return { status: response.status, headers: plain, text };
}

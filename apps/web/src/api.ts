const base = (import.meta.env.VITE_API_URL || "http://localhost:3000").replace(/\/$/, "");
// Backend currently exposes document keys only. There is no folder-FK endpoint or
// endpoint to enumerate current grantees, so folder rotation must stay blocked
// until Minh adds those routes (or documents a supported wrapped_keys query).
export const sharingApiCapabilities = { folderKeyRead: false, listActiveGrantees: false } as const;
export let authToken: string | null = sessionStorage.getItem("hoso.jwt");
export function clearSession() { authToken = null; sessionStorage.removeItem("hoso.jwt"); }
export function setSession(token: string) { authToken = token; sessionStorage.setItem("hoso.jwt", token); }
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (authToken) headers.set("Authorization", `Bearer ${authToken}`);
  if (!(init.body instanceof FormData) && init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(`${base}${path}`, { ...init, headers });
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
  return response.json() as Promise<T>;
}
export async function apiBytes(path: string): Promise<{ bytes: Uint8Array; hash: string | null }> {
  const token = authToken;
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetch(`${base}${path}`, { headers });
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`);
  return { bytes: new Uint8Array(await response.arrayBuffer()), hash: response.headers.get("X-Cipher-Hash") };
}

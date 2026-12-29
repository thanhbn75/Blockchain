const base = (import.meta.env.VITE_API_URL || "http://localhost:3000").replace(/\/$/, "");
export const sharingApiCapabilities = { folderKeyRead: true, listActiveGrantees: true } as const;
export type ApiWrappedKey = { targetType: "FOLDER" | "DOCUMENT"; targetId: string; recipient: string; keyEpoch: number; payload: Record<string, string> };
export type DocumentKeyBundle = {
  docId: string;
  folderId: string;
  version: { versionNo: number | null; keyEpoch: number; status: string; cipherHash: string };
  wrappedDek: Record<string, string>;
  directKey: ApiWrappedKey | null;
  wrappedDocumentKey: ApiWrappedKey | null;
  folderKey: ApiWrappedKey | null;
};
export type ActiveRecipient = { address: string; role: number; expiresAt: string; sources: ("FOLDER" | "DOCUMENT")[] };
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

export function getDocumentKeys(docId: string, version?: number) {
  return api<DocumentKeyBundle>(`/documents/${docId}/keys${version ? `?version=${version}` : ""}`);
}
export function getFolderKeys(folderId: string) {
  return api<{ folderId: string; keys: ApiWrappedKey[]; current: ApiWrappedKey | null }>(`/folders/${folderId}/keys`);
}
export function saveOwnerFolderKey(folderId: string, keyEpoch: number, payload: Record<string, string>) {
  return api(`/folders/${folderId}/keys`, { method: "PUT", body: JSON.stringify({ keyEpoch, payload }) });
}
export function getActiveRecipients(targetType: "DOCUMENT" | "FOLDER", targetId: string) {
  const path = targetType === "DOCUMENT" ? `/documents/${targetId}/recipients` : `/folders/${targetId}/recipients`;
  return api<{ items: ActiveRecipient[]; indexedAt: string; verifiedAgainstChain: boolean }>(path);
}
export function saveWrappedShare(targetType: "DOCUMENT" | "FOLDER", targetId: string, recipient: string, keyEpoch: number, payload: Record<string, string>) {
  return api(`/shares`, { method: "POST", body: JSON.stringify({ targetType, targetId, recipient, keyEpoch, payload }) });
}

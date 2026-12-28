const subtle = globalThis.crypto.subtle;
const encoder = new TextEncoder();

function toBufferSource(value: Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(value);
}

export type WrappedKey = { iv: Uint8Array; ciphertext: Uint8Array };
export type RecipientWrappedKey = WrappedKey & { ephemeralPublicKey: Uint8Array };

export async function createAesKey(extractable = true): Promise<CryptoKey> {
  return subtle.generateKey({ name: "AES-GCM", length: 256 }, extractable, ["encrypt", "decrypt"]);
}

export async function createFolderKey(extractable = true): Promise<CryptoKey> { return createAesKey(extractable); }
export async function createDocumentKey(extractable = true): Promise<CryptoKey> { return createAesKey(extractable); }
export async function createFileKey(extractable = true): Promise<CryptoKey> { return createAesKey(extractable); }

function bytes(value: ArrayBuffer | Uint8Array): Uint8Array {
  return value instanceof Uint8Array ? value : new Uint8Array(value);
}

export async function wrapKey(wrappingKey: CryptoKey, keyToWrap: CryptoKey): Promise<WrappedKey> {
  const raw = await subtle.exportKey("raw", keyToWrap);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await subtle.encrypt({ name: "AES-GCM", iv: toBufferSource(iv) }, wrappingKey, raw);
  return { iv, ciphertext: new Uint8Array(ciphertext) };
}

export async function unwrapKey(wrappingKey: CryptoKey, wrapped: WrappedKey): Promise<CryptoKey> {
  const raw = await subtle.decrypt({ name: "AES-GCM", iv: toBufferSource(wrapped.iv) }, wrappingKey, toBufferSource(wrapped.ciphertext));
  return subtle.importKey("raw", raw, { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
}

export async function createX25519KeyPair(extractable = true): Promise<CryptoKeyPair> {
  return (await subtle.generateKey({ name: "X25519" }, extractable, ["deriveBits"])) as CryptoKeyPair;
}

async function recipientAesKey(privateKey: CryptoKey, peerPublicKey: CryptoKey, salt: Uint8Array): Promise<CryptoKey> {
  const sharedBits = await subtle.deriveBits({ name: "X25519", public: peerPublicKey }, privateKey, 256);
  const material = await subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: toBufferSource(salt), info: toBufferSource(encoder.encode("HSV1 recipient key wrap")) }, material,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function wrapKeyForRecipient(recipientPublicKey: CryptoKey, keyToWrap: CryptoKey): Promise<RecipientWrappedKey> {
  const ephemeral = await createX25519KeyPair(true);
  const ephemeralPublicKey = new Uint8Array(await subtle.exportKey("raw", ephemeral.publicKey));
  const recipientPublicRaw = new Uint8Array(await subtle.exportKey("raw", recipientPublicKey));
  const salt = await sha256(toBufferSource(concat(ephemeralPublicKey, recipientPublicRaw)));
  const derived = await recipientAesKey(ephemeral.privateKey, recipientPublicKey, salt);
  return { ...(await wrapKey(derived, keyToWrap)), ephemeralPublicKey };
}

export async function unwrapKeyForRecipient(recipientPrivateKey: CryptoKey, recipientPublicKey: CryptoKey, wrapped: RecipientWrappedKey): Promise<CryptoKey> {
  const ephemeralPublic = await subtle.importKey("raw", toBufferSource(wrapped.ephemeralPublicKey), { name: "X25519" }, false, []);
  const recipientPublicRaw = new Uint8Array(await subtle.exportKey("raw", recipientPublicKey));
  const salt = await sha256(toBufferSource(concat(wrapped.ephemeralPublicKey, recipientPublicRaw)));
  return unwrapKey(await recipientAesKey(recipientPrivateKey, ephemeralPublic, salt), wrapped);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; }
  return result;
}

function docIdBytes(docId: string | Uint8Array): Uint8Array {
  if (docId instanceof Uint8Array) return docId;
  const hex = docId.startsWith("0x") ? docId.slice(2) : docId;
  if (!/^(?:[0-9a-fA-F]{2})+$/.test(hex)) throw new TypeError("docId must be even-length hex or bytes");
  return Uint8Array.from(hex.match(/../g)!, (part) => Number.parseInt(part, 16));
}

const MAGIC = encoder.encode("HSV1");
export async function encryptFile(fileKey: CryptoKey, plaintext: BufferSource, docId: string | Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await subtle.encrypt({ name: "AES-GCM", iv: toBufferSource(iv), additionalData: toBufferSource(docIdBytes(docId)), tagLength: 128 }, fileKey, plaintext);
  return concat(MAGIC, iv, new Uint8Array(ciphertext));
}

export async function decryptFile(fileKey: CryptoKey, encrypted: BufferSource, docId: string | Uint8Array): Promise<Uint8Array> {
  const input = bytes(encrypted as ArrayBuffer | Uint8Array);
  if (input.length < 32 || MAGIC.some((v, i) => input[i] !== v)) throw new Error("Invalid HSV1 file");
  const plaintext = await subtle.decrypt({ name: "AES-GCM", iv: toBufferSource(input.slice(4, 16)), additionalData: toBufferSource(docIdBytes(docId)), tagLength: 128 }, fileKey, toBufferSource(input.slice(16)));
  return new Uint8Array(plaintext);
}

export async function sha256(data: ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  const source = data instanceof ArrayBuffer ? data : toBufferSource(data);
  return new Uint8Array(await subtle.digest("SHA-256", source));
}

export async function encryptPrivateKeyBackup(privateKey: CryptoKey, password: string, iterations = 600_000): Promise<Uint8Array> {
  if (iterations < 600_000) throw new RangeError("PBKDF2 must use at least 600,000 iterations");
  const raw = await subtle.exportKey("pkcs8", privateKey);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const material = await subtle.importKey("raw", toBufferSource(encoder.encode(password)), "PBKDF2", false, ["deriveKey"]);
  const key = await subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: toBufferSource(salt), iterations }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const encrypted = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv: toBufferSource(iv) }, key, raw));
  const header = new Uint8Array([72, 83, 66, 49, ...new Uint8Array(new Uint32Array([iterations]).buffer)]);
  return concat(header, salt, iv, encrypted);
}

export async function restorePrivateKeyBackup(backup: ArrayBuffer | Uint8Array, password: string): Promise<CryptoKey> {
  const input = bytes(backup as ArrayBuffer | Uint8Array);
  if (input.length < 48 || input[0] !== 72 || input[1] !== 83 || input[2] !== 66 || input[3] !== 49) throw new Error("Invalid key backup");
  const iterations = new DataView(input.buffer, input.byteOffset + 4, 4).getUint32(0, true);
  if (iterations < 600_000) throw new Error("Unsafe backup parameters");
  const salt = input.slice(8, 24), iv = input.slice(24, 36);
  const material = await subtle.importKey("raw", toBufferSource(encoder.encode(password)), "PBKDF2", false, ["deriveKey"]);
  const key = await subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: toBufferSource(salt), iterations }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const raw = await subtle.decrypt({ name: "AES-GCM", iv: toBufferSource(iv) }, key, toBufferSource(input.slice(36)));
  return subtle.importKey("pkcs8", raw, { name: "X25519" }, false, ["deriveBits"]);
}

import { describe, expect, it } from "vitest";
import { createFileKey, createX25519KeyPair, decryptFile, encryptFile, sha256, unwrapKey, wrapKey, wrapKeyForRecipient, unwrapKeyForRecipient, encryptPrivateKeyBackup, restorePrivateKeyBackup } from "./index";

describe("HSV1 crypto", () => {
  const docId = `0x${"12".repeat(32)}`;
  const message = new TextEncoder().encode("sample medical record");

  it("decrypts a file and wraps a key", async () => {
    const fileKey = await createFileKey();
    const wrappingKey = await createFileKey();
    const valid = await wrapKey(wrappingKey, fileKey);
    const restored = await unwrapKey(wrappingKey, valid);
    const encrypted = await encryptFile(restored, message, docId);
    expect(new TextDecoder().decode(await decryptFile(restored, encrypted, docId))).toBe("sample medical record");
    expect(valid.ciphertext.length).toBeGreaterThan(0);
  });

  it("rejects a wrong key, wrong docId, and a changed byte", async () => {
    const key = await createFileKey();
    const wrongKey = await createFileKey();
    const encrypted = await encryptFile(key, message, docId);
    await expect(decryptFile(wrongKey, encrypted, docId)).rejects.toThrow();
    await expect(decryptFile(key, encrypted, `0x${"13".repeat(32)}`)).rejects.toThrow();
    const changed = encrypted.slice(); changed[changed.length - 1] ^= 1;
    await expect(decryptFile(key, changed, docId)).rejects.toThrow();
  });

  it("hashes the full encrypted file", async () => {
    const encrypted = await encryptFile(await createFileKey(), message, docId);
    expect((await sha256(encrypted)).length).toBe(32);
  });

  it("wraps a key to an X25519 recipient and restores it", async () => {
    const recipient = await createX25519KeyPair(true);
    const original = await createFileKey();
    const wrapped = await wrapKeyForRecipient(recipient.publicKey, original);
    const restored = await unwrapKeyForRecipient(recipient.privateKey, recipient.publicKey, wrapped);
    const encrypted = await encryptFile(original, message, docId);
    expect(new TextDecoder().decode(await decryptFile(restored, encrypted, docId))).toBe("sample medical record");
  });

  it("encrypts and restores an X25519 private-key backup", async () => {
    const pair = await createX25519KeyPair(true);
    const backup = await encryptPrivateKeyBackup(pair.privateKey, "test password");
    const restored = await restorePrivateKeyBackup(backup, "test password");
    const wrapped = await wrapKeyForRecipient(pair.publicKey, await createFileKey());
    const opened = await unwrapKeyForRecipient(restored, pair.publicKey, wrapped);
    expect(opened.algorithm.name).toBe("AES-GCM");
    await expect(restorePrivateKeyBackup(backup, "wrong password")).rejects.toThrow();
  });
});

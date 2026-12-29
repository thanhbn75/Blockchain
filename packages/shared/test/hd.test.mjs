import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ETHEREUM_BASE_PATH,
  BITCOIN_SIGNET_BASE_PATH,
  DEFAULT_OWNERSHIP_CLAIM_DOMAIN_NAME,
  DEFAULT_OWNERSHIP_CLAIM_DOMAIN_VERSION,
  OWNERSHIP_CLAIM_TYPES,
  deriveDemoAddresses,
  generateDemoMnemonic,
  signOwnershipClaim,
  verifyOwnershipClaim,
} from "@hoso/shared/hd";

test("HD subpath exports the expected base paths", () => {
  assert.equal(ETHEREUM_BASE_PATH, "m/44'/60'/0'/0");
  assert.equal(BITCOIN_SIGNET_BASE_PATH, "m/84'/1'/0'/0");
});

test("HD subpath exports the OwnershipClaim description", () => {
  assert.equal(DEFAULT_OWNERSHIP_CLAIM_DOMAIN_NAME, "RecordRegistry");
  assert.equal(DEFAULT_OWNERSHIP_CLAIM_DOMAIN_VERSION, "1");
  assert.deepEqual(OWNERSHIP_CLAIM_TYPES, {
    OwnershipClaim: [
      { name: "docId", type: "bytes32" },
      { name: "cipherHash", type: "bytes32" },
    ],
  });
});

test("demo mnemonic derives deterministic Ethereum and Signet addresses", () => {
  const mnemonic = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
  const first = deriveDemoAddresses(mnemonic, 2);
  const second = deriveDemoAddresses(mnemonic, 2);
  assert.equal(first.ethereum[0].address.toLowerCase(), "0x9858effd232b4033e47d90003d41ec34ecaeda94");
  assert.deepEqual(first, second);
  assert.match(first.bitcoinSignet[0].address, /^tb1q/);
  assert.equal(generateDemoMnemonic(12).split(" ").length, 12);
});

test("OwnershipClaim signs and verifies EIP-712 data", async () => {
  const mnemonic = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
  const claim = { docId: `0x${"01".repeat(32)}`, cipherHash: `0x${"02".repeat(32)}` };
  const domain = { name: "RecordRegistry", version: "1", chainId: 31337, verifyingContract: `0x${"11".repeat(20)}` };
  const signed = await signOwnershipClaim(mnemonic, 0, claim, domain);
  assert.equal((await verifyOwnershipClaim(claim, domain, signed.signature, signed.address)).valid, true);
  assert.equal((await verifyOwnershipClaim({ ...claim, cipherHash: `0x${"03".repeat(32)}` }, domain, signed.signature, signed.address)).valid, false);
});

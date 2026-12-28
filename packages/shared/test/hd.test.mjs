import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ETHEREUM_BASE_PATH,
  BITCOIN_SIGNET_BASE_PATH,
  DEFAULT_OWNERSHIP_CLAIM_DOMAIN_NAME,
  DEFAULT_OWNERSHIP_CLAIM_DOMAIN_VERSION,
  OWNERSHIP_CLAIM_TYPES,
} from "@hoso/shared/hd";

test("HD subpath exports the expected base paths", () => {
  assert.equal(ETHEREUM_BASE_PATH, "m/44'/60'/0'/0");
  assert.equal(BITCOIN_SIGNET_BASE_PATH, "m/84'/1'/0'/0");
});

test("HD subpath exports the provisional claim description", () => {
  assert.equal(DEFAULT_OWNERSHIP_CLAIM_DOMAIN_NAME, "RecordRegistry");
  assert.equal(DEFAULT_OWNERSHIP_CLAIM_DOMAIN_VERSION, "1");
  assert.deepEqual(OWNERSHIP_CLAIM_TYPES, {
    OwnershipClaim: [
      { name: "docId", type: "bytes32" },
      { name: "cipherHash", type: "bytes32" },
    ],
  });
});

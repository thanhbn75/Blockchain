import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { encodeErrorResult, encodeFunctionData, getAbiItem } from "viem";
import { recordRegistryAbi, RECORD_REGISTRY_ABI } from "@hoso/shared/abi";
import { RECORD_REGISTRY_ERRORS, RECORD_ROLES } from "@hoso/shared/types";
import { recordTypes } from "@hoso/shared";

const SAMPLE_ID = `0x${"11".repeat(32)}` as const;
const SAMPLE_DOC_ID = `0x${"22".repeat(32)}` as const;
const SAMPLE_HASH = `0x${"33".repeat(32)}` as const;
const SAMPLE_ADDR = "0x1111111111111111111111111111111111111111" as const;

describe("IRecordRegistry exported ABI", () => {
  it("exports identical ABI constant and JSON artifact", async () => {
    assert.equal(RECORD_REGISTRY_ABI, recordRegistryAbi);
    assert.equal(recordRegistryAbi.length, 24);
    assert.deepEqual(recordTypes, ["MEDICAL", "ACADEMIC", "LEGAL", "FINANCE"]);

    const jsonPath = path.resolve(import.meta.dirname, "../../shared/src/recordRegistry.abi.json");
    const jsonAbi = JSON.parse(await readFile(jsonPath, "utf8")) as unknown[];
    assert.deepEqual(jsonAbi, recordRegistryAbi);

    const contractArtifactPath = path.resolve(
      import.meta.dirname,
      "../artifacts/contracts/RecordRegistry.sol/RecordRegistry.json",
    );
    const contractArtifact = JSON.parse(await readFile(contractArtifactPath, "utf8")) as { abi: unknown[] };
    assert.deepEqual(contractArtifact.abi, recordRegistryAbi);
  });

  it("includes all 7 custom errors and encodes them via viem", () => {
    const errors = recordRegistryAbi.filter((item) => item.type === "error").map((item) => item.name);
    assert.deepEqual([...errors].sort(), [...RECORD_REGISTRY_ERRORS].sort());

    for (const errorName of RECORD_REGISTRY_ERRORS) {
      const encoded = encodeErrorResult({ abi: recordRegistryAbi, errorName });
      assert.match(encoded, /^0x[0-9a-f]{8}$/);
    }
  });

  it("includes all 7 events and 10 functions from docs/README.md", () => {
    const expectedEvents = [
      "FolderRegistered",
      "DocumentRegistered",
      "VersionAdded",
      "AccessGranted",
      "FolderAccessGranted",
      "AccessRevoked",
      "FolderAccessRevoked",
    ] as const;
    const expectedFunctions = [
      "registerFolder",
      "registerDocument",
      "addVersion",
      "grantAccess",
      "grantFolderAccess",
      "revokeAccess",
      "revokeFolderAccess",
      "getRole",
      "hasAccess",
      "getVersion",
    ] as const;

    for (const name of expectedEvents) {
      assert.ok(getAbiItem({ abi: recordRegistryAbi, name }), `Missing event ${name}`);
    }
    for (const name of expectedFunctions) {
      assert.ok(getAbiItem({ abi: recordRegistryAbi, name }), `Missing function ${name}`);
    }
  });

  it("encodes all interface calls cleanly with viem and shared Role enum", () => {
    assert.equal(RECORD_ROLES.NONE, 0);
    assert.equal(RECORD_ROLES.VIEW, 1);
    assert.equal(RECORD_ROLES.EDIT, 2);

    const encodedCalls = [
      encodeFunctionData({ abi: recordRegistryAbi, functionName: "registerFolder", args: [SAMPLE_ID] }),
      encodeFunctionData({
        abi: recordRegistryAbi,
        functionName: "registerDocument",
        args: [SAMPLE_DOC_ID, SAMPLE_ID, SAMPLE_HASH],
      }),
      encodeFunctionData({ abi: recordRegistryAbi, functionName: "addVersion", args: [SAMPLE_DOC_ID, SAMPLE_HASH] }),
      encodeFunctionData({
        abi: recordRegistryAbi,
        functionName: "grantAccess",
        args: [SAMPLE_DOC_ID, SAMPLE_ADDR, RECORD_ROLES.VIEW, 0n],
      }),
      encodeFunctionData({
        abi: recordRegistryAbi,
        functionName: "grantFolderAccess",
        args: [SAMPLE_ID, SAMPLE_ADDR, RECORD_ROLES.EDIT, 1_800_000_000n],
      }),
      encodeFunctionData({ abi: recordRegistryAbi, functionName: "revokeAccess", args: [SAMPLE_DOC_ID, SAMPLE_ADDR] }),
      encodeFunctionData({ abi: recordRegistryAbi, functionName: "revokeFolderAccess", args: [SAMPLE_ID, SAMPLE_ADDR] }),
      encodeFunctionData({ abi: recordRegistryAbi, functionName: "getRole", args: [SAMPLE_DOC_ID, SAMPLE_ADDR] }),
      encodeFunctionData({
        abi: recordRegistryAbi,
        functionName: "hasAccess",
        args: [SAMPLE_DOC_ID, SAMPLE_ADDR, RECORD_ROLES.VIEW],
      }),
      encodeFunctionData({ abi: recordRegistryAbi, functionName: "getVersion", args: [SAMPLE_DOC_ID, 1] }),
    ];

    for (const calldata of encodedCalls) {
      assert.match(calldata, /^0x[0-9a-f]+$/);
    }
  });
});

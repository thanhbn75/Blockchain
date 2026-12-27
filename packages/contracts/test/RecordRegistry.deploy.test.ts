import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { getAddress } from "viem";
import RecordRegistryModule from "../ignition/modules/RecordRegistry.js";
import { extractDeploymentFromJournal, upsertDeploymentFile } from "../scripts/deployments.js";

describe("RecordRegistry Ignition deployment", async function () {
  it("deploys RecordRegistry cleanly through the Ignition module", async () => {
    const { ignition } = await network.create();
    const { recordRegistry } = await ignition.deploy(RecordRegistryModule);

    assert.match(recordRegistry.address, /^0x[0-9a-fA-F]{40}$/);
    assert.equal(getAddress(recordRegistry.address), getAddress(recordRegistry.address));
  });

  it("extracts deployment metadata from an Ignition journal and upserts deployments.json by chainId", async () => {
    const sampleJournal = [
      JSON.stringify({ chainId: 11155111, type: "DEPLOYMENT_INITIALIZE" }),
      JSON.stringify({
        type: "TRANSACTION_CONFIRM",
        futureId: "RecordRegistryModule#RecordRegistry",
        hash: `0x${"aa".repeat(32)}`,
        receipt: {
          blockNumber: 8123456,
          contractAddress: "0x1111111111111111111111111111111111111111",
          status: "SUCCESS",
        },
      }),
    ].join("\n");

    const extracted = extractDeploymentFromJournal(sampleJournal);
    assert.deepEqual(extracted, {
      address: "0x1111111111111111111111111111111111111111",
      deployBlock: 8123456,
      txHash: `0x${"aa".repeat(32)}`,
    });

    const tempDir = await mkdtemp(path.join(os.tmpdir(), "hoso-deploy-test-"));
    try {
      const targetFile = path.join(tempDir, "deployments.json");
      await upsertDeploymentFile(targetFile, {
        contractName: "RecordRegistry",
        address: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
        chainId: 31337,
        deployBlock: 1,
        network: "localhost",
      });

      const updated = await upsertDeploymentFile(targetFile, {
        contractName: "RecordRegistry",
        address: extracted.address,
        chainId: 11155111,
        deployBlock: extracted.deployBlock,
        network: "sepolia",
        txHash: extracted.txHash,
      });

      assert.equal(updated["31337"]?.deployBlock, 1);
      assert.equal(updated["11155111"]?.address, extracted.address);
      assert.equal(updated["11155111"]?.chainId, 11155111);
      assert.equal(updated["11155111"]?.deployBlock, 8123456);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

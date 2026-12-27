import path from "node:path";
import { fileURLToPath } from "node:url";
import { network } from "hardhat";
import type { AddressHex, ContractDeployment } from "@hoso/shared/types";
import RecordRegistryModule from "../ignition/modules/RecordRegistry.js";
import { readIgnitionJournalDeployment, upsertDeploymentFile } from "./deployments.js";

async function main(): Promise<void> {
  const { ignition, networkName, viem } = await network.create();
  const publicClient = await viem.getPublicClient();
  const chainId = await publicClient.getChainId();

  console.log(`Deploying RecordRegistry via Ignition on "${networkName}" (chainId: ${chainId})...`);
  const { recordRegistry } = await ignition.deploy(RecordRegistryModule);

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const contractsRoot = path.resolve(scriptDir, "..");
  const deploymentsPath = path.resolve(contractsRoot, "../shared/deployments.json");

  const journalInfo = await readIgnitionJournalDeployment(contractsRoot, chainId);
  const deployBlock = journalInfo?.deployBlock ?? Number(await publicClient.getBlockNumber());

  const entry: ContractDeployment = {
    contractName: "RecordRegistry",
    address: recordRegistry.address as AddressHex,
    chainId,
    deployBlock,
    network: networkName,
    ...(journalInfo?.txHash ? { txHash: journalInfo.txHash } : {}),
    deployedAt: new Date().toISOString(),
  };

  await upsertDeploymentFile(deploymentsPath, entry);
  console.log(
    `Recorded deployment to ${path.relative(contractsRoot, deploymentsPath)}:`,
    JSON.stringify(entry, null, 2),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

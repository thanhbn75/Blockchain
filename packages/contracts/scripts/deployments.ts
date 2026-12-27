import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AddressHex, Bytes32Hex, ContractDeployment, DeploymentMap } from "@hoso/shared/types";

interface JournalConfirmEntry {
  type?: string;
  futureId?: string;
  hash?: string;
  receipt?: {
    blockNumber?: number;
    contractAddress?: string;
    status?: string;
  };
}

export interface JournalDeploymentInfo {
  address: AddressHex;
  deployBlock: number;
  txHash: Bytes32Hex;
}

/**
 * Extracts the latest confirmed deployment address, block number, and tx hash
 * for a given Ignition future from a `journal.jsonl` string.
 */
export function extractDeploymentFromJournal(
  journalContent: string,
  futureId = "RecordRegistryModule#RecordRegistry",
): JournalDeploymentInfo | undefined {
  let latest: JournalDeploymentInfo | undefined;

  for (const rawLine of journalContent.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const entry = JSON.parse(line) as JournalConfirmEntry;
    if (
      entry.type === "TRANSACTION_CONFIRM" &&
      entry.futureId === futureId &&
      entry.receipt?.status === "SUCCESS" &&
      typeof entry.receipt.blockNumber === "number" &&
      typeof entry.receipt.contractAddress === "string" &&
      typeof entry.hash === "string"
    ) {
      latest = {
        address: entry.receipt.contractAddress as AddressHex,
        deployBlock: entry.receipt.blockNumber,
        txHash: entry.hash as Bytes32Hex,
      };
    }
  }

  return latest;
}

/**
 * Reads an Ignition chain journal if it exists on disk and extracts deployment details.
 */
export async function readIgnitionJournalDeployment(
  contractsRoot: string,
  chainId: number,
  futureId = "RecordRegistryModule#RecordRegistry",
): Promise<JournalDeploymentInfo | undefined> {
  const journalPath = path.join(contractsRoot, "ignition", "deployments", `chain-${chainId}`, "journal.jsonl");
  try {
    const content = await readFile(journalPath, "utf8");
    return extractDeploymentFromJournal(content, futureId);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

/**
 * Upserts a deployment entry keyed by `chainId` in `packages/shared/deployments.json`.
 */
export async function upsertDeploymentFile(
  filePath: string,
  deployment: ContractDeployment,
): Promise<DeploymentMap> {
  let current: DeploymentMap = {};
  try {
    const raw = await readFile(filePath, "utf8");
    if (raw.trim().length > 0) {
      current = JSON.parse(raw) as DeploymentMap;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
  }

  current[String(deployment.chainId)] = deployment;
  await writeFile(filePath, `${JSON.stringify(current, null, 2)}\n`, "utf8");
  return current;
}

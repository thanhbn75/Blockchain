import { Buffer } from "buffer";
import * as bitcoin from "bitcoinjs-lib";
import { english, generateMnemonic as generateBip39Mnemonic, mnemonicToAccount } from "viem/accounts";
import { recoverTypedDataAddress } from "viem";

const globalWithBuffer = globalThis as typeof globalThis & { Buffer?: typeof Buffer };
globalWithBuffer.Buffer ??= Buffer;

/** BIP-44 Ethereum path with the address index appended. */
export const ETHEREUM_BASE_PATH = "m/44'/60'/0'/0";
/** BIP-84 testnet path used by Bitcoin Signet. */
export const BITCOIN_SIGNET_BASE_PATH = "m/84'/1'/0'/0";
export const DEFAULT_OWNERSHIP_CLAIM_DOMAIN_NAME = "RecordRegistry";
export const DEFAULT_OWNERSHIP_CLAIM_DOMAIN_VERSION = "1";
export const OWNERSHIP_CLAIM_TYPES = {
  OwnershipClaim: [
    { name: "docId", type: "bytes32" },
    { name: "cipherHash", type: "bytes32" },
  ],
} as const;

export type MnemonicWordCount = 12 | 24;
export interface DerivedAddress { index: number; address: string; path: string }
export interface DerivedEthereumAddress extends DerivedAddress { address: `0x${string}` }
export interface OwnershipClaim { docId: `0x${string}`; cipherHash: `0x${string}` }
export interface OwnershipClaimDomain { name: string; version: string; chainId: number; verifyingContract: `0x${string}` }
export interface VerifyOwnershipClaimResult { valid: boolean; signer: `0x${string}` | null }

/** Uses the audited BIP-39 implementation re-exported by viem. Do not persist or log this value. */
export function generateDemoMnemonic(wordCount: MnemonicWordCount = 12): string {
  return generateBip39Mnemonic(english, wordCount === 12 ? 128 : 256);
}

/** Validates the mnemonic and derives the requested Ethereum account using viem's BIP-32 implementation. */
export function deriveEthereumAddress(mnemonic: string, index: number): DerivedEthereumAddress {
  assertIndex(index);
  const path = `${ETHEREUM_BASE_PATH}/${index}`;
  const account = mnemonicToAccount(mnemonic, { path: path as `m/44'/60'/${string}` });
  return { index, path, address: account.address };
}

/** Derives a native SegWit `tb1` address. Signet uses Bitcoin's testnet address parameters. */
export function deriveBitcoinSignetAddress(mnemonic: string, index: number): DerivedAddress {
  assertIndex(index);
  const path = `${BITCOIN_SIGNET_BASE_PATH}/${index}`;
  const account = mnemonicToAccount(mnemonic, { path: path as `m/44'/60'/${string}` });
  const publicKey = account.getHdKey().publicKey;
  if (!publicKey) throw new Error("Could not derive a Bitcoin public key");
  const payment = bitcoin.payments.p2wpkh({ pubkey: Buffer.from(publicKey) as never, network: bitcoin.networks.testnet });
  if (!payment.address) throw new Error("Could not encode the Bitcoin Signet address");
  return { index, path, address: payment.address };
}

export function deriveDemoAddresses(mnemonic: string, count = 3): { ethereum: DerivedEthereumAddress[]; bitcoinSignet: DerivedAddress[] } {
  if (!Number.isInteger(count) || count < 1 || count > 20) throw new RangeError("Address count must be between 1 and 20");
  return {
    ethereum: Array.from({ length: count }, (_, index) => deriveEthereumAddress(mnemonic, index)),
    bitcoinSignet: Array.from({ length: count }, (_, index) => deriveBitcoinSignetAddress(mnemonic, index)),
  };
}

export async function signOwnershipClaim(mnemonic: string, index: number, claim: OwnershipClaim, domain: OwnershipClaimDomain) {
  assertIndex(index);
  const account = mnemonicToAccount(mnemonic, { path: `${ETHEREUM_BASE_PATH}/${index}` });
  const signature = await account.signTypedData({
    domain,
    types: OWNERSHIP_CLAIM_TYPES,
    primaryType: "OwnershipClaim",
    message: claim,
  });
  return { address: account.address, signature };
}

export async function verifyOwnershipClaim(
  claim: OwnershipClaim,
  domain: OwnershipClaimDomain,
  signature: `0x${string}`,
  expectedSigner?: `0x${string}`,
): Promise<VerifyOwnershipClaimResult> {
  try {
    const signer = await recoverTypedDataAddress({
      domain,
      types: OWNERSHIP_CLAIM_TYPES,
      primaryType: "OwnershipClaim",
      message: claim,
      signature,
    });
    return { valid: !expectedSigner || signer.toLowerCase() === expectedSigner.toLowerCase(), signer };
  } catch {
    return { valid: false, signer: null };
  }
}

function assertIndex(index: number) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= 2 ** 31) throw new RangeError("HD address index is out of range");
}

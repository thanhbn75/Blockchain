import { ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createPublicClient, http, parseAbi, type Address, type Hex } from 'viem';

// Keep synchronized with IRecordRegistry ABI exported by packages/shared when it becomes available.
export const REGISTRY_ABI = parseAbi([
  'function hasAccess(bytes32 docId, address user, uint8 required) view returns (bool)',
  'function getVersion(bytes32 docId, uint32 version) view returns (bytes32 cipherHash, address author, uint64 createdAt)',
  'event FolderRegistered(bytes32 indexed folderId, address indexed owner)',
  'event DocumentRegistered(bytes32 indexed docId, bytes32 indexed folderId, address indexed owner, bytes32 cipherHash)',
  'event VersionAdded(bytes32 indexed docId, uint32 version, bytes32 cipherHash, address indexed author)',
  'event AccessGranted(bytes32 indexed docId, address indexed grantee, uint8 role, uint64 expiresAt)',
  'event FolderAccessGranted(bytes32 indexed folderId, address indexed grantee, uint8 role, uint64 expiresAt)',
  'event AccessRevoked(bytes32 indexed docId, address indexed grantee)',
  'event FolderAccessRevoked(bytes32 indexed folderId, address indexed grantee)',
]);

@Injectable()
export class ChainService {
  readonly client;
  readonly address: Address | undefined;
  constructor(config: ConfigService) {
    const rpc = config.get<string>('RPC_URL');
    const address = config.get<string>('CONTRACT_ADDRESS');
    if (rpc) this.client = createPublicClient({ transport: http(rpc) });
    if (address && /^0x[\da-fA-F]{40}$/.test(address)) this.address = address as Address;
  }

  async requireAccess(docId: string, account: string, required: 1 | 2 = 1) {
    if (!this.client || !this.address) throw new ServiceUnavailableException('On-chain access service is not configured');
    try {
      const allowed = await this.hasAccess(docId, account, required);
      if (!allowed) throw new ForbiddenException('On-chain access denied');
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      throw new ServiceUnavailableException('Could not verify on-chain access');
    }
  }

  async hasAccess(docId: string, account: string, required: 1 | 2 = 1): Promise<boolean> {
    if (!this.client || !this.address) throw new ServiceUnavailableException('On-chain access service is not configured');
    try {
      return await this.client.readContract({ address: this.address, abi: REGISTRY_ABI, functionName: 'hasAccess', args: [docId as Hex, account as Address, required] });
    } catch {
      throw new ServiceUnavailableException('Could not verify on-chain access');
    }
  }
}

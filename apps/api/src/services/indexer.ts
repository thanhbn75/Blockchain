import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { parseEventLogs } from 'viem';
import { DbService } from './db';
import { ChainService, REGISTRY_ABI } from './chain';
import { Cron, CronExpression } from '@nestjs/schedule';

@Injectable()
export class IndexerService {
  private readonly logger = new Logger(IndexerService.name);
  private busy = false;
  constructor(private db: DbService, private chain: ChainService, private config: ConfigService) {}

  @Cron(CronExpression.EVERY_30_SECONDS)
  async scheduledSync() { await this.sync().catch(error => this.logger.error(`Indexer sync failed: ${error.message}`)); }

  async sync() {
    if (this.busy || !this.chain.client || !this.chain.address) return;
    this.busy = true;
    try {
      const client = this.chain.client;
      const head = await client.getBlockNumber();
      const confirmations = BigInt(this.config.get('CONFIRMATIONS') || 3);
      if (head < confirmations) return;
      const safeHead = head - confirmations;
      const initial = BigInt(this.config.get('CONTRACT_DEPLOY_BLOCK') || 0);
      const state = await this.db.syncState.findUnique({ where: { id: 1 } });
      let from = state ? state.lastBlock + 1n : initial;
      const batch = 2000n;
      while (from <= safeHead) {
        const to = from + batch - 1n > safeHead ? safeHead : from + batch - 1n;
        const logs = await client.getLogs({ address: this.chain.address, fromBlock: from, toBlock: to });
        const events = parseEventLogs({ abi: REGISTRY_ABI, logs, strict: false });
        for (const event of events) await this.applyEvent(event, logs.find(l => l.logIndex === event.logIndex)!);
        await this.db.syncState.upsert({ where: { id: 1 }, create: { id: 1, lastBlock: to }, update: { lastBlock: to } });
        from = to + 1n;
      }
    } finally { this.busy = false; }
  }

  private async applyEvent(event: any, log: any) {
    const txHash = log.transactionHash as string;
    switch (event.eventName) {
      case 'DocumentRegistered': {
        const a = event.args;
        const v = await this.db.version.findFirst({ where: { documentId: String(a.docId).toLowerCase(), cipherHash: String(a.cipherHash).toLowerCase() } });
        if (v) await this.db.version.update({ where: { id: v.id }, data: { versionNo: 1, status: 'CONFIRMED' } });
        break;
      }
      case 'VersionAdded': {
        const a = event.args;
        const v = await this.db.version.findFirst({ where: { documentId: String(a.docId).toLowerCase(), cipherHash: String(a.cipherHash).toLowerCase() } });
        if (v) await this.db.version.update({ where: { id: v.id }, data: { versionNo: Number(a.version), status: 'CONFIRMED' } });
        break;
      }
      case 'AccessGranted': case 'FolderAccessGranted': {
        const a = event.args; const folder = event.eventName.startsWith('Folder');
        const type = folder ? 'FOLDER' : 'DOCUMENT'; const id = String(folder ? a.folderId : a.docId).toLowerCase();
        await this.db.permission.upsert({ where: { targetType_targetId_grantee: { targetType: type, targetId: id, grantee: String(a.grantee).toLowerCase() } }, create: { targetType: type, targetId: id, grantee: String(a.grantee).toLowerCase(), role: Number(a.role), expiresAt: BigInt(a.expiresAt), txHash }, update: { role: Number(a.role), expiresAt: BigInt(a.expiresAt), txHash } });
        break;
      }
      case 'AccessRevoked': case 'FolderAccessRevoked': {
        const a = event.args; const folder = event.eventName.startsWith('Folder');
        await this.db.permission.deleteMany({ where: { targetType: folder ? 'FOLDER' : 'DOCUMENT', targetId: String(folder ? a.folderId : a.docId).toLowerCase(), grantee: String(a.grantee).toLowerCase() } });
        break;
      }
      case 'FolderRegistered': {
        const a = event.args; await this.db.user.upsert({ where: { address: String(a.owner).toLowerCase() }, create: { address: String(a.owner).toLowerCase() }, update: {} });
        break;
      }
    }
  }
}

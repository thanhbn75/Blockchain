import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import * as bitcoin from 'bitcoinjs-lib';
import { ECPairFactory } from 'ecpair';
import * as ecc from 'tiny-secp256k1';
import { createHash } from 'node:crypto';
import { DbService } from './db';

bitcoin.initEccLib(ecc);
const ECPair = ECPairFactory(ecc);
const sha = (...parts: Uint8Array[]) => createHash('sha256').update(Buffer.concat(parts.map(x => Buffer.from(x)))).digest();
const MAGIC = Buffer.from('HSV1', 'ascii');

export type ProofNode = { side: 'left' | 'right'; hash: string };
export function leafHash(cipherHash: string): Buffer {
  const hex = cipherHash.replace(/^0x/, '');
  if (!/^[\da-fA-F]{64}$/.test(hex)) throw new Error('cipherHash must be bytes32');
  return sha(Buffer.from([0]), Buffer.from(hex, 'hex'));
}
export function merkleTree(cipherHashes: string[]) {
  if (!cipherHashes.length) throw new Error('Cannot build empty Merkle tree');
  const leaves = cipherHashes.map(leafHash);
  const proofs: ProofNode[][] = leaves.map(() => []);
  let layer = leaves.map((hash, i) => ({ hash, members: [i] }));
  while (layer.length > 1) {
    const next: typeof layer = [];
    for (let i = 0; i < layer.length; i += 2) {
      const left = layer[i], right = layer[i + 1];
      if (!right) { next.push(left); continue; }
      for (const member of left.members) proofs[member].push({ side: 'right', hash: right.hash.toString('hex') });
      for (const member of right.members) proofs[member].push({ side: 'left', hash: left.hash.toString('hex') });
      next.push({ hash: sha(Buffer.from([1]), left.hash, right.hash), members: [...left.members, ...right.members] });
    }
    layer = next;
  }
  return { root: layer[0].hash, proofs };
}
export function verifyMerkle(cipherHash: string, proof: ProofNode[], expectedRoot: string) {
  let value = leafHash(cipherHash);
  for (const item of proof) { const sibling = Buffer.from(item.hash, 'hex'); value = item.side === 'left' ? sha(Buffer.from([1]), sibling, value) : sha(Buffer.from([1]), value, sibling); }
  return value.toString('hex') === expectedRoot.replace(/^0x/, '').toLowerCase();
}

@Injectable()
export class BitcoinService {
  private readonly logger = new Logger(BitcoinService.name);
  private busy = false;
  constructor(private db: DbService, private config: ConfigService) {}

  @Cron(process.env.BTC_ANCHOR_INTERVAL || '0 3 * * *')
  async scheduledAnchor() { if (this.config.get('BTC_WIF')) await this.anchor().catch(e => this.logger.error(`Bitcoin anchor failed: ${e.message}`)); }

  @Cron('0 * * * * *')
  async scheduledRefresh() { await this.refreshConfirmations(); }

  async anchor() {
    if (this.busy) return { skipped: true };
    const wif = this.config.get<string>('BTC_WIF'); const base = this.config.get<string>('BTC_API_URL');
    if (!wif || !base) throw new ServiceUnavailableException('Signet anchor is not configured');
    this.busy = true;
    let batchId: bigint | undefined;
    let broadcast = false;
    try {
      const versions = await this.db.version.findMany({ where: { important: true, status: 'CONFIRMED', anchorItems: { none: {} } }, orderBy: { id: 'asc' }, take: 100 });
      if (!versions.length) return { skipped: true, reason: 'No confirmed versions awaiting anchor' };
      const tree = merkleTree(versions.map(v => v.cipherHash));
      const batch = await this.db.anchorBatch.create({ data: { merkleRoot: tree.root.toString('hex'), status: 'PENDING' } });
      batchId = batch.id;
      await this.db.anchorItem.createMany({ data: versions.map((v, i) => ({ batchId: batch.id, versionId: v.id, proof: tree.proofs[i] })) });
      const network = bitcoin.networks.testnet;
      const keyPair = ECPair.fromWIF(wif, network);
      const payment = bitcoin.payments.p2wpkh({ pubkey: Buffer.from(keyPair.publicKey), network });
      if (!payment.address || !payment.output) throw new Error('Could not derive Signet wallet address');
      const api = base.replace(/\/$/, '');
      const response = await fetch(`${api}/address/${payment.address}/utxo`);
      if (!response.ok) throw new Error(`Signet UTXO API returned ${response.status}`);
      const utxos = await response.json() as { txid: string; vout: number; value: number; status: { confirmed: boolean } }[];
      const spendable = utxos.filter(u => u.status.confirmed);
      if (!spendable.length) throw new Error(`No confirmed UTXOs for ${payment.address}; fund this Signet address from a faucet`);
      const feeResp = await fetch(`${api}/fee-estimates`);
      const fees = feeResp.ok ? await feeResp.json() as Record<string, number> : { 3: 2 };
      const feeRate = Math.max(1, Math.ceil(fees['3'] || 2));
      const payload = Buffer.concat([MAGIC, tree.root]);
      const tx = new bitcoin.Psbt({ network });
      let total = 0;
      for (const utxo of spendable) {
        tx.addInput({ hash: utxo.txid, index: utxo.vout, witnessUtxo: { script: payment.output, value: utxo.value } });
        total += utxo.value;
        if (total >= 1200) break;
      }
      const vbytes = 11 + tx.inputCount * 68 + 31 + 11 + payload.length;
      const fee = Math.ceil(vbytes * feeRate);
      const change = total - fee;
      if (change < 330) throw new Error(`Insufficient Signet funds; need about ${fee + 330} sats, have ${total}`);
      tx.addOutput({ script: bitcoin.script.compile([bitcoin.opcodes.OP_RETURN, payload]), value: 0 });
      tx.addOutput({ address: payment.address, value: change });
      tx.signAllInputs(keyPair); tx.finalizeAllInputs();
      const raw = tx.extractTransaction().toHex();
      const sent = await fetch(`${api}/tx`, { method: 'POST', body: raw, headers: { 'content-type': 'text/plain' } });
      const txid = (await sent.text()).trim();
      if (!sent.ok || !/^[\da-fA-F]{64}$/.test(txid)) throw new Error(`Signet broadcast failed: ${txid}`);
      broadcast = true;
      await this.db.anchorBatch.update({ where: { id: batch.id }, data: { txid, status: 'SENT' } });
      return { txid, root: tree.root.toString('hex'), count: versions.length };
    } catch (error) {
      if (batchId && !broadcast) {
        await this.db.anchorItem.deleteMany({ where: { batchId } });
        await this.db.anchorBatch.delete({ where: { id: batchId } });
      }
      throw error;
    } finally { this.busy = false; }
  }

  async getProof(cipherHash: string) {
    const version = await this.db.version.findFirst({ where: { cipherHash: cipherHash.toLowerCase(), anchorItems: { some: {} } }, include: { anchorItems: { include: { batch: true }, orderBy: { batchId: 'desc' }, take: 1 } } });
    const item = version?.anchorItems[0];
    if (!version || !item) return { anchored: false };
    const proof = item.proof as unknown as ProofNode[];
    if (!verifyMerkle(version.cipherHash, proof, item.batch.merkleRoot)) throw new ServiceUnavailableException('Stored Merkle proof failed verification');
    return { anchored: true, cipherHash: version.cipherHash, merkleRoot: item.batch.merkleRoot, proof, txid: item.batch.txid, blockHeight: item.batch.blockHeight, blockTime: item.batch.blockTime?.toString() ?? null, status: item.batch.status, payload: `HSV1${item.batch.merkleRoot}` };
  }

  async refreshConfirmations() {
    const base = this.config.get<string>('BTC_API_URL'); if (!base) return;
    const batches = await this.db.anchorBatch.findMany({ where: { status: 'SENT', txid: { not: null } } });
    for (const batch of batches) {
      try { const r = await fetch(`${base.replace(/\/$/, '')}/tx/${batch.txid}`); if (!r.ok) continue; const tx = await r.json() as any; if (tx.status?.confirmed) await this.db.anchorBatch.update({ where: { id: batch.id }, data: { status: 'CONFIRMED', blockHeight: tx.status.block_height, blockTime: BigInt(tx.status.block_time) } }); }
      catch (e) { this.logger.warn(`Could not refresh ${batch.txid}: ${(e as Error).message}`); }
    }
  }
}

import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Put, Query, Req, Res, ServiceUnavailableException, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsObject, IsOptional, IsString, Matches, Max, Min } from 'class-validator';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Response } from 'express';
import { metadataFields, recordTypes, validateMetadata, type RecordType } from '@hoso/shared/metadata';
import type { Prisma } from '@prisma/client';
import { DbService } from '../services/db';
import { ChainService } from '../services/chain';
import { IndexerService } from '../services/indexer';
import { JwtGuard, type AuthedRequest } from './guard';

const MAX_FILE = 10 * 1024 * 1024;
const ID = /^0x[0-9a-fA-F]{64}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
class FolderDto { @Matches(ID) id!: string; @IsString() name!: string; @IsIn(recordTypes) type!: RecordType; }
class DocumentDto { @Matches(ID) docId!: string; @Matches(ID) folderId!: string; @IsIn(recordTypes) type!: RecordType; @IsObject() metadata!: Record<string, string>; @Matches(HASH) cipherHash!: string; @IsObject() wrappedDek!: Record<string, unknown>; @IsOptional() @IsObject() wrappedDocumentKey?: Record<string, unknown>; @IsInt() @Min(1) keyEpoch = 1; }
class VersionDto { @Matches(HASH) cipherHash!: string; @IsObject() wrappedDek!: Record<string, unknown>; @IsOptional() @IsObject() wrappedDocumentKey?: Record<string, unknown>; @IsInt() @Min(1) keyEpoch = 1; }
class ShareDto { @IsIn(['FOLDER', 'DOCUMENT']) targetType!: 'FOLDER' | 'DOCUMENT'; @Matches(ID) targetId!: string; @Matches(/^0x(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/) recipient!: string; @IsInt() @Min(1) keyEpoch!: number; @IsObject() payload!: Record<string, unknown>; }
class FolderKeyDto { @IsInt() @Min(1) keyEpoch!: number; @IsObject() payload!: Record<string, unknown>; }

@ApiTags('folders', 'documents', 'shares')
@ApiBearerAuth()
@UseGuards(JwtGuard)
@Controller()
export class RecordsController {
  private readonly fileRoot: string;
  constructor(private db: DbService, private chain: ChainService, private indexer: IndexerService) { this.fileRoot = resolve(process.env.FILE_DIR || './data/files'); }

  @Post('folders') async createFolder(@Req() req: AuthedRequest, @Body() body: FolderDto) {
    const name = body.name.trim();
    if (!name || name.length > 150) throw new BadRequestException('Folder name must be 1–150 characters');
    await this.db.user.upsert({ where: { address: req.user.address }, create: { address: req.user.address }, update: {} });
    try { return await this.db.folder.create({ data: { id: body.id.toLowerCase(), owner: req.user.address, name, type: body.type } }); }
    catch { throw new BadRequestException('Folder ID already exists or is invalid'); }
  }

  @Get('folders') async listFolders(@Req() req: AuthedRequest) { return this.db.folder.findMany({ where: { owner: req.user.address }, orderBy: { createdAt: 'desc' } }); }

  @Post('documents') @ApiConsumes('multipart/form-data') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE, files: 1 } }))
  async createDocument(@Req() req: AuthedRequest, @UploadedFile() file: Express.Multer.File, @Body() body: any) {
    const dto = this.parseDocument(body);
    if (!file?.buffer?.length) throw new BadRequestException('Encrypted file is required');
    const actual = `0x${createHash('sha256').update(file.buffer).digest('hex')}`;
    if (actual.toLowerCase() !== dto.cipherHash.toLowerCase()) throw new BadRequestException('cipherHash does not match uploaded bytes');
    const folder = await this.db.folder.findUnique({ where: { id: dto.folderId.toLowerCase() } });
    if (!folder || folder.owner !== req.user.address || folder.type !== dto.type) throw new BadRequestException('Folder does not exist, is not owned by caller, or has a different record type');
    const target = this.filePath(); await mkdir(this.fileRoot, { recursive: true }); await writeFile(target.path, file.buffer, { flag: 'wx' });
    let doc;
    try {
      doc = await this.db.$transaction(async (tx) => {
        const created = await tx.document.create({ data: { id: dto.docId.toLowerCase(), folderId: folder.id, owner: req.user.address, metadata: dto.metadata,
          versions: { create: { cipherHash: actual, storagePath: target.name, wrappedDek: dto.wrappedDek as Prisma.InputJsonObject, keyEpoch: dto.keyEpoch, author: req.user.address, status: 'PENDING' } } }, include: { versions: true } });
        if (dto.wrappedDocumentKey) await tx.wrappedKey.create({ data: { targetType: 'DOCUMENT', targetId: created.id, recipient: folder.id, keyEpoch: dto.keyEpoch, payload: dto.wrappedDocumentKey as Prisma.InputJsonObject } });
        return created;
      });
    } catch (error) { const fs = await import('node:fs/promises'); await fs.rm(target.path, { force: true }); throw new BadRequestException('Document ID already exists or document data is invalid'); }
    await this.db.auditLog.create({ data: { actor: req.user.address, action: 'DOCUMENT_UPLOAD', targetId: doc.id } });
    const version = doc.versions[0];
    return { docId: doc.id, version: { version: version.versionNo, cipherHash: version.cipherHash, keyEpoch: version.keyEpoch, author: version.author, status: version.status }, status: 'PENDING' };
  }

  @Post('documents/:docId/versions') @ApiConsumes('multipart/form-data') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE, files: 1 } }))
  async addVersion(@Req() req: AuthedRequest, @Param('docId') docId: string, @UploadedFile() file: Express.Multer.File, @Body() body: any) {
    if (!ID.test(docId)) throw new BadRequestException('Invalid document ID');
    const dto = this.parseVersion(body);
    if (!file?.buffer?.length) throw new BadRequestException('Encrypted file is required');
    await this.chain.requireAccess(docId.toLowerCase(), req.user.address, 2);
    const actual = `0x${createHash('sha256').update(file.buffer).digest('hex')}`;
    if (actual.toLowerCase() !== dto.cipherHash.toLowerCase()) throw new BadRequestException('cipherHash does not match uploaded bytes');
    const doc = await this.db.document.findUnique({ where: { id: docId.toLowerCase() } });
    if (!doc) throw new BadRequestException('Document does not exist');
    const target = this.filePath(); await mkdir(this.fileRoot, { recursive: true }); await writeFile(target.path, file.buffer, { flag: 'wx' });
    let version;
    try {
      version = await this.db.$transaction(async (tx) => {
        const created = await tx.version.create({ data: { documentId: doc.id, cipherHash: actual, storagePath: target.name, wrappedDek: dto.wrappedDek as Prisma.InputJsonObject, keyEpoch: dto.keyEpoch, author: req.user.address, status: 'PENDING' } });
        if (dto.wrappedDocumentKey) await tx.wrappedKey.upsert({ where: { targetType_targetId_recipient_keyEpoch: { targetType: 'DOCUMENT', targetId: doc.id, recipient: doc.folderId, keyEpoch: dto.keyEpoch } }, create: { targetType: 'DOCUMENT', targetId: doc.id, recipient: doc.folderId, keyEpoch: dto.keyEpoch, payload: dto.wrappedDocumentKey as Prisma.InputJsonObject }, update: { payload: dto.wrappedDocumentKey as Prisma.InputJsonObject } });
        return created;
      });
    } catch { const fs = await import('node:fs/promises'); await fs.rm(target.path, { force: true }); throw new BadRequestException('Version already exists or document data is invalid'); }
    await this.db.auditLog.create({ data: { actor: req.user.address, action: 'VERSION_UPLOAD', targetId: doc.id } });
    return { version: { version: version.versionNo, cipherHash: version.cipherHash, keyEpoch: version.keyEpoch, author: version.author, status: version.status }, status: 'PENDING' };
  }

  @Get('documents') async search(@Req() req: AuthedRequest, @Query('q') q = '', @Query('page') page = '1', @Query('limit') limit = '20', @Query('folderId') folderId?: string) {
    if (folderId && !ID.test(folderId)) throw new BadRequestException('Invalid folder ID');
    // Make newly mined registrations visible on the next list refresh, without waiting for the cron interval.
    await this.indexer.sync();
    const p = Math.max(1, Number(page) || 1), take = Math.min(100, Math.max(1, Number(limit) || 20));
    const safeVersions = { select: { versionNo: true, cipherHash: true, status: true, keyEpoch: true, author: true, important: true, createdAt: true }, orderBy: { id: 'desc' as const }, take: 1 };
    const own = await this.db.document.findMany({ where: { owner: req.user.address, ...(folderId ? { folderId: folderId.toLowerCase() } : {}) }, include: { versions: safeVersions }, orderBy: { createdAt: 'desc' }, take: 5000 });
    // For shared documents the database grants are only an index hint; every result is checked against the contract.
    const indexed = await this.db.permission.findMany({ where: { grantee: req.user.address, role: { gte: 1 }, OR: [{ targetType: 'DOCUMENT' }, { targetType: 'FOLDER' }] }, select: { targetType: true, targetId: true } });
    const sharedIds = indexed.filter(x => x.targetType === 'DOCUMENT').map(x => x.targetId);
    const folderIds = indexed.filter(x => x.targetType === 'FOLDER').map(x => x.targetId);
    const shared = sharedIds.length || folderIds.length ? await this.db.document.findMany({ where: { AND: [...(folderId ? [{ folderId: folderId.toLowerCase() }] : []), { OR: [...(sharedIds.length ? [{ id: { in: sharedIds } }] : []), ...(folderIds.length ? [{ folderId: { in: folderIds } }] : [])] }] }, include: { versions: safeVersions }, orderBy: { createdAt: 'desc' }, take: 5000 }) : [];
    const candidates = new Map([...own, ...shared].map(d => [d.id, d]));
    const allowed: typeof own = [];
    const query = q.trim().toLowerCase();
    for (const doc of candidates.values()) {
      if (query && !JSON.stringify(doc.metadata).toLowerCase().includes(query)) continue;
      try { await this.chain.requireAccess(doc.id, req.user.address, 1); allowed.push(doc); } catch {}
    }
    allowed.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return { items: allowed.slice((p - 1) * take, p * take), page: p, limit: take, total: allowed.length };
  }

  @Get('documents/:docId/versions/:v/content') async content(@Req() req: AuthedRequest, @Param('docId') docId: string, @Param('v') v: string, @Res() response: Response) {
    const versionNo = Number(v); if (!ID.test(docId) || !Number.isInteger(versionNo) || versionNo < 1) throw new BadRequestException('Invalid document or version ID');
    await this.chain.requireAccess(docId.toLowerCase(), req.user.address, 1);
    const version = await this.db.version.findFirst({ where: { documentId: docId.toLowerCase(), versionNo, status: 'CONFIRMED' } });
    if (!version) throw new BadRequestException('Confirmed version not found');
    const path = resolve(this.fileRoot, version.storagePath); if (!path.startsWith(this.fileRoot + '\\') && !path.startsWith(this.fileRoot + '/')) throw new BadRequestException('Invalid storage path');
    const { readFile } = await import('node:fs/promises'); const data = await readFile(path);
    if (`0x${createHash('sha256').update(data).digest('hex')}` !== version.cipherHash.toLowerCase()) throw new ServiceUnavailableException('Stored file failed hash integrity check');
    return response.type('application/octet-stream').setHeader('X-Cipher-Hash', version.cipherHash).send(data);
  }

  @Get('documents/:docId/keys') async keys(@Req() req: AuthedRequest, @Param('docId') docId: string, @Query('version') requestedVersion?: string) {
    if (!ID.test(docId)) throw new BadRequestException('Invalid document ID');
    await this.chain.requireAccess(docId.toLowerCase(), req.user.address, 1);
    const doc = await this.db.document.findUnique({ where: { id: docId.toLowerCase() }, include: { versions: { orderBy: { id: 'desc' }, take: 1 } } });
    if (!doc) throw new BadRequestException('Document not found');
    const versionNo = requestedVersion === undefined ? doc.versions[0]?.versionNo : Number(requestedVersion);
    if (versionNo === undefined || versionNo === null || !Number.isInteger(versionNo) || versionNo < 1) throw new BadRequestException('Document version is not available yet');
    const version = await this.db.version.findFirst({ where: { documentId: doc.id, versionNo } });
    if (!version) throw new BadRequestException('Document version not found');
    const keys = await this.db.wrappedKey.findMany({ where: { OR: [
      { targetType: 'DOCUMENT', targetId: doc.id, recipient: req.user.address, keyEpoch: version.keyEpoch },
      { targetType: 'DOCUMENT', targetId: doc.id, recipient: doc.folderId, keyEpoch: version.keyEpoch },
      { targetType: 'FOLDER', targetId: doc.folderId, recipient: req.user.address },
    ] }, orderBy: { keyEpoch: 'desc' } });
    type KeyRow = (typeof keys)[number];
    const publicKeyRow = (key: KeyRow | undefined) => key ? ({ targetType: key.targetType, targetId: key.targetId, recipient: key.recipient, keyEpoch: key.keyEpoch, payload: key.payload }) : null;
    return {
      docId: doc.id,
      folderId: doc.folderId,
      version: { versionNo: version.versionNo, keyEpoch: version.keyEpoch, status: version.status, cipherHash: version.cipherHash },
      wrappedDek: version.wrappedDek,
      directKey: publicKeyRow(keys.find((key) => key.targetType === 'DOCUMENT' && key.targetId === doc.id && key.recipient === req.user.address)),
      wrappedDocumentKey: publicKeyRow(keys.find((key) => key.targetType === 'DOCUMENT' && key.targetId === doc.id && key.recipient === doc.folderId)),
      folderKey: publicKeyRow(keys.find((key) => key.targetType === 'FOLDER' && key.targetId === doc.folderId && key.recipient === req.user.address)),
    };
  }

  @Put('folders/:folderId/keys') async saveFolderKey(@Req() req: AuthedRequest, @Param('folderId') folderId: string, @Body() body: FolderKeyDto) {
    if (!ID.test(folderId) || !Number.isInteger(body.keyEpoch) || body.keyEpoch < 1 || !body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload)) throw new BadRequestException('Invalid folder key payload');
    const folder = await this.db.folder.findUnique({ where: { id: folderId.toLowerCase() }, select: { id: true, owner: true } });
    if (!folder || folder.owner !== req.user.address) throw new BadRequestException('Only the folder owner can save the owner wrapped FK');
    const key = await this.db.wrappedKey.upsert({ where: { targetType_targetId_recipient_keyEpoch: { targetType: 'FOLDER', targetId: folder.id, recipient: req.user.address, keyEpoch: body.keyEpoch } }, create: { targetType: 'FOLDER', targetId: folder.id, recipient: req.user.address, keyEpoch: body.keyEpoch, payload: body.payload as Prisma.InputJsonObject }, update: { payload: body.payload as Prisma.InputJsonObject } });
    return { saved: true, targetType: key.targetType, targetId: key.targetId, keyEpoch: key.keyEpoch };
  }

  @Get('folders/:folderId/keys') async folderKeys(@Req() req: AuthedRequest, @Param('folderId') folderId: string) {
    if (!ID.test(folderId)) throw new BadRequestException('Invalid folder ID');
    const folder = await this.db.folder.findUnique({ where: { id: folderId.toLowerCase() }, select: { id: true, owner: true } });
    if (!folder) throw new BadRequestException('Folder not found');
    if (folder.owner !== req.user.address) {
      await this.indexer.sync();
      const documents = await this.db.document.findMany({ where: { folderId: folder.id }, select: { id: true } });
      let allowed = documents.length === 0;
      for (const document of documents) if (await this.chain.hasAccess(document.id, req.user.address, 1)) { allowed = true; break; }
      if (documents.length === 0) {
        const indexedGrant = await this.db.permission.findUnique({ where: { targetType_targetId_grantee: { targetType: 'FOLDER', targetId: folder.id, grantee: req.user.address } } });
        allowed = Boolean(indexedGrant && indexedGrant.role >= 1 && (indexedGrant.expiresAt === 0n || indexedGrant.expiresAt > BigInt(Math.floor(Date.now() / 1000))));
      }
      if (!allowed) throw new BadRequestException('No on-chain folder or document access');
    }
    const rows = await this.db.wrappedKey.findMany({ where: { targetType: 'FOLDER', targetId: folder.id, recipient: req.user.address }, orderBy: { keyEpoch: 'desc' } });
    const keys = rows.map((key) => ({ targetType: key.targetType, targetId: key.targetId, recipient: key.recipient, keyEpoch: key.keyEpoch, payload: key.payload }));
    return { folderId: folder.id, keys, current: keys[0] ?? null };
  }

  @Get('documents/:docId/recipients') async documentRecipients(@Req() req: AuthedRequest, @Param('docId') docId: string) {
    if (!ID.test(docId)) throw new BadRequestException('Invalid document ID');
    const document = await this.db.document.findUnique({ where: { id: docId.toLowerCase() }, select: { id: true, folderId: true, owner: true } });
    if (!document || document.owner !== req.user.address) throw new BadRequestException('Only the document owner can list current grantees');
    return this.listEffectiveRecipients(document.id, document.folderId);
  }

  @Get('folders/:folderId/recipients') async folderRecipients(@Req() req: AuthedRequest, @Param('folderId') folderId: string) {
    if (!ID.test(folderId)) throw new BadRequestException('Invalid folder ID');
    const folder = await this.db.folder.findUnique({ where: { id: folderId.toLowerCase() }, select: { id: true, owner: true } });
    if (!folder || folder.owner !== req.user.address) throw new BadRequestException('Only the folder owner can list current grantees');
    return this.listEffectiveRecipients(undefined, folder.id);
  }

  @Post('shares') async saveShare(@Req() req: AuthedRequest, @Body() body: ShareDto) {
    const id = body.targetId.toLowerCase(), recipient = body.recipient.toLowerCase();
    const document = body.targetType === 'DOCUMENT' ? await this.db.document.findUnique({ where: { id }, select: { owner: true, folderId: true } }) : null;
    const owner = body.targetType === 'DOCUMENT' ? document?.owner : (await this.db.folder.findUnique({ where: { id }, select: { owner: true } }))?.owner;
    const internalDocumentKey = body.targetType === 'DOCUMENT' && document?.folderId === recipient;
    const validRecipient = /^0x[0-9a-f]{40}$/.test(recipient) || internalDocumentKey;
    if (!owner || owner !== req.user.address || recipient === owner || !validRecipient || (body.targetType === 'FOLDER' && !/^0x[0-9a-f]{40}$/.test(recipient))) throw new BadRequestException('Only the target owner can save a wrapped key for a valid recipient');
    const payload = body.payload as Prisma.InputJsonObject;
    const key = await this.db.wrappedKey.upsert({ where: { targetType_targetId_recipient_keyEpoch: { targetType: body.targetType, targetId: id, recipient, keyEpoch: body.keyEpoch } }, create: { targetType: body.targetType, targetId: id, recipient, keyEpoch: body.keyEpoch, payload }, update: { payload } });
    return { id: key.id.toString(), saved: true, internalDocumentKey, note: internalDocumentKey ? 'Stored the document key wrapped by its folder key.' : 'Submit the corresponding on-chain grant transaction; this stored entry does not grant access.' };
  }

  private async listEffectiveRecipients(docId?: string, folderId?: string) {
    await this.indexer.sync();
    const now = BigInt(Math.floor(Date.now() / 1000));
    const indexed = await this.db.permission.findMany({ where: docId
      ? { role: { gte: 1 }, OR: [{ targetType: 'DOCUMENT', targetId: docId }, ...(folderId ? [{ targetType: 'FOLDER' as const, targetId: folderId }] : [])] }
      : { role: { gte: 1 }, targetType: 'FOLDER', targetId: folderId } });
    const candidates = indexed.filter((entry) => entry.expiresAt === 0n || entry.expiresAt > now);
    const docs = docId ? [docId] : (await this.db.document.findMany({ where: { folderId }, select: { id: true } })).map((entry) => entry.id);
    const byAddress = new Map<string, { address: string; role: number; expiresAt: string; sources: string[] }>();
    for (const candidate of candidates) {
      let allowed = docs.length === 0;
      for (const id of docs) if (await this.chain.hasAccess(id, candidate.grantee, 1)) { allowed = true; break; }
      if (!allowed) continue;
      const existing = byAddress.get(candidate.grantee);
      const source = candidate.targetType;
      if (existing) {
        existing.role = Math.max(existing.role, candidate.role);
        existing.expiresAt = existing.expiresAt === '0' || candidate.expiresAt === 0n ? '0' : String(Math.max(Number(existing.expiresAt), Number(candidate.expiresAt)));
        if (!existing.sources.includes(source)) existing.sources.push(source);
      } else byAddress.set(candidate.grantee, { address: candidate.grantee, role: candidate.role, expiresAt: String(candidate.expiresAt), sources: [source] });
    }
    return { items: [...byAddress.values()].sort((a, b) => a.address.localeCompare(b.address)), indexedAt: new Date().toISOString(), verifiedAgainstChain: docs.length > 0 };
  }

  @Patch('documents/:docId/versions/:v/important') async important(@Req() req: AuthedRequest, @Param('docId') docId: string, @Param('v') v: string) {
    const versionNo = Number(v); if (!ID.test(docId) || versionNo < 1 || !Number.isInteger(versionNo)) throw new BadRequestException('Invalid document or version');
    const version = await this.db.version.findFirst({ where: { documentId: docId.toLowerCase(), versionNo }, include: { document: { select: { owner: true } } } });
    if (!version || (version.author !== req.user.address && version.document.owner !== req.user.address)) throw new BadRequestException('Version not found or not owned by caller');
    await this.db.version.update({ where: { id: version.id }, data: { important: true } });
    return { marked: true };
  }

  private filePath() { const name = `${randomUUID()}.bin`; return { name, path: join(this.fileRoot, name) }; }
  private parseDocument(body: any): DocumentDto {
    try {
      const data = { ...body, metadata: typeof body.metadata === 'string' ? JSON.parse(body.metadata) : body.metadata, wrappedDek: typeof body.wrappedDek === 'string' ? JSON.parse(body.wrappedDek) : body.wrappedDek, wrappedDocumentKey: typeof body.wrappedDocumentKey === 'string' ? JSON.parse(body.wrappedDocumentKey) : body.wrappedDocumentKey, keyEpoch: Number(body.keyEpoch || 1) };
      if (!recordTypes.includes(data.type) || !data.metadata || typeof data.metadata !== 'object' || Array.isArray(data.metadata)) throw 0;
      const allowed = metadataFields[data.type as RecordType].map(f => f.key);
      if (Object.keys(data.metadata).some(key => !allowed.includes(key)) || Object.values(data.metadata).some(value => typeof value !== 'string')) throw 0;
      if (validateMetadata(data.type, data.metadata).length) throw 0;
      return data;
    } catch { throw new BadRequestException('Invalid document fields or metadata'); }
  }
  private parseVersion(body: any): VersionDto { try { return { cipherHash: body.cipherHash, wrappedDek: typeof body.wrappedDek === 'string' ? JSON.parse(body.wrappedDek) : body.wrappedDek, wrappedDocumentKey: typeof body.wrappedDocumentKey === 'string' ? JSON.parse(body.wrappedDocumentKey) : body.wrappedDocumentKey, keyEpoch: Number(body.keyEpoch || 1) }; } catch { throw new BadRequestException('Invalid version fields'); } }
}

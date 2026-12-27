import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, Req, Res, ServiceUnavailableException, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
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
import { JwtGuard, type AuthedRequest } from './guard';

const MAX_FILE = 10 * 1024 * 1024;
const ID = /^0x[0-9a-fA-F]{64}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
class FolderDto { @Matches(ID) id!: string; @IsString() name!: string; @IsIn(recordTypes) type!: RecordType; }
class DocumentDto { @Matches(ID) docId!: string; @Matches(ID) folderId!: string; @IsIn(recordTypes) type!: RecordType; @IsObject() metadata!: Record<string, string>; @Matches(HASH) cipherHash!: string; @IsObject() wrappedDek!: Record<string, unknown>; @IsInt() @Min(1) keyEpoch = 1; }
class VersionDto { @Matches(HASH) cipherHash!: string; @IsObject() wrappedDek!: Record<string, unknown>; @IsInt() @Min(1) keyEpoch = 1; }
class ShareDto { @IsIn(['FOLDER', 'DOCUMENT']) targetType!: 'FOLDER' | 'DOCUMENT'; @Matches(ID) targetId!: string; @Matches(/^0x[0-9a-fA-F]{40}$/) recipient!: string; @IsInt() @Min(1) keyEpoch!: number; @IsObject() payload!: Record<string, unknown>; }

@ApiTags('folders', 'documents', 'shares')
@ApiBearerAuth()
@UseGuards(JwtGuard)
@Controller()
export class RecordsController {
  private readonly fileRoot: string;
  constructor(private db: DbService, private chain: ChainService) { this.fileRoot = resolve(process.env.FILE_DIR || './data/files'); }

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
      doc = await this.db.document.create({ data: { id: dto.docId.toLowerCase(), folderId: folder.id, owner: req.user.address, metadata: dto.metadata,
        versions: { create: { cipherHash: actual, storagePath: target.name, wrappedDek: dto.wrappedDek as Prisma.InputJsonObject, keyEpoch: dto.keyEpoch, author: req.user.address, status: 'PENDING' } } }, include: { versions: true } });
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
      version = await this.db.version.create({ data: { documentId: doc.id, cipherHash: actual, storagePath: target.name, wrappedDek: dto.wrappedDek as Prisma.InputJsonObject, keyEpoch: dto.keyEpoch, author: req.user.address, status: 'PENDING' } });
    } catch { const fs = await import('node:fs/promises'); await fs.rm(target.path, { force: true }); throw new BadRequestException('Version already exists or document data is invalid'); }
    await this.db.auditLog.create({ data: { actor: req.user.address, action: 'VERSION_UPLOAD', targetId: doc.id } });
    return { version: { version: version.versionNo, cipherHash: version.cipherHash, keyEpoch: version.keyEpoch, author: version.author, status: version.status }, status: 'PENDING' };
  }

  @Get('documents') async search(@Req() req: AuthedRequest, @Query('q') q = '', @Query('page') page = '1', @Query('limit') limit = '20') {
    const p = Math.max(1, Number(page) || 1), take = Math.min(100, Math.max(1, Number(limit) || 20));
    const safeVersions = { select: { versionNo: true, cipherHash: true, status: true, author: true, important: true, createdAt: true }, orderBy: { id: 'desc' as const }, take: 1 };
    const own = await this.db.document.findMany({ where: { owner: req.user.address }, include: { versions: safeVersions }, orderBy: { createdAt: 'desc' }, take: 5000 });
    // For shared documents the database grants are only an index hint; every result is checked against the contract.
    const indexed = await this.db.permission.findMany({ where: { grantee: req.user.address, role: { gte: 1 }, OR: [{ targetType: 'DOCUMENT' }, { targetType: 'FOLDER' }] }, select: { targetType: true, targetId: true } });
    const sharedIds = indexed.filter(x => x.targetType === 'DOCUMENT').map(x => x.targetId);
    const folderIds = indexed.filter(x => x.targetType === 'FOLDER').map(x => x.targetId);
    const shared = sharedIds.length || folderIds.length ? await this.db.document.findMany({ where: { OR: [...(sharedIds.length ? [{ id: { in: sharedIds } }] : []), ...(folderIds.length ? [{ folderId: { in: folderIds } }] : [])] }, include: { versions: safeVersions }, orderBy: { createdAt: 'desc' }, take: 5000 }) : [];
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

  @Get('documents/:docId/keys') async keys(@Req() req: AuthedRequest, @Param('docId') docId: string) {
    if (!ID.test(docId)) throw new BadRequestException('Invalid document ID');
    await this.chain.requireAccess(docId.toLowerCase(), req.user.address, 1);
    const doc = await this.db.document.findUnique({ where: { id: docId.toLowerCase() }, select: { folderId: true } });
    if (!doc) throw new BadRequestException('Document not found');
    return this.db.wrappedKey.findMany({ where: { OR: [{ targetType: 'DOCUMENT', targetId: docId.toLowerCase(), recipient: req.user.address }, { targetType: 'FOLDER', targetId: doc.folderId, recipient: req.user.address }] }, orderBy: { keyEpoch: 'desc' } });
  }

  @Post('shares') async saveShare(@Req() req: AuthedRequest, @Body() body: ShareDto) {
    const id = body.targetId.toLowerCase(), recipient = body.recipient.toLowerCase();
    const owner = body.targetType === 'DOCUMENT' ? (await this.db.document.findUnique({ where: { id }, select: { owner: true } }))?.owner : (await this.db.folder.findUnique({ where: { id }, select: { owner: true } }))?.owner;
    if (!owner || owner !== req.user.address || recipient === owner) throw new BadRequestException('Only the target owner can save a wrapped key for another account');
    const payload = body.payload as Prisma.InputJsonObject;
    const key = await this.db.wrappedKey.upsert({ where: { targetType_targetId_recipient_keyEpoch: { targetType: body.targetType, targetId: id, recipient, keyEpoch: body.keyEpoch } }, create: { targetType: body.targetType, targetId: id, recipient, keyEpoch: body.keyEpoch, payload }, update: { payload } });
    return { id: key.id.toString(), saved: true, note: 'Submit the corresponding on-chain grant transaction; this stored entry does not grant access.' };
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
      const data = { ...body, metadata: typeof body.metadata === 'string' ? JSON.parse(body.metadata) : body.metadata, wrappedDek: typeof body.wrappedDek === 'string' ? JSON.parse(body.wrappedDek) : body.wrappedDek, keyEpoch: Number(body.keyEpoch || 1) };
      if (!recordTypes.includes(data.type) || !data.metadata || typeof data.metadata !== 'object' || Array.isArray(data.metadata)) throw 0;
      const allowed = metadataFields[data.type as RecordType].map(f => f.key);
      if (Object.keys(data.metadata).some(key => !allowed.includes(key)) || Object.values(data.metadata).some(value => typeof value !== 'string')) throw 0;
      if (validateMetadata(data.type, data.metadata).length) throw 0;
      return data;
    } catch { throw new BadRequestException('Invalid document fields or metadata'); }
  }
  private parseVersion(body: any): VersionDto { try { return { cipherHash: body.cipherHash, wrappedDek: typeof body.wrappedDek === 'string' ? JSON.parse(body.wrappedDek) : body.wrappedDek, keyEpoch: Number(body.keyEpoch || 1) }; } catch { throw new BadRequestException('Invalid version fields'); } }
}

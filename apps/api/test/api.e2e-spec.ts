import { ForbiddenException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { privateKeyToAccount } from 'viem/accounts';
import { SiweMessage } from 'siwe';
import { AppModule } from '../src/module';
import { DbService } from '../src/services/db';
import { ChainService } from '../src/services/chain';
import { BitcoinService } from '../src/services/bitcoin';

const address = '0x1111111111111111111111111111111111111111';
const docId = `0x${'a'.repeat(64)}`;
const folderId = `0x${'b'.repeat(64)}`;
const testSecret = 'e2e-test-secret-with-more-than-32-characters';
const hash = (data: Buffer) => `0x${createHash('sha256').update(data).digest('hex')}`;

describe('API encrypted document flow (e2e)', () => {
  let app: INestApplication;
  let token: string;
  let fileRoot: string;
  const mockDb = {
    user: { upsert: jest.fn().mockResolvedValue({}) },
    folder: { create: jest.fn(), findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn() },
    document: { create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
    version: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    permission: { findMany: jest.fn().mockResolvedValue([]) },
    wrappedKey: { findMany: jest.fn().mockResolvedValue([]), upsert: jest.fn() },
  };
  const chain = { requireAccess: jest.fn() };
  const bitcoin = { getProof: jest.fn().mockResolvedValue({ anchored: false }) };

  beforeAll(async () => {
    process.env.DATABASE_URL = 'mysql://root:dev_only@localhost:3306/hoso';
    process.env.JWT_SECRET = testSecret;
    process.env.CHAIN_ID = '11155111';
    process.env.SIWE_DOMAIN = 'localhost';
    fileRoot = await mkdtemp(join(tmpdir(), 'hoso-api-e2e-'));
    process.env.FILE_DIR = fileRoot;
    const testConfig: Record<string, string> = { JWT_SECRET: testSecret, CHAIN_ID: '11155111', SIWE_DOMAIN: 'localhost', SIWE_URI: 'http://localhost:5173', FILE_DIR: fileRoot };
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DbService).useValue(mockDb)
      .overrideProvider(ChainService).useValue(chain)
      .overrideProvider(BitcoinService).useValue(bitcoin)
      .overrideProvider(ConfigService).useValue({ get: (key: string) => testConfig[key], getOrThrow: (key: string) => { if (!(key in testConfig)) throw new Error(`Missing test config: ${key}`); return testConfig[key]; } })
      .compile();
    app = module.createNestApplication();
    await app.init();
    token = await app.get(JwtService).signAsync({ address }, { secret: testSecret, expiresIn: '1h' });
    const jwtConfig = app.get(ConfigService).getOrThrow<string>('JWT_SECRET');
    expect(jwtConfig).toBe(testSecret);
    expect((await app.get(JwtService).verifyAsync<{ address: string }>(token, { secret: jwtConfig })).address).toBe(address);
  });
  afterAll(async () => { await app.close(); await rm(fileRoot, { recursive: true, force: true }); });

  it('authenticates a SIWE signature and consumes its nonce exactly once', async () => {
    const account = privateKeyToAccount(`0x${'1'.repeat(64)}`);
    const nonce = (await request(app.getHttpServer()).get(`/auth/nonce?address=${account.address}`).expect(200)).body.nonce;
    const message = new SiweMessage({ domain: 'localhost', address: account.address, statement: 'Sign in to HoSo', uri: 'http://localhost:5173', version: '1', chainId: 11155111, nonce, issuedAt: new Date().toISOString() }).prepareMessage();
    const signature = await account.signMessage({ message });
    await request(app.getHttpServer()).post('/auth/verify').send({ message, signature }).expect(201);
    await request(app.getHttpServer()).post('/auth/verify').send({ message, signature }).expect(401);
  });

  it('rejects upload when the supplied hash differs from the encrypted bytes', async () => {
    const bytes = Buffer.from('ciphertext');
    mockDb.folder.findUnique.mockResolvedValue({ id: folderId, owner: address, type: 'LEGAL' });
    await request(app.getHttpServer()).post('/documents').set('Authorization', `Bearer ${token}`)
      .field('docId', docId).field('folderId', folderId).field('type', 'LEGAL')
      .field('metadata', JSON.stringify({ title: 'Demo', contractNo: 'A-1', parties: 'A, B', signDate: '2026-01-01' }))
      .field('cipherHash', `0x${'0'.repeat(64)}`).field('wrappedDek', '{}').attach('file', bytes, 'cipher.bin')
      .expect(400);
    expect(mockDb.document.create).not.toHaveBeenCalled();
  });

  it('accepts a matching encrypted-file hash and stores the first version as pending', async () => {
    const bytes = Buffer.from('encrypted file bytes');
    mockDb.folder.findUnique.mockResolvedValue({ id: folderId, owner: address, type: 'LEGAL' });
    mockDb.document.create.mockResolvedValue({ id: docId, versions: [{ id: 1n, status: 'PENDING' }] });
    const response = await request(app.getHttpServer()).post('/documents').set('Authorization', `Bearer ${token}`)
      .field('docId', docId).field('folderId', folderId).field('type', 'LEGAL')
      .field('metadata', JSON.stringify({ title: 'Demo', contractNo: 'A-1', parties: 'A, B', signDate: '2026-01-01' }))
      .field('cipherHash', hash(bytes)).field('wrappedDek', '{}').attach('file', bytes, 'cipher.bin')
      .expect(201);
    expect(response.body.status).toBe('PENDING');
    expect(mockDb.document.create).toHaveBeenCalledTimes(1);
  });

  it('denies file download when the contract says the caller has no current access', async () => {
    chain.requireAccess.mockRejectedValueOnce(new ForbiddenException('denied'));
    await request(app.getHttpServer()).get(`/documents/${docId}/versions/1/content`)
      .set('Authorization', `Bearer ${token}`).expect(403);
  });

  it('returns ciphertext only while the current on-chain VIEW access is valid', async () => {
    const bytes = Buffer.from('valid encrypted bytes');
    await writeFile(join(fileRoot, 'v1.bin'), bytes);
    mockDb.version.findFirst.mockResolvedValue({ documentId: docId, versionNo: 1, status: 'CONFIRMED', storagePath: 'v1.bin', cipherHash: hash(bytes) });
    chain.requireAccess.mockResolvedValueOnce(undefined);
    const response = await request(app.getHttpServer()).get(`/documents/${docId}/versions/1/content`).set('Authorization', `Bearer ${token}`).expect(200);
    expect(response.headers['x-cipher-hash']).toBe(hash(bytes));
    expect(response.body).toEqual(bytes);
    // The next request models an expired grant: the contract reports false even though a JWT is still valid.
    chain.requireAccess.mockRejectedValueOnce(new ForbiddenException('expired on chain'));
    await request(app.getHttpServer()).get(`/documents/${docId}/versions/1/content`).set('Authorization', `Bearer ${token}`).expect(403);
  });

  it('serves the public verification endpoint', async () => {
    await request(app.getHttpServer()).get(`/verify/${hash(Buffer.from('cipher'))}`).expect(200).expect({ anchored: false });
  });
});

import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { SiweMessage } from 'siwe';
import { verifyTypedData, isAddress, getAddress } from 'viem';
import { randomBytes } from 'node:crypto';
import { DbService } from './db';

const NONCE_TTL = 5 * 60_000;
const KEY_TYPES = { EncryptionPublicKey: [{ name: 'publicKey', type: 'bytes32' }] } as const;

@Injectable()
export class AuthService {
  private nonces = new Map<string, { value: string; expires: number }>();
  constructor(private db: DbService, private jwt: JwtService, private config: ConfigService) {}

  nonce(address: string) {
    if (!isAddress(address)) throw new BadRequestException('Invalid wallet address');
    const normalized = address.toLowerCase();
    const value = randomBytes(16).toString('hex');
    this.nonces.set(normalized, { value, expires: Date.now() + NONCE_TTL });
    return { nonce: value, expiresIn: 300 };
  }

  async verify(message: string, signature: `0x${string}`) {
    try {
      const siwe = new SiweMessage(message);
      const account = siwe.address.toLowerCase();
      const entry = this.nonces.get(account);
      if (!entry || entry.expires < Date.now() || entry.value !== siwe.nonce) throw new UnauthorizedException('Nonce is invalid or expired');
      if (siwe.domain !== this.config.get('SIWE_DOMAIN') || siwe.chainId !== Number(this.config.get('CHAIN_ID'))) throw new UnauthorizedException('SIWE domain or chain mismatch');
      if (this.config.get('SIWE_URI') && siwe.uri !== this.config.get('SIWE_URI')) throw new UnauthorizedException('SIWE URI mismatch');
      const result = await siwe.verify({ signature, domain: this.config.get('SIWE_DOMAIN'), nonce: entry.value });
      if (!result.success) throw new UnauthorizedException('Invalid SIWE signature');
      this.nonces.delete(account);
      await this.db.user.upsert({ where: { address: account }, create: { address: account }, update: {} });
      return { accessToken: await this.jwt.signAsync({ sub: account, address: account }, { secret: this.config.getOrThrow('JWT_SECRET'), expiresIn: '1h' }), tokenType: 'Bearer', expiresIn: '1h' };
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('Invalid SIWE message or signature');
    }
  }

  async savePublicKey(address: string, publicKey: string, signature: `0x${string}`) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(publicKey)) throw new BadRequestException('publicKey must be 32-byte hex');
    const domain = { name: 'HoSo Encryption Key', version: '1', chainId: Number(this.config.get('CHAIN_ID')) };
    const valid = await verifyTypedData({ address: getAddress(address) as `0x${string}`, domain, types: KEY_TYPES, primaryType: 'EncryptionPublicKey', message: { publicKey: publicKey as `0x${string}` }, signature });
    if (!valid) throw new UnauthorizedException('Invalid encryption-key signature');
    await this.db.user.upsert({ where: { address }, create: { address, encPublicKey: publicKey.toLowerCase(), keySignature: signature }, update: { encPublicKey: publicKey.toLowerCase(), keySignature: signature } });
    return { address, publicKey: publicKey.toLowerCase() };
  }
}

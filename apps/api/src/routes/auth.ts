import { Body, Controller, Get, Param, Post, Put, Req, UseGuards, BadRequestException } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsEthereumAddress, IsString, Matches } from 'class-validator';
import { AuthService } from '../services/auth';
import { JwtGuard, type AuthedRequest } from './guard';
import { DbService } from '../services/db';

class NonceDto { @IsEthereumAddress() address!: string; }
class VerifyDto { @IsString() message!: string; @Matches(/^0x[0-9a-fA-F]+$/) signature!: `0x${string}`; }
class KeyDto { @Matches(/^0x[0-9a-fA-F]{64}$/) publicKey!: string; @Matches(/^0x[0-9a-fA-F]+$/) signature!: `0x${string}`; }

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}
  @Get('nonce') nonce(@Req() req: any) { const address = req.query.address; if (!address) throw new BadRequestException('address query parameter is required'); return this.auth.nonce(address); }
  @Get('nonce/:address') nonceByAddress(@Param('address') address: string) { return this.auth.nonce(address); }
  @Post('verify')
  async verify(@Body() body: VerifyDto) { return this.auth.verify(body.message, body.signature); }
}

@ApiTags('users')
@ApiBearerAuth()
@UseGuards(JwtGuard)
@Controller('users')
export class UserController {
  constructor(private auth: AuthService, private db: DbService) {}
  @Put('me/key') saveKey(@Req() req: AuthedRequest, @Body() body: KeyDto) { return this.auth.savePublicKey(req.user.address, body.publicKey, body.signature); }
  @Get(':address/key') async getKey(@Param('address') address: string) {
    const user = await this.db.user.findUnique({ where: { address: address.toLowerCase() }, select: { encPublicKey: true, keySignature: true } });
    if (!user?.encPublicKey || !user.keySignature) throw new BadRequestException('Recipient has no registered encryption key');
    return { address: address.toLowerCase(), publicKey: user.encPublicKey, signature: user.keySignature };
  }
}

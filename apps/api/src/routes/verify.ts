import { BadRequestException, Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { BitcoinService } from '../services/bitcoin';

@ApiTags('verify')
@Controller('verify')
export class VerifyController {
  constructor(private bitcoin: BitcoinService) {}
  @Get(':cipherHash') verify(@Param('cipherHash') cipherHash: string) {
    if (!/^0x[\da-fA-F]{64}$/.test(cipherHash)) throw new BadRequestException('cipherHash must be bytes32');
    return this.bitcoin.getProof(cipherHash.toLowerCase());
  }
}

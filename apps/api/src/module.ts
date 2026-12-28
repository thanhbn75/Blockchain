import { Module, Global } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { DbService } from './services/db';
import { AuthController, UserController } from './routes/auth';
import { RecordsController } from './routes/records';
import { VerifyController } from './routes/verify';
import { AuthService } from './services/auth';
import { ChainService } from './services/chain';
import { IndexerService } from './services/indexer';
import { BitcoinService } from './services/bitcoin';
import { JwtGuard } from './routes/guard';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', 'apps/api/.env'], validate: (env) => {
    if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
    if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
    const chainId = Number(env.CHAIN_ID);
    if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new Error('CHAIN_ID must be a positive integer');
    if (env.CONTRACT_ADDRESS && !/^0x[\da-fA-F]{40}$/.test(env.CONTRACT_ADDRESS)) throw new Error('CONTRACT_ADDRESS must be an Ethereum address');
    return { ...env, CHAIN_ID: String(chainId) };
  } }), ScheduleModule.forRoot(), JwtModule.register({})],
  controllers: [AuthController, UserController, RecordsController, VerifyController],
  providers: [DbService, AuthService, ChainService, IndexerService, BitcoinService, JwtGuard],
})
export class AppModule {}

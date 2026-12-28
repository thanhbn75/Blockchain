import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './module';
import { BitcoinService } from './services/bitcoin';

async function run() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn', 'log'] });
  try { console.log(JSON.stringify(await app.get(BitcoinService).anchor())); }
  finally { await app.close(); }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });

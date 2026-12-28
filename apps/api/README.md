# HoSo API

NestJS + Prisma API for encrypted record storage. The API stores ciphertext and metadata only. Access-controlled routes ask the configured registry contract on every request; an RPC/configuration failure denies the request.

## Run locally

1. Start MySQL 8.4 from the workspace root: `docker compose up -d mysql`. It listens on `127.0.0.1:3307` and persists data in the `hoso_mysql_data` volume.
2. Copy `.env.example` to `.env` and set a random `JWT_SECRET` of at least 32 characters. The example database URL uses the compose-created `hoso` app user. Fill `RPC_URL` and the deployed `CONTRACT_ADDRESS` before using protected routes.
3. From the workspace root run `pnpm install`, `pnpm --filter @hoso/api prisma:deploy`, then `pnpm dev:api`.
4. Open `http://localhost:3000/docs`.

The compose credentials are development-only defaults; override `MYSQL_ROOT_PASSWORD` and `MYSQL_PASSWORD` in a root `.env` file for local use. If the database volume already exists, changing compose credentials does not update MySQL users in that existing volume. Files are stored under `FILE_DIR` with random server-generated names. `BTC_WIF` must be a dedicated Signet test key; never use a mainnet or personal key.

## Authentication

Call `GET /auth/nonce?address=0x...`, create a SIWE message with that nonce, exact configured `SIWE_DOMAIN`, `SIWE_URI` and `CHAIN_ID`, then `POST /auth/verify` with `{ "message": "...", "signature": "0x..." }`. The returned bearer JWT lasts one hour.

Register an X25519 raw 32-byte public key with `PUT /users/me/key` using `{ "publicKey": "0x...", "signature": "0x..." }`. The EIP-712 domain is `HoSo Encryption Key`, version `1`, configured chain ID. The primary type is `EncryptionPublicKey(bytes32 publicKey)`.

## Operational details

- Uploaded ciphertext is limited to 10 MiB, SHA-256 checked, and initially `PENDING`. The indexer marks matching hashes `CONFIRMED` after the configured finality depth.
- `POST /shares` saves a recipient wrapped key only. The owner must still submit the on-chain grant transaction; permissions in MySQL are an index/display cache.
- `PATCH .../important` adds a version to the next daily anchor. Run `pnpm --filter @hoso/api anchor` to anchor immediately.
- The Bitcoin service uses the Blockstream-compatible Signet API in `BTC_API_URL`; it spends confirmed UTXOs from the WIF-derived P2WPKH address and writes `HSV1 || root` in OP_RETURN.
- `GET /verify/:cipherHash` returns the saved Merkle path, root and Bitcoin confirmation metadata. A root/proof mismatch is treated as a server error.

The registry ABI is currently copied into `src/services/chain.ts` because the workspace has not yet received the ABI package from the contract owner. Replace that local ABI with the exported `packages/shared` ABI during integration. Until RPC and contract address are supplied, on-chain protected routes fail closed.

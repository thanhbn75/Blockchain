# HoSo API

NestJS + Prisma API for encrypted record storage. The API stores ciphertext and metadata only. Access-controlled routes ask the configured registry contract on every request; an RPC/configuration failure denies the request.

## Run locally

1. Start MySQL 8.4 from the workspace root: `docker compose up -d mysql`. It listens on `127.0.0.1:3307` and persists data in the `hoso_mysql_data` volume.
2. Copy `.env.example` to `.env` and set a random `JWT_SECRET` of at least 32 characters. The example values target the local Hardhat chain `31337` and the deployment in `packages/shared/deployments.json`.
3. Start Hardhat and deploy the contract with `pnpm --filter @hoso/contracts node` and `pnpm --filter @hoso/contracts deploy:local`.
4. From the workspace root run `pnpm --filter @hoso/api prisma:deploy`, then `pnpm dev:api`.
5. Open `http://localhost:3000/docs`.

The compose credentials are development-only defaults; override `MYSQL_ROOT_PASSWORD` and `MYSQL_PASSWORD` in a root `.env` file for local use. If the database volume already exists, changing compose credentials does not update MySQL users in that existing volume. Files are stored under `FILE_DIR` with random server-generated names. `BTC_WIF` must be a dedicated Signet test key; never use a mainnet or personal key.

## Authentication

Call `GET /auth/nonce?address=0x...`, create a SIWE message with that nonce, exact configured `SIWE_DOMAIN`, `SIWE_URI` and `CHAIN_ID`, then `POST /auth/verify` with `{ "message": "...", "signature": "0x..." }`. The returned bearer JWT lasts one hour.

Register an X25519 raw 32-byte public key with `PUT /users/me/key` using `{ "publicKey": "0x...", "signature": "0x..." }`. The EIP-712 domain is `HoSo Encryption Key`, version `1`, configured chain ID. The primary type is `EncryptionPublicKey(bytes32 publicKey)`.

## Operational details

- Uploaded ciphertext is limited to 10 MiB, SHA-256 checked, and initially `PENDING`. The indexer marks matching hashes `CONFIRMED` after the configured finality depth.
- `POST /shares` saves a recipient wrapped key only. The owner must still submit the on-chain grant transaction; permissions in MySQL are an index/display cache. `PUT/GET /folders/:folderId/keys` manages the owner's and caller's wrapped FK, while `GET /documents/:docId/recipients` and `GET /folders/:folderId/recipients` return indexed candidates checked against current on-chain access.
- `GET /documents/:docId/keys?version=N` returns the requested version's wrapped DEK, wrapped DK for the folder, direct recipient DK if present, and caller's wrapped FK. The client unwraps the hierarchy locally.
- `PATCH .../important` adds a version to the next daily anchor. Run `pnpm --filter @hoso/api anchor` to anchor immediately.
- The Bitcoin service uses the Blockstream-compatible Signet API in `BTC_API_URL`; it spends confirmed UTXOs from the WIF-derived P2WPKH address and writes `HSV1 || root` in OP_RETURN.
- `GET /verify/:cipherHash` returns the saved Merkle path, root and Bitcoin confirmation metadata. A root/proof mismatch is treated as a server error.

The registry access ABI used by `src/services/chain.ts` remains a small local `parseAbi` definition. Keep its methods/events synchronized with `packages/shared/src/abi.ts`. Protected routes fail closed when RPC or contract configuration is unavailable.

# `@hoso/contracts`

Smart contract và công cụ kiểm thử / triển khai cho **Hệ thống Quản lý, Phân quyền và Bảo mật Hồ sơ Số Đa lĩnh vực** (phần việc của **Thành**, sử dụng Hardhat 3 + TypeScript + Viem + `node:test`).

## Cấu trúc hiện tại (Bước 1–4)

- `contracts/IRecordRegistry.sol`: Interface chuẩn từ `docs/README.md` kèm 7 custom error (`AlreadyExists`, `NotFound`, `NotOwner`, `NotAllowed`, `InvalidGrantee`, `InvalidRole`, `InvalidExpiry`).
- `contracts/RecordRegistry.sol`: Triển khai `IRecordRegistry` bằng `mapping` (không dùng `Ownable`, không dùng vòng lặp mảng không giới hạn).
- `ignition/modules/RecordRegistry.ts`: Module Hardhat Ignition triển khai `RecordRegistry`.
- `scripts/export-abi.ts`: Đọc artifact biên dịch của `IRecordRegistry`, kiểm tra đủ hàm/event/error và xuất ABI sang `packages/shared/src/abi.ts` và `packages/shared/src/recordRegistry.abi.json`.
- `scripts/deploy.ts` & `scripts/deployments.ts`: Triển khai `RecordRegistry` qua Ignition và ghi `address`, `chainId`, `deployBlock` theo `chainId` vào `packages/shared/deployments.json`.
- `test/IRecordRegistry.abi.test.ts`: Kiểm tra ABI đã xuất khớp với `IRecordRegistry`, `RecordRegistry` và `viem`.
- `test/RecordRegistry.test.ts`: Bộ test `node:test` + `viem` cho toàn bộ 10 hàm, phân quyền, hết hạn, thu hồi, kế thừa thư mục và event.
- `test/RecordRegistry.deploy.test.ts`: Kiểm tra module Ignition và helper ghi `packages/shared/deployments.json`.
- `hardhat.config.ts`: Cấu hình Solidity `0.8.28`, mạng `localhost` (`chainId: 31337`), `sepolia` (`chainId: 11155111`) và `verify.etherscan` dùng `configVariable`.

## Lệnh thường dùng

```bash
pnpm --filter @hoso/contracts compile
pnpm --filter @hoso/contracts export-abi
pnpm --filter @hoso/contracts typecheck
pnpm --filter @hoso/contracts test
pnpm --filter @hoso/contracts test:coverage
```

## Hướng dẫn Deploy (Bước 4)

### 1. Chạy local (Hardhat Node)

Mở Terminal 1 để giữ mạng local chạy tại `http://127.0.0.1:8545` (`chainId: 31337`):

```bash
pnpm --filter @hoso/contracts node
```

Mở Terminal 2 để deploy và ghi thông tin vào `packages/shared/deployments.json`:

```bash
pnpm --filter @hoso/contracts deploy:local
```

### 2. Cấu hình biến bí mật trước khi deploy Sepolia

Không ghi RPC URL, private key hay API key vào code hoặc `.env` commit lên Git; dùng Hardhat Keystore:

```bash
pnpm --filter @hoso/contracts exec hardhat keystore set SEPOLIA_RPC_URL
pnpm --filter @hoso/contracts exec hardhat keystore set SEPOLIA_PRIVATE_KEY
pnpm --filter @hoso/contracts exec hardhat keystore set ETHERSCAN_API_KEY
```

*(Đảm bảo ví deploy thử nghiệm đã có Sepolia ETH từ faucet.)*

### 3. Deploy Sepolia và Verify trên Etherscan

```bash
# Deploy bằng script (tự chạy Ignition và ghi địa chỉ, chainId, block deploy vào packages/shared/deployments.json)
pnpm --filter @hoso/contracts deploy:sepolia

# Verify mã nguồn contract trên Etherscan (thay <CONTRACT_ADDRESS> bằng địa chỉ vừa deploy)
pnpm --filter @hoso/contracts verify:sepolia <CONTRACT_ADDRESS>
```

Hoặc dùng trực tiếp Hardhat Ignition CLI kèm `--verify`, sau đó chạy `deploy:sepolia` để đồng bộ thông tin sang `packages/shared/deployments.json`:

```bash
pnpm --filter @hoso/contracts exec hardhat ignition deploy --network sepolia --verify ignition/modules/RecordRegistry.ts
pnpm --filter @hoso/contracts deploy:sepolia
```

### 4. Đọc cấu hình từ `packages/shared/deployments.json`

File `packages/shared/deployments.json` lưu theo khóa `chainId` (`"31337"`, `"11155111"`, ...). Khi đổi mạng (ví dụ thay Sepolia bằng mạng khác), `apps/api` và `apps/web` chỉ cần đọc theo `CHAIN_ID` / `VITE_CHAIN_ID` từ `@hoso/shared/deployments.json`.

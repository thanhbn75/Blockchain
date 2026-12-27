# `@hoso/contracts`

Smart contract và công cụ kiểm thử / triển khai cho **Hệ thống Quản lý, Phân quyền và Bảo mật Hồ sơ Số Đa lĩnh vực** (phần việc của **Thành**, sử dụng Hardhat 3 + TypeScript + Viem + `node:test`).

## Cấu trúc hiện tại (Bước 1–3)

- `contracts/IRecordRegistry.sol`: Interface chuẩn từ `docs/README.md` kèm 7 custom error (`AlreadyExists`, `NotFound`, `NotOwner`, `NotAllowed`, `InvalidGrantee`, `InvalidRole`, `InvalidExpiry`).
- `contracts/RecordRegistry.sol`: Triển khai `IRecordRegistry` bằng `mapping` (không dùng `Ownable`, không dùng vòng lặp mảng không giới hạn).
- `scripts/export-abi.ts`: Đọc artifact biên dịch của `IRecordRegistry`, kiểm tra đủ hàm/event/error và xuất ABI sang `packages/shared/src/abi.ts` và `packages/shared/src/recordRegistry.abi.json`.
- `test/IRecordRegistry.abi.test.ts`: Kiểm tra ABI đã xuất khớp với `IRecordRegistry`, `RecordRegistry` và `viem`.
- `test/RecordRegistry.test.ts`: Bộ test `node:test` + `viem` cho toàn bộ 10 hàm, phân quyền, hết hạn, thu hồi, kế thừa thư mục và event.
- `hardhat.config.ts`: Cấu hình Solidity `0.8.28` và mạng `sepolia` dùng `configVariable("SEPOLIA_RPC_URL")`, `configVariable("SEPOLIA_PRIVATE_KEY")` (không lưu bí mật trong mã nguồn).

## Lệnh thường dùng

```bash
pnpm --filter @hoso/contracts compile
pnpm --filter @hoso/contracts export-abi
pnpm --filter @hoso/contracts typecheck
pnpm --filter @hoso/contracts test
pnpm --filter @hoso/contracts test:coverage
```

## Cấu hình biến môi trường / keystore (cho bước deploy)

```bash
pnpm --filter @hoso/contracts exec hardhat keystore set SEPOLIA_RPC_URL
pnpm --filter @hoso/contracts exec hardhat keystore set SEPOLIA_PRIVATE_KEY
```

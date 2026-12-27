# Ghi chú Bước 4 — Deploy & Hardhat Ignition (`RecordRegistry`)

## 1. Trạng thái hoàn thành

- **Đã hoàn thành:**
  - Cấu hình mạng `localhost` (`chainId: 31337`), `sepolia` (`chainId: 11155111`) và `verify.etherscan` (dùng `configVariable("ETHERSCAN_API_KEY")`) trong `packages/contracts/hardhat.config.ts`.
  - Tạo module Hardhat Ignition tại `packages/contracts/ignition/modules/RecordRegistry.ts`.
  - Tạo script deploy `packages/contracts/scripts/deploy.ts` (và helper `scripts/deployments.ts`) tự động ghi `address`, `chainId`, `deployBlock` vào `packages/shared/deployments.json`.
  - Xuất `@hoso/shared/deployments.json` trong `packages/shared/package.json`.
  - Kiểm tra tự động: `typecheck` (0 lỗi) và `hardhat test` (`14 passing (14 nodejs)`).
  - Deploy thành công lên mạng **local** (`localhost`, `chainId: 31337`).

- **Chưa thực hiện (tùy chọn bổ sung sau):**
  - Deploy thực tế lên testnet công khai **Sepolia** và verify trên **Etherscan** (hiện dự án chạy báo cáo trên môi trường local, chưa cấu hình private key ví test có Sepolia ETH).
  - Khi nào cần link contract trên Sepolia Etherscan, không cần sửa code — chỉ cần bổ sung ví test có Sepolia ETH và chạy lại các lệnh ở mục 4.

## 2. Thông tin deploy Local (bàn giao cho Minh & Dũng)

Đã ghi trong `packages/shared/deployments.json`:

- **Contract:** `RecordRegistry`
- **Network:** `localhost` (`http://127.0.0.1:8545`)
- **Chain ID:** `31337`
- **Address:** `0x5FbDB2315678afecb367f032d93F642f64180aa3`
- **Deploy block:** `1`
- **Tx hash:** `0xf32299ed79e69878ac9ac136cd07ca529d55f9350f8850debacc61c9b23724a8`

> Lưu ý khi tích hợp local:
> - `apps/api` (Minh): đặt `RPC_URL=http://127.0.0.1:8545`, `CHAIN_ID=31337`, `CONTRACT_ADDRESS=0x5FbDB2315678afecb367f032d93F642f64180aa3`.
> - `apps/web` (Dũng): đặt `VITE_CHAIN_ID=31337`, `VITE_CONTRACT_ADDRESS=0x5FbDB2315678afecb367f032d93F642f64180aa3` (và bổ sung chain Hardhat local trong cấu hình `wagmi`).

## 3. Lệnh kiểm tra và chạy Local chuẩn

```powershell
# Kiểm tra TypeScript và toàn bộ test
pnpm --filter @hoso/contracts typecheck
pnpm --filter @hoso/shared typecheck
pnpm --filter @hoso/contracts test

# Xem thông tin deploy hiện tại
Get-Content packages\shared\deployments.json
```

Nếu tắt rồi khởi động lại `hardhat node` mới ở Terminal 1 và muốn deploy lại từ đầu ở Terminal 2:

```powershell
# Terminal 1
pnpm --filter @hoso/contracts node

# Terminal 2
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue packages\contracts\ignition\deployments\chain-31337
pnpm --filter @hoso/contracts deploy:local
```

## 4. Lệnh deploy Sepolia & verify Etherscan (khi cần chạy testnet công khai)

1. Chuẩn bị ví MetaMask thử nghiệm có Sepolia ETH từ faucet và lưu các biến vào Hardhat Keystore (`ETHERSCAN_API_KEY` đã lưu sẵn):
   ```powershell
   pnpm --filter @hoso/contracts exec hardhat keystore set --force SEPOLIA_RPC_URL
   pnpm --filter @hoso/contracts exec hardhat keystore set --force SEPOLIA_PRIVATE_KEY
   ```
   - `SEPOLIA_RPC_URL`: URL đầy đủ bắt đầu bằng `https://` (ví dụ `https://ethereum-sepolia-rpc.publicnode.com` hoặc URL Alchemy/Infura Sepolia).
   - `SEPOLIA_PRIVATE_KEY`: private key 64 ký tự hex của ví test (không nhập mật khẩu hay địa chỉ ví).
2. Deploy và verify:
   ```powershell
   pnpm --filter @hoso/contracts deploy:sepolia
   pnpm --filter @hoso/contracts verify:sepolia <DIA_CHI_CONTRACT_SEPOLIA>
   ```

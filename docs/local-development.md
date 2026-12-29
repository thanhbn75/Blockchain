# Chạy HoSo trên local chain 31337

## Cấu hình

`apps/api/.env.example` và `apps/web/.env.example` dùng Hardhat local mặc định:

```env
SIWE_DOMAIN="localhost:5173"
SIWE_URI="http://localhost:5173"
CHAIN_ID="31337"
RPC_URL="http://127.0.0.1:8545"
CONTRACT_ADDRESS="0x5FbDB2315678afecb367f032d93F642f64180aa3"
CONTRACT_DEPLOY_BLOCK="1"
CONFIRMATIONS="0"
```

Sao chép `apps/api/.env.example` thành `apps/api/.env`, rồi thay `JWT_SECRET` bằng chuỗi ngẫu nhiên dài ít nhất 32 ký tự. Sao chép `apps/web/.env.example` thành `apps/web/.env`. Không commit hai file `.env`.

## Khởi động

Mở các PowerShell riêng tại thư mục gốc repo:

1. MySQL: `docker compose up -d mysql`
2. Hardhat local: `pnpm --filter @hoso/contracts node`
3. Deploy registry vào chain 31337: `pnpm --filter @hoso/contracts deploy:local`
4. API migration và server:

   ```powershell
   pnpm --filter @hoso/api prisma:deploy
   pnpm dev:api
   ```

5. Web: `pnpm dev:web`

Swagger ở `http://localhost:3000/docs`, web ở `http://localhost:5173`. `deploy:local` cập nhật `packages/shared/deployments.json`; nếu địa chỉ hoặc block deploy đổi, đồng bộ `CONTRACT_ADDRESS` và `CONTRACT_DEPLOY_BLOCK` trong `apps/api/.env`.

## Database đã có từ migration cũ

Schema hiện giữ `User.encPublicKey` ở `@db.VarChar(128)`. Migration mới mở rộng cột này vì public key dạng hex có tiền tố dài 66 ký tự:

```powershell
pnpm --filter @hoso/api prisma:deploy
```

Nếu cần chạy SQL trực tiếp trong MySQL:

```sql
ALTER TABLE `users` MODIFY `enc_public_key` VARCHAR(128) NULL;
```

Không cần migration mới cho khóa FK: FK bọc và các khóa hồ sơ được lưu trong bảng `wrapped_keys` hiện có. `recipient` nhận địa chỉ ví 42 ký tự hoặc folder ID 66 ký tự cho DK được bọc bằng FK.

Khi Hardhat node bị reset nhưng database MySQL còn dữ liệu, indexer có thể giữ block cursor cũ. Chỉ trong database phát triển local, đặt lại cursor trước khi chạy lại indexer:

```sql
DELETE FROM `sync_state` WHERE `id` = 1;
```

Không cấu hình `BTC_WIF` bằng khóa cá nhân. Neo Signet cần khóa thử nghiệm riêng và UTXO đã xác nhận; các luồng API/web local khác không cần biến đó.

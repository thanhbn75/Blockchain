# MINH (nhóm trưởng): Backend và neo Bitcoin

Đọc [README.md](README.md) trước. Bạn làm `apps/api`.

## Cần hiểu trước
- **SIWE** (Sign-In with Ethereum): đăng nhập bằng chữ ký ví, không dùng mật khẩu.
- **Indexer** (bộ lập chỉ mục): đọc event từ chuỗi và chép vào database.
- **Idempotent** (lặp lại không đổi kết quả): xử lý một event hai lần không sinh dữ liệu trùng.
- **Merkle tree** (cây băm): gom nhiều mã băm thành một mã gốc (root).
- **OP_RETURN:** đầu ra giao dịch Bitcoin dùng để ghi dữ liệu, không tiêu được.

## Cài đặt
```bash
pnpm add -g @nestjs/cli
nest new apps/api --package-manager pnpm
docker run -d --name hs-mysql -e MYSQL_ROOT_PASSWORD=dev_only -e MYSQL_DATABASE=hoso -p 3306:3306 mysql:8.4
```
`.env` (kèm `.env.example` không chứa bí mật): `DATABASE_URL`, `JWT_SECRET`, `RPC_URL`, `CHAIN_ID`, `CONTRACT_ADDRESS`, `FILE_DIR`, `BTC_WIF` (khóa ví Signet), `BTC_API_URL`.

## Database

```sql
CREATE TABLE users (
  address CHAR(42) PRIMARY KEY,
  enc_public_key VARCHAR(64), key_signature VARCHAR(200),
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE folders (
  id CHAR(66) PRIMARY KEY, owner CHAR(42) NOT NULL,
  name VARCHAR(150) NOT NULL,
  type ENUM('MEDICAL','ACADEMIC','LEGAL','FINANCE') NOT NULL,
  FOREIGN KEY (owner) REFERENCES users(address)
);
CREATE TABLE documents (
  id CHAR(66) PRIMARY KEY, folder_id CHAR(66) NOT NULL,
  owner CHAR(42) NOT NULL, metadata JSON NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (folder_id) REFERENCES folders(id),
  FOREIGN KEY (owner) REFERENCES users(address)
);
CREATE TABLE versions (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, document_id CHAR(66) NOT NULL,
  version_no INT NULL, cipher_hash CHAR(66) NOT NULL,
  storage_path VARCHAR(255) NOT NULL, wrapped_dek JSON NOT NULL,
  key_epoch INT NOT NULL DEFAULT 1, author CHAR(42) NOT NULL,
  status ENUM('PENDING','CONFIRMED') NOT NULL DEFAULT 'PENDING',
  important BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (document_id, version_no), UNIQUE (document_id, cipher_hash),
  FOREIGN KEY (document_id) REFERENCES documents(id)
);
-- Khóa đã bọc: DK theo FK, và FK/DK bọc cho từng người
CREATE TABLE wrapped_keys (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  target_type ENUM('FOLDER','DOCUMENT') NOT NULL, target_id CHAR(66) NOT NULL,
  recipient VARCHAR(66) NOT NULL, -- địa chỉ ví, hoặc folderId nếu DK bọc bằng FK
  key_epoch INT NOT NULL, payload JSON NOT NULL,
  UNIQUE (target_type, target_id, recipient, key_epoch)
);
CREATE TABLE permissions (
  target_type ENUM('FOLDER','DOCUMENT') NOT NULL, target_id CHAR(66) NOT NULL,
  grantee CHAR(42) NOT NULL, role TINYINT NOT NULL,
  expires_at BIGINT NOT NULL, tx_hash CHAR(66) NOT NULL,
  PRIMARY KEY (target_type, target_id, grantee)
);
CREATE TABLE anchor_batches (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, merkle_root CHAR(64) NOT NULL,
  txid CHAR(64), block_height INT, block_time BIGINT,
  status ENUM('PENDING','SENT','CONFIRMED') NOT NULL
);
CREATE TABLE anchor_items (
  batch_id BIGINT NOT NULL, version_id BIGINT NOT NULL, proof JSON NOT NULL,
  PRIMARY KEY (batch_id, version_id),
  FOREIGN KEY (batch_id) REFERENCES anchor_batches(id),
  FOREIGN KEY (version_id) REFERENCES versions(id)
);
CREATE TABLE sync_state (id TINYINT PRIMARY KEY, last_block BIGINT NOT NULL);
CREATE TABLE audit_logs (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, actor CHAR(42), action VARCHAR(50),
  target_id CHAR(66), created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Dữ liệu mẫu
INSERT INTO users (address) VALUES ('0x1111111111111111111111111111111111111111');
INSERT INTO folders VALUES (CONCAT('0x', REPEAT('a',64)),
  '0x1111111111111111111111111111111111111111', 'Hợp đồng 2026', 'LEGAL');
```

Bảng `permissions` chỉ là **bản sao để hiển thị**. Khi trả file, luôn hỏi contract bằng `hasAccess()`.

## Các bước (dán prompt vào AI)

Mở đầu mỗi phiên, gửi cho AI: README.md và file này.

**Bước 1. Khung dự án**
> Tạo dự án NestJS có Prisma (MySQL), ConfigModule kiểm tra biến môi trường, ValidationPipe, Swagger tại /docs. Chuyển SQL trong README thành schema.prisma và migration. Kiểm tra tài liệu Prisma bản đang cài trước khi viết cấu hình.

✅ Migration chạy sạch, `/docs` mở được.

**Bước 2. Đăng nhập**
> Viết module auth theo SIWE bằng viem: nonce dùng một lần, hết hạn sau 5 phút; kiểm tra domain và chainId; cấp JWT. Viết PUT /users/me/key xác minh chữ ký EIP-712 của public key.

✅ Chữ ký sai hoặc nonce dùng lại bị trả 401.

**Bước 3. Thư mục, hồ sơ, file**
> Viết API folders và documents theo bảng API. Metadata kiểm tra bằng schema của từng loại trong packages/shared. File giới hạn 10 MB, server tự tính SHA-256 và so với cipherHash client gửi. Tên file lưu do server sinh. Bản ghi mới ở trạng thái PENDING.

✅ Metadata thiếu trường, file quá cỡ, sai hash đều bị từ chối.

**Bước 4. Quyền và indexer**
> Viết service đọc hasAccess() qua viem (dùng ABI từ packages/shared). Viết guard cho route tải file và lấy khóa; lỗi RPC thì từ chối. Viết indexer đọc event theo khoảng block, lưu last_block, idempotent, chỉ xử lý block đã đủ số xác nhận; cập nhật permissions, số phiên bản và trạng thái CONFIRMED.

✅ Thu hồi on-chain xong thì tải file trả 403. Tắt rồi bật lại indexer không mất hay trùng event.

**Bước 5. Neo Bitcoin**
> Dùng bitcoinjs-lib trên Signet. Lá = SHA256(0x00 || cipherHash), nút = SHA256(0x01 || trái || phải), nút lẻ được đẩy thẳng lên tầng trên. Payload OP_RETURN = "HSV1" + root (36 byte). Lấy UTXO và phát giao dịch qua API khám phá Signet. Cron mỗi ngày, có thêm lệnh chạy tay cho demo. Lưu proof từng phiên bản và làm GET /verify/:cipherHash.

✅ Thấy OP_RETURN trên trình khám phá Signet; proof tính lại đúng root. Xin coin từ faucet (vòi phát coin thử) sớm.

**Bước 6. Kiểm thử**
> Viết e2e test cho: đăng nhập, upload, tải file khi có quyền / không quyền / hết hạn, verify.

## Bàn giao
- Cho Dũng: Swagger và dữ liệu mock ngay cuối giai đoạn 1.
- Nhận từ Thành: ABI, địa chỉ contract, block deploy.

## Câu hỏi vấn đáp / phỏng vấn

1. **Vì sao không lưu file lên blockchain?** Phí cao, chậm, công khai và không xóa được. Chỉ lưu mã băm.
2. **SIWE chống phát lại (replay) thế nào?** Nonce một lần, có hạn, gắn domain và chainId.
3. **JWT còn hạn nhưng quyền đã bị thu hồi?** JWT chỉ xác thực danh tính; quyền được kiểm tra lại on-chain mỗi lần.
4. **Authentication và authorization khác gì?** Authentication (xác thực): bạn là ai. Authorization (phân quyền): bạn được làm gì.
5. **DB và chain lệch nhau thì sao?** Chain là nguồn đúng cho quyền; indexer đồng bộ lại.
6. **Reorg (tổ chức lại chuỗi) là gì?** Một số block gần nhất bị thay thế; vì vậy chờ đủ xác nhận.
7. **Vì sao dùng cột JSON cho metadata?** Mỗi loại hồ sơ có trường khác nhau; đổi lại phải kiểm tra ở tầng ứng dụng.
8. **Timestamp Bitcoin chứng minh gì?** Dữ liệu đã tồn tại trước thời điểm khối. Không chứng minh ai là tác giả hay nội dung đúng.
9. **Merkle proof lợi gì?** Một giao dịch neo được nhiều file; mỗi file chứng minh bằng vài mã băm.
10. **Server bị hack thì mất gì?** Lộ metadata, có thể xóa file. Không giải mã được nội dung nếu frontend chưa bị sửa; frontend bị sửa là rủi ro lớn còn lại.

# Hệ thống Quản lý, Phân quyền và Bảo mật Hồ sơ Số Đa lĩnh vực

**Cả 3 người đọc file này trước**, sau đó đọc file riêng của mình:
[Minh](README-MINH.md) · [Thành](README-THANH.md) · [Dũng](README-DUNG.md)

Đây là **quy ước chung**. Muốn đổi interface (giao diện lập trình), API hay định dạng mã hóa thì mở pull request (yêu cầu gộp mã) và cả 3 người cùng duyệt.

## 1. Kiến trúc

```mermaid
flowchart LR
  U[React + MetaMask<br/>mã hóa / giải mã] -->|REST| B[NestJS API]
  U -->|giao dịch| C[Contract trên Ethereum]
  B -->|đọc quyền, event| C
  B --> D[(MySQL)]
  B --> F[(Kho file đã mã hóa)]
  B -->|OP_RETURN| T[Bitcoin Signet]
```

Đây là kiến trúc **lai (hybrid)**: quyền và mã băm nằm on-chain (trên chuỗi), file nằm ở server tập trung. Server đọc được metadata (dữ liệu đặc tả) nhưng không đọc được nội dung file.

## 2. Cấu trúc thư mục

```
apps/api            (Minh)
apps/web            (Dũng)
packages/contracts  (Thành)
packages/shared     type, schema metadata, ABI (Thành xuất ABI)
packages/crypto     (Dũng)
```

## 3. Công cụ chung

Node.js từ 22.13, pnpm, Git, Docker (chạy MySQL), MetaMask. Mỗi người dùng **ví thử nghiệm riêng**. Không commit (đưa lên Git) file `.env`, private key (khóa riêng) hay seed phrase (cụm từ khôi phục).

## 4. Quy ước dữ liệu

| Tên | Định dạng |
|---|---|
| `folderId`, `docId` | 32 byte ngẫu nhiên, hex có `0x`, do frontend sinh |
| `cipherHash` | SHA-256 của toàn bộ file đã mã hóa |
| Địa chỉ ví | backend lưu chữ thường |
| Thời gian | Unix giây, UTC. `expiresAt = 0` là không hết hạn |
| Role (vai trò) | `0` NONE, `1` VIEW (xem), `2` EDIT (sửa) |
| Kích thước file | tối đa 10 MB |

### Loại hồ sơ và metadata

| type | Trường bắt buộc |
|---|---|
| `MEDICAL` | title, facility, visitDate |
| `ACADEMIC` | title, school, issueDate |
| `LEGAL` | title, contractNo, parties, signDate |
| `FINANCE` | title, company, fiscalYear |

Chỉ dùng dữ liệu giả khi phát triển và demo.

## 5. Mô hình khóa

```
Folder Key (FK, khóa thư mục)
 └─ bọc Document Key (DK, khóa hồ sơ)
     └─ bọc File Key (DEK, khóa của từng phiên bản)
         └─ mã hóa nội dung file
```

- "Bọc khóa" (key wrapping) nghĩa là mã hóa một khóa bằng một khóa khác.
- Chia sẻ **thư mục**: bọc FK cho người nhận. Chia sẻ **một file**: bọc DK cho người nhận. Nhờ vậy người nhận đọc được cả phiên bản mới, và người có quyền EDIT tạo được phiên bản mới.
- Bọc cho người nhận: X25519 với khóa tạm (ephemeral) → HKDF-SHA256 (hàm dẫn xuất khóa) → AES-256-GCM. Kết quả: `{ephemeralPublicKey, iv, ciphertext}`.
- Định dạng file: `"HSV1"` (4 byte) + IV (12 byte, mới cho mỗi lần mã hóa) + bản mã kèm tag (thẻ xác thực). AAD (dữ liệu xác thực kèm theo) là `docId`.
- Public key (khóa công khai) X25519 của mỗi người phải được ví của họ ký (EIP-712). Người chia sẻ **kiểm tra chữ ký trước khi bọc khóa**, để server không tráo được khóa.
- Sau khi thu hồi: chủ sở hữu tạo khóa đời mới (epoch) cho các phiên bản sau và chia lại cho người còn quyền. Thu hồi quyền thư mục thì đổi cả FK lẫn DK.

## 6. Interface của contract

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface IRecordRegistry {
    enum Role { NONE, VIEW, EDIT }

    event FolderRegistered(bytes32 indexed folderId, address indexed owner);
    event DocumentRegistered(bytes32 indexed docId, bytes32 indexed folderId, address indexed owner, bytes32 cipherHash);
    event VersionAdded(bytes32 indexed docId, uint32 version, bytes32 cipherHash, address indexed author);
    event AccessGranted(bytes32 indexed docId, address indexed grantee, Role role, uint64 expiresAt);
    event FolderAccessGranted(bytes32 indexed folderId, address indexed grantee, Role role, uint64 expiresAt);
    event AccessRevoked(bytes32 indexed docId, address indexed grantee);
    event FolderAccessRevoked(bytes32 indexed folderId, address indexed grantee);

    function registerFolder(bytes32 folderId) external;
    function registerDocument(bytes32 docId, bytes32 folderId, bytes32 cipherHash) external;
    function addVersion(bytes32 docId, bytes32 cipherHash) external;
    function grantAccess(bytes32 docId, address grantee, Role role, uint64 expiresAt) external;
    function grantFolderAccess(bytes32 folderId, address grantee, Role role, uint64 expiresAt) external;
    function revokeAccess(bytes32 docId, address grantee) external;
    function revokeFolderAccess(bytes32 folderId, address grantee) external;

    function getRole(bytes32 docId, address user) external view returns (Role);
    function hasAccess(bytes32 docId, address user, Role required) external view returns (bool);
    function getVersion(bytes32 docId, uint32 version) external view
        returns (bytes32 cipherHash, address author, uint64 createdAt);
}
```

Quy tắc:
- Chủ sở hữu luôn có EDIT. Chỉ chủ sở hữu được cấp và thu hồi.
- Quyền hiệu lực là **mức cao hơn** giữa quyền file và quyền thư mục còn hạn.
- Thu hồi quyền file **không** xóa quyền thư mục. Giao diện phải cảnh báo.
- Phiên bản đánh số từ 1.

## 7. API

Mọi route (đường dẫn) trừ `/auth/*` và `/verify/*` cần JWT (mã phiên đăng nhập).

| Method | Path | Việc |
|---|---|---|
| GET | `/auth/nonce` | Lấy nonce (số dùng một lần) |
| POST | `/auth/verify` | Đăng nhập SIWE, trả JWT |
| PUT | `/users/me/key` | Đăng ký public key X25519 kèm chữ ký |
| GET | `/users/:address/key` | Lấy public key người nhận |
| POST, GET | `/folders` | Tạo, liệt kê thư mục |
| POST | `/documents` | Upload (tải lên) file mã hóa, metadata, khóa đã bọc; trạng thái PENDING (chờ) |
| POST | `/documents/:docId/versions` | Upload phiên bản mới |
| GET | `/documents` | Tìm kiếm, phân trang hồ sơ được phép xem |
| GET | `/documents/:docId/versions/:v/content` | Tải file mã hóa (kiểm tra quyền on-chain) |
| GET | `/documents/:docId/keys` | Khóa đã bọc dành cho người gọi |
| POST | `/shares` | Lưu khóa đã bọc cho người nhận, trước khi gửi giao dịch cấp quyền |
| PATCH | `/documents/:docId/versions/:v/important` | Đánh dấu cần neo Bitcoin |
| GET | `/verify/:cipherHash` | Merkle proof (bằng chứng Merkle), txid, thời gian khối |

Phiên bản chỉ chuyển sang CONFIRMED (đã xác nhận) khi backend thấy event có đúng `cipherHash`.

## 8. Quy trình Git

- Nhánh: `main` (chạy được), `dev`, `feat/<tên>-<việc>`.
- Mỗi pull request cần 1 người khác review (duyệt). Vòng duyệt: Minh → Thành → Dũng → Minh.
- Commit dạng `feat(api): ...`, `fix(web): ...`, `test(contract): ...`.

## 9. Mốc công việc

| Giai đoạn | Minh | Thành | Dũng | Xong khi |
|---|---|---|---|---|
| 1. Chốt thiết kế | ERD (sơ đồ dữ liệu), OpenAPI | interface, ABI | định dạng mã hóa | 3 người duyệt |
| 2. Làm song song | API, DB | contract, test | crypto, giao diện mock (giả lập) | test từng phần đạt |
| 3. Tích hợp | indexer, quyền | deploy, hỗ trợ tích hợp | nối API và contract | chạy hết kịch bản demo |
| 4. Hoàn thiện | neo Bitcoin | ví HD, gas | xác minh, giao diện | báo cáo và demo |

Thời gian mỗi giai đoạn: `[điền theo hạn nộp]`.

**Kịch bản demo:** A tải hợp đồng lên → cấp B quyền VIEW có hạn → B giải mã được → A thu hồi → B bị từ chối → sửa 1 byte file và thấy xác minh thất bại → xem giao dịch OP_RETURN.

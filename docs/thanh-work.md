# Tổng hợp phần việc của Thành trong dự án

Tài liệu này tổng hợp và giải thích toàn bộ phần việc thuộc phạm vi của **Thành** (Smart Contract, ABI/Type dùng chung, Triển khai, Đo Gas và Module Ví HD), đối chiếu giữa quy ước thiết kế tại [docs/README.md](README.md), hướng dẫn tại [docs/README-THANH.md](README-THANH.md) và mã nguồn thực tế trong dự án.

---

## 1. Tổng quan vai trò trong kiến trúc hệ thống

Dự án áp dụng **kiến trúc lai (hybrid)**:
- **Off-chain (`apps/api` + MySQL + kho file):** lưu file đã mã hóa (`HSV1`), metadata và các khóa đã bọc.
- **On-chain Ethereum (`packages/contracts`):** lưu quyền sở hữu thư mục/hồ sơ, mã băm `cipherHash` của từng phiên bản và phân quyền `NONE` / `VIEW` / `EDIT`.
- **On-chain Bitcoin Signet (`apps/api`):** neo Merkle root để chứng minh dấu thời gian.

Phần việc của Thành tập trung ở 2 package:
- `packages/contracts` (`@hoso/contracts`): viết, kiểm thử, đo gas và triển khai smart contract `RecordRegistry` bằng **Hardhat 3 + Solidity `0.8.28` + TypeScript + Viem + `node:test`**.
- `packages/shared` (`@hoso/shared`): xuất ABI, type dùng chung, file thông tin triển khai `deployments.json` và module minh họa **Ví HD (`@hoso/shared/hd`)**.

---

## 2. Bảng đối chiếu tiến độ 6 bước theo `docs/README-THANH.md`

| Bước | Nội dung yêu cầu | Thành phần đã làm trong repo | Trạng thái |
| --- | --- | --- | --- |
| **Bước 1** | Interface `IRecordRegistry`, 7 custom error, biên dịch & xuất ABI sang `packages/shared` | `packages/contracts/contracts/IRecordRegistry.sol`, `scripts/export-abi.ts`, `packages/shared/src/abi.ts`, `packages/shared/src/recordRegistry.abi.json`, `packages/shared/src/types.ts` | Hoàn thành |
| **Bước 2** | Cài đặt `RecordRegistry` dùng `mapping`, không dùng vòng lặp vô hạn, phát đầy đủ event | `packages/contracts/contracts/RecordRegistry.sol` | Hoàn thành |
| **Bước 3** | Viết test TypeScript (`viem`) cho mọi hàm, lỗi, hết hạn (tua thời gian), thu hồi, kế thừa thư mục, event & coverage | `packages/contracts/test/RecordRegistry.test.ts`, `IRecordRegistry.abi.test.ts`, `RecordRegistry.deploy.test.ts`, `coverage/` | Hoàn thành (`16 passing`, `100%` line coverage) |
| **Bước 4** | Module Hardhat Ignition, deploy local & hướng dẫn Sepolia/verify, ghi `packages/shared/deployments.json` | `ignition/modules/RecordRegistry.ts`, `scripts/deploy.ts`, `scripts/deployments.ts`, `hardhat.config.ts`, `step4.md`, `packages/shared/deployments.json` | Hoàn thành local (`chainId: 31337`); Sepolia đã cấu hình sẵn, chưa deploy thực tế lên testnet |
| **Bước 5** | Đo gas từng hàm, lập bảng và giải thích hàm tốn nhất | `packages/contracts/test/gasReport.ts` | Hoàn thành |
| **Bước 6** | Module Ví HD (`@hoso/shared/hd`): BIP-39, BIP-44 ETH, BIP-84 Signet, EIP-712 `OwnershipClaim`, test vector chuẩn | `packages/shared/src/hd/index.ts`, `packages/shared/src/hd/README.md`, `packages/shared/test/hd.test.mjs` | Hoàn thành (`4/4` test đạt) |

---

## 3. Giải thích chi tiết từng phần đã triển khai

### Bước 1: Interface `IRecordRegistry` và xuất ABI sang `@hoso/shared`

- **File chính:** `packages/contracts/contracts/IRecordRegistry.sol`, `packages/contracts/scripts/export-abi.ts`
- **Nội dung kỹ thuật:**
  - Định nghĩa `enum Role { NONE, VIEW, EDIT }` tương ứng `0`, `1`, `2`.
  - Định nghĩa đủ **7 custom error** tiết kiệm gas hơn chuỗi `require` truyền thống:
    1. `AlreadyExists()` — `folderId` hoặc `docId` đã tồn tại.
    2. `NotFound()` — không tìm thấy thư mục, hồ sơ hoặc số phiên bản.
    3. `NotOwner()` — người gọi (`msg.sender`) không phải chủ sở hữu.
    4. `NotAllowed()` — ID/hash bằng `0` hoặc không đủ quyền `EDIT` khi thêm phiên bản.
    5. `InvalidGrantee()` — địa chỉ người nhận là `address(0)` hoặc trùng với chính chủ sở hữu.
    6. `InvalidRole()` — cấp quyền với `Role.NONE` (không hợp lệ; muốn xóa quyền phải dùng `revoke*`).
    7. `InvalidExpiry()` — `expiresAt != 0` nhưng nhỏ hơn hoặc bằng `block.timestamp`.
  - Định nghĩa đủ **7 event** và **10 hàm** khớp hoàn toàn với `docs/README.md`.
- **Xuất ABI & Type dùng chung:**
  - Script `export-abi.ts` đọc artifact biên dịch từ `IRecordRegistry.json`, kiểm tra đủ 10 hàm, 7 event, 7 error rồi tự động sinh:
    - `packages/shared/src/abi.ts` (export `recordRegistryAbi` và `RECORD_REGISTRY_ABI` dạng `as const` cho TypeScript/Viem).
    - `packages/shared/src/recordRegistry.abi.json` (dạng JSON thuần).
  - `packages/shared/src/types.ts` chuẩn hóa các hằng số và kiểu dùng chung: `RECORD_ROLES`, `RECORD_REGISTRY_ERRORS`, `MAX_FILE_SIZE_BYTES`, `OnChainVersion`, `ContractDeployment`, `DeploymentMap`.

---

### Bước 2: Smart Contract `RecordRegistry`

- **File chính:** `packages/contracts/contracts/RecordRegistry.sol`
- **Thiết kế lưu trữ & tối ưu EVM:**
  - Không dùng `Ownable` (không có admin toàn cục); quyền quản trị gắn trực tiếp với địa chỉ ví tạo thư mục/hồ sơ.
  - Chỉ dùng `mapping` để tra cứu $O(1)$, không dùng mảng động có vòng lặp không giới hạn (tránh rủi ro hết gas khi dữ liệu lớn):
    - `_folders[folderId]` → `Folder { owner }`
    - `_documents[docId]` → `Document { owner, versionCount, folderId }`
    - `_versions[docId][version]` → `Version { cipherHash, author, createdAt }`
    - `_docPermissions[docId][grantee]` → `Permission { role, expiresAt }`
    - `_folderPermissions[folderId][grantee]` → `Permission { role, expiresAt }`
- **Logic các nhóm hàm chính:**
  1. **Đăng ký thư mục & hồ sơ:**
     - `registerFolder(folderId)`: kiểm tra `folderId != 0` và chưa tồn tại, gán `owner = msg.sender`, phát `FolderRegistered`.
     - `registerDocument(docId, folderId, cipherHash)`: kiểm tra đầu vào khác `0`, `docId` chưa tồn tại, `folderId` phải tồn tại và `msg.sender` phải là chủ thư mục. Tự động tạo phiên bản `1` (`versionCount = 1`, `createdAt = uint64(block.timestamp)`) và phát `DocumentRegistered`.
  2. **Thêm phiên bản:**
     - `addVersion(docId, cipherHash)`: kiểm tra hồ sơ tồn tại, `cipherHash != 0`, và `_hasAccess(docId, msg.sender, Role.EDIT)` phải đúng. Tăng `versionCount` lên 1, lưu `Version` mới và phát `VersionAdded`.
  3. **Cấp & thu hồi quyền:**
     - `grantAccess` / `grantFolderAccess`: chỉ chủ sở hữu (`_requireOwner`) được gọi; kiểm tra `grantee`, `role` (`VIEW` hoặc `EDIT`), `expiresAt` (`0` là không hết hạn, hoặc `> block.timestamp`).
     - `revokeAccess` / `revokeFolderAccess`: chỉ chủ sở hữu được gọi; xóa bản ghi trong mapping tương ứng (`delete`) và phát `AccessRevoked` / `FolderAccessRevoked`.
  4. **Tính quyền hiệu lực (`_getRole`, `_activeRole`, `_hasAccess`):**
     - Nếu `doc` chưa tồn tại hoặc `user == address(0)` → `Role.NONE`.
     - Nếu `user == doc.owner` → luôn trả `Role.EDIT`.
     - Với người dùng khác: lấy giá trị lớn hơn giữa quyền trực tiếp trên hồ sơ và quyền trên thư mục chứa hồ sơ (mỗi quyền đều kiểm tra hết hạn qua `expiresAt != 0 && expiresAt <= block.timestamp` trong `_activeRole`).
     - Do đó: **thu hồi quyền file (`revokeAccess`) không xóa quyền thư mục**, đúng quy ước của hệ thống.
  5. **Truy vấn dữ liệu:**
     - `getRole(docId, user)` và `hasAccess(docId, user, required)` (backend gọi `hasAccess` qua RPC trước khi cho tải file).
     - `getVersion(docId, version)` kiểm tra `version >= 1 && version <= doc.versionCount` và trả `(cipherHash, author, createdAt)`.

---

### Bước 3: Bộ kiểm thử tự động & Độ phủ (Coverage)

- **Các file test trong `packages/contracts/test/`:**
  1. `IRecordRegistry.abi.test.ts` (4 test): kiểm tra ABI TS khớp với JSON và artifact của `RecordRegistry`, đủ 7 error, 7 event, 10 hàm, encode calldata và custom error bằng `viem`.
  2. `RecordRegistry.deploy.test.ts` (2 test): kiểm tra deploy qua Hardhat Ignition và hàm trích xuất metadata từ `journal.jsonl` để cập nhật `deployments.json` theo `chainId`.
  3. `RecordRegistry.test.ts` (8 test): kiểm tra đăng ký thư mục/hồ sơ/v1, kiểm tra lỗi đầu vào và trùng ID, người lạ cấp/thu hồi quyền bị `NotOwner`, validate `grantee`/`role`/`expiry`, `VIEW` không gọi được `addVersion` còn `EDIT` gọi được, tua thời gian block (`networkHelpers.time.increaseTo`) để test hết hạn quyền, kế thừa quyền thư mục và giữ quyền thư mục sau khi thu hồi quyền file.
  4. `gasReport.ts` (1 test): kịch bản chạy và in bảng đo gas cho cả 10 hàm.
- **Kết quả kiểm thử thực tế:**
  - Chạy `pnpm --filter @hoso/contracts test`: **16 passing (16 nodejs)**.
  - File báo cáo coverage tại `packages/contracts/coverage/lcov.info`: **`LH: 80 / LF: 80` (đạt 100% độ phủ dòng trên `RecordRegistry.sol`)**.

---

### Bước 4: Triển khai (Hardhat Ignition) & Quản lý địa chỉ đa mạng

- **Các file chính:**
  - `packages/contracts/hardhat.config.ts`: cấu hình compiler `0.8.28` (bản `production` bật optimizer `runs: 200`), mạng `hardhatMainnet` (mô phỏng), `localhost` (`http://127.0.0.1:8545`, `chainId: 31337`), `sepolia` (`chainId: 11155111` dùng `configVariable("SEPOLIA_RPC_URL")` và `configVariable("SEPOLIA_PRIVATE_KEY")`), cùng `verify.etherscan` dùng `configVariable("ETHERSCAN_API_KEY")`.
  - `packages/contracts/ignition/modules/RecordRegistry.ts`: module Ignition deploy `RecordRegistry`.
  - `packages/contracts/scripts/deploy.ts` & `deployments.ts`: tự động chạy Ignition, đọc `journal.jsonl` lấy `address`, `deployBlock`, `txHash`, rồi ghi vào `packages/shared/deployments.json` theo khóa `chainId`.
- **Trạng thái triển khai hiện tại (`packages/shared/deployments.json`):**
  - Đã deploy thành công lên mạng **`localhost`** (`chainId: 31337`) tại địa chỉ `0x5FbDB2315678afecb367f032d93F642f64180aa3`, `deployBlock: 1`.
  - Mạng **Sepolia** mới ở mức cấu hình sẵn (chưa cần chạy khi demo local; khi cần đưa lên testnet chỉ việc nạp Sepolia ETH vào ví test, lưu biến vào Hardhat Keystore rồi chạy `deploy:sepolia` và `verify:sepolia`).

---

### Bước 5: Đo và phân tích chi phí Gas

Kết quả chạy thực tế từ `packages/contracts/test/gasReport.ts`:

| Hàm | Loại | Gas tiêu thụ (`gasUsed`) | Ghi chú |
| --- | --- | ---: | --- |
| `registerFolder` | Write (tx) | 46,102 | Tạo thư mục mới (ghi storage slot mới) |
| `registerDocument` | Write (tx) | 118,078 | Đăng ký hồ sơ + version 1 |
| `addVersion` | Write (tx) | 76,272 | Thêm phiên bản v2 cho hồ sơ |
| `grantAccess` | Write (tx) | 50,993 | Cấp quyền VIEW trên hồ sơ (ghi mới) |
| `grantFolderAccess` | Write (tx) | 51,045 | Cấp quyền EDIT trên thư mục (ghi mới) |
| `revokeAccess` | Write (tx) | 27,343 | Thu hồi quyền trên hồ sơ (xóa/đặt về 0) |
| `revokeFolderAccess` | Write (tx) | 27,285 | Thu hồi quyền trên thư mục (xóa/đặt về 0) |
| `getRole` | View (`estimateGas`) | 25,324 | Chỉ đọc (gọi off-chain miễn phí) |
| `hasAccess` | View (`estimateGas`) | 25,635 | Chỉ đọc (gọi off-chain miễn phí) |
| `getVersion` | View (`estimateGas`) | 29,965 | Chỉ đọc (gọi off-chain miễn phí) |

**Giải thích:**
- **`registerDocument` tốn gas nhất (118,078 gas)** vì trong một giao dịch phải khởi tạo nhiều slot lưu trữ mới từ `0` sang khác `0` (`SSTORE` ghi mới tốn gas cao): vừa ghi `Document` (`owner`, `versionCount`, `folderId`) vào `_documents[docId]`, vừa ghi `Version` đầu tiên (`cipherHash`, `author`, `createdAt`) vào `_versions[docId][1]`, kèm đọc `_folders[folderId].owner` và phát event `DocumentRegistered`.
- **`addVersion` đứng thứ hai (76,272 gas)** vì ghi mới một struct `Version`, tăng `versionCount` và thực hiện kiểm tra `_hasAccess`.
- **`revokeAccess` / `revokeFolderAccess` tốn ít gas nhất trong các hàm ghi (~27,300 gas)** vì xóa dữ liệu (`delete` đưa slot về `0`) giúp giảm chi phí lưu trữ EVM.
- **Các hàm `view` (`getRole`, `hasAccess`, `getVersion`)** có số `estimateGas` chỉ để tham khảo nếu được gọi từ một giao dịch on-chain khác; khi backend hoặc frontend gọi đọc từ bên ngoài chuỗi (`eth_call`), chi phí là **0 gas**.

---

### Bước 6: Module Ví HD minh họa (`@hoso/shared/hd`)

- **Các file chính:** `packages/shared/src/hd/index.ts`, `packages/shared/src/hd/README.md`, `packages/shared/test/hd.test.mjs`
- **Chức năng đã cài đặt:**
  - `generateDemoMnemonic(wordCount)`: sinh cụm từ khôi phục BIP-39 (12 hoặc 24 từ tiếng Anh) qua `viem/accounts`; không ghi ra storage hay log.
  - `deriveEthereumAddress(mnemonic, index)`: dẫn xuất địa chỉ Ethereum theo chuẩn BIP-44 (`m/44'/60'/0'/0/i`).
  - `deriveBitcoinSignetAddress(mnemonic, index)`: dẫn xuất địa chỉ native SegWit (`tb1q...`) cho Bitcoin Signet theo chuẩn BIP-84 (`m/84'/1'/0'/0/i`) bằng `bitcoinjs-lib` với tham số `testnet`.
  - `deriveDemoAddresses(mnemonic, count)`: sinh đồng thời danh sách cặp địa chỉ ETH + Bitcoin Signet (từ 1 đến 20 tài khoản).
  - `signOwnershipClaim` & `verifyOwnershipClaim`: ký và xác minh cấu trúc EIP-712 `OwnershipClaim { bytes32 docId, bytes32 cipherHash }` gắn với `domain { name: "RecordRegistry", version: "1", chainId, verifyingContract }`.
- **Kết quả test (`pnpm --filter @hoso/shared test`):** **4/4 test đạt** (kiểm tra base path, EIP-712 types, tính xác định với test vector BIP-39 chuẩn `abandon ... about`, và xác minh chữ ký thất bại ngay khi `cipherHash` đổi 1 byte).

---

## 4. Điểm giao tiếp với phần việc của Minh (`apps/api`) và Dũng (`apps/web`)

- **Frontend (`apps/web/src/main.tsx`):**
  - Import trực tiếp `recordRegistryAbi` từ `@hoso/shared/abi`, cấu hình địa chỉ theo `chainId` từ `@hoso/shared/deployments.json`, kiểu/schema từ `@hoso/shared/metadata`, và bộ hàm Ví HD từ `@hoso/shared/hd` cho tab demo Ví HD.
- **Backend (`apps/api`):**
  - Dùng chung schema `metadata` từ `@hoso/shared`.
  - Cấu hình `CONTRACT_ADDRESS`, `CHAIN_ID`, `CONTRACT_DEPLOY_BLOCK` lấy từ kết quả deploy ở `packages/shared/deployments.json`.
  - *Lưu ý kỹ thuật nhỏ:* `apps/api/src/services/chain.ts` hiện đang khai báo một `REGISTRY_ABI` cục bộ bằng `parseAbi(...)` (khớp với `IRecordRegistry`, có ghi chú đồng bộ với `@hoso/shared` sau) thay vì import trực tiếp từ `@hoso/shared/abi`.

---

## 5. Lệnh kiểm tra nhanh phần việc của Thành

```powershell
# Kiểm tra ABI, HD wallet và type của @hoso/shared
pnpm --filter @hoso/shared build
pnpm --filter @hoso/shared typecheck
pnpm --filter @hoso/shared test

# Kiểm tra biên dịch, xuất ABI, type, toàn bộ test và coverage của @hoso/contracts
pnpm --filter @hoso/contracts compile
pnpm --filter @hoso/contracts export-abi
pnpm --filter @hoso/contracts typecheck
pnpm --filter @hoso/contracts test
pnpm --filter @hoso/contracts test:coverage
```

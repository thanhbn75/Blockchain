# Đối chiếu README và phần việc còn thiếu

Tài liệu này đối chiếu `docs/README.md`, `docs/README-DUNG.md`, `docs/README-MINH.md`, `docs/README-THANH.md` với trạng thái repo hiện tại trên nhánh `dev`.

## Trạng thái hiện tại

| Khu vực | Đã có trong repo | Còn thiếu hoặc cần xác nhận |
|---|---|---|
| `packages/crypto` | AES-256-GCM, HSV1, AAD=`docId`, SHA-256, AES wrap/unwrap, X25519 + HKDF + AES-GCM, backup PBKDF2/AES-GCM, test crypto | Chạy lại test trên trình duyệt đích và giữ script build nhất quán với workspace |
| Khóa người dùng | IndexedDB, private X25519 không exportable, public key EIP-712, backup/restore | Kiểm thử xóa dữ liệu trình duyệt rồi khôi phục trên môi trường thật |
| SIWE/wagmi | MetaMask, chain từ env, nonce/verify JWT, xử lý chain sai và đăng xuất | API phải chạy cùng chain/RPC với frontend |
| API Minh | Auth, users key, folders, documents, versions, content, keys, shares, verify, indexer, Bitcoin anchor | Chạy e2e với MySQL và contract local; xác nhận CORS/domain/chain config |
| Contract Thành | `RecordRegistry`, ABI chung, test, Ignition/deploy script, deployment local 31337 | Xác nhận địa chỉ sau mỗi lần deploy lại; Sepolia chưa deploy/verify |
| Tủ hồ sơ | Tạo folder, metadata 4 loại, upload ciphertext, hash, register transaction, tìm kiếm/phân trang, retry transaction | Kiểm thử end-to-end trạng thái PENDING → CONFIRMED |
| Tải/giải mã | `getVersion`, so hash ciphertext, lấy khóa bọc, unwrap và decrypt | Cần indexer xác nhận version trước khi API trả content |
| Chia sẻ file | Kiểm tra chữ ký public key, bọc DK, `POST /shares`, `grantAccess`, revoke file | Chạy E2E để xác nhận người nhận mở được nhiều version |
| Chia sẻ thư mục | API có route lưu/lấy FK, frontend wrap FK và gọi `grantFolderAccess`/`revokeFolderAccess` | Chạy E2E nhiều người dùng; backend kiểm tra quyền folder qua hồ sơ trong folder |
| Xoay epoch | API trả grantee còn hiệu lực; frontend tạo DK/DEK mới, mã hóa thành version mới, bọc cho người còn quyền | Chạy E2E sau khi indexer xử lý event và kiểm tra trường hợp từ chối giao dịch |
| Xác minh Bitcoin | API proof, frontend tính Merkle proof, gọi Mempool Signet, hiển thị tx/block time | Cần tx Signet thật và kiểm tra CORS/offline khi demo |
| Ví HD | `packages/shared/src/hd` sinh mnemonic demo, dẫn xuất Ethereum/Signet, ký/xác minh OwnershipClaim; tab web đã nối module | Chỉ dùng seed demo; kiểm tra thao tác trực tiếp trên trình duyệt |

## Kiểm tra runtime còn lại

1. Chạy API với cùng chain local:

```env
CHAIN_ID=31337
RPC_URL=http://127.0.0.1:8545
CONTRACT_ADDRESS=0x5FbDB2315678afecb367f032d93F642f64180aa3
CONTRACT_DEPLOY_BLOCK=1
CONFIRMATIONS=0
```

1. Chạy migration Prisma, MySQL và mở Swagger.
2. Xác nhận local deploy đang dùng địa chỉ/block trong `packages/shared/deployments.json`.
3. Chạy kịch bản end-to-end trên chain 31337:

```text
A đăng nhập → tạo folder → upload → registerDocument
→ chờ CONFIRMED → tải và giải mã
→ cấp B quyền VIEW có hạn → B giải mã
→ A revoke → B bị từ chối
→ sửa một byte ciphertext → hash mismatch
→ verify Merkle proof và OP_RETURN
```

4. Kiểm tra trang Ví HD trên trình duyệt; chỉ dùng seed demo.
5. Kiểm tra OP_RETURN Signet với tx thật sau khi có ví thử nghiệm đã nạp UTXO.
6. Không commit `.env`, private key, seed phrase hoặc `apps/api/data/`.

## Cấu hình cần thống nhất

`apps/web/.env.example` và `apps/api/.env.example` dùng local 31337, địa chỉ và block deploy trong `packages/shared/deployments.json`. Xem `docs/local-development.md` để chạy local và áp migration mở rộng `enc_public_key` lên `VARCHAR(128)`.

## Tiêu chí nghiệm thu cuối

- Network tab không có plaintext file.
- File sửa một byte bị phát hiện trước khi giải mã.
- Người không có quyền hoặc đã bị revoke nhận lỗi từ backend/contract.
- Version chỉ tải được sau khi indexer xác nhận.
- Backup khôi phục được khóa sau khi xóa IndexedDB.
- `cipherHash` trên contract khớp SHA-256 ciphertext.
- Merkle proof tính lại đúng root và OP_RETURN Signet khớp.
- Pull Request `dev → main` được review trước khi merge.

## Ghi chú repo hiện tại

Thư mục `apps/api/data/` có thể xuất hiện sau khi chạy API local. Đây là dữ liệu runtime, không phải source code và không đưa lên GitHub.

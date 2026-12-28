# Các phần còn thiếu và bàn giao

## 1. Tiến độ theo README-THANH

| Bước | Yêu cầu chính | Trạng thái | Bằng chứng trong repo | Phần còn thiếu hoặc giới hạn |
|---|---|---|---|---|
| 1 | Interface và ABI | Đã xong | `contracts/IRecordRegistry.sol`, `shared/src/abi.ts`, `recordRegistry.abi.json` | Không thấy thiếu trong các tệp đã kiểm tra |
| 2 | Cài đặt registry | Đã xong | `contracts/RecordRegistry.sol` | Không chạy lại test hợp đồng trong lượt này |
| 3 | Test và coverage | Một phần | `test/RecordRegistry.test.ts`, `IRecordRegistry.abi.test.ts`; có `coverage/lcov.info` và `coverage/html/index.html` trên máy | Coverage chưa nằm trong danh sách tệp Git theo dõi |
| 4 | Deploy và verify | Một phần | `ignition/modules/RecordRegistry.ts`, `scripts/deploy.ts`, `packages/contracts/README.md`, `step4.md`, `packages/shared/deployments.json` | Có bản ghi localhost 31337 và hướng dẫn local/Sepolia/Etherscan; chưa thấy bản ghi deploy Sepolia hoặc bằng chứng verify |
| 5 | Báo cáo gas | Đã xong | `docs/gas-report.md`, `packages/contracts/test/gasReport.ts` | `getRole`/`hasAccess` đo bằng owner, `grant*` ghi mới với `expiresAt = 0`, chưa tính deploy; tệp báo cáo và tệp đo đang untracked |
| 6 | Module HD minh họa | Một phần | `packages/shared/src/hd/index.ts`, export `./hd`, `test/hd.test.mjs` | Mới có kiểu, hằng số và test cấu hình |

Các đường dẫn `contracts/`, `test/`, `coverage/` ở ba dòng đầu thuộc `packages/contracts/`; `shared/src/` thuộc `packages/shared/src/` theo tên tệp tương ứng.

## 2. Phần còn thiếu của Bước 6

Theo `docs/reason.md`, chưa có phần sinh/kiểm tra mnemonic BIP-39 và chuyển seed, dẫn xuất Ethereum và Bitcoin Signet, ký và xác minh EIP-712. Kiểu/schema, kiểm thử và tài liệu mới hoàn thành phần dữ liệu thuần. Giới hạn hỗ trợ của công cụ ở lượt trước là lý do các hàm thực thi chưa được triển khai, chưa ghi nhận lỗi cấu hình gây ra việc này.

Chưa có test vector công khai cho BIP-39/BIP-84/Ethereum, kiểm thử địa chỉ xác định, ký/xác minh, thay một byte dữ liệu hoặc chữ ký, đổi domain, checksum sai, passphrase khác, index và bytes32 không hợp lệ. Test cấu hình không kiểm tra các trường hợp này.

## 3. Bàn giao và tích hợp

- Giai đoạn 1, ABI có tại `packages/shared/src/abi.ts` và `recordRegistry.abi.json`.
- Giai đoạn 2, địa chỉ local có trong `deployments.json`, hướng dẫn và script deploy có trong `packages/contracts/`.
- Giai đoạn 4, Dũng có thể import types/hằng số từ `@hoso/shared/hd`; các hàm ví còn thiếu.
- `packages/shared/src/metadata.ts` có danh sách trường cho MEDICAL, ACADEMIC, LEGAL, FINANCE và hàm kiểm tra trường bắt buộc; chưa thấy kiểm tra định dạng ngày/số trong hàm này.
- Nhóm chưa chốt `domain.name`/`domain.version` cho OwnershipClaim; chưa thấy đặc tả EIP-712 thứ hai cho chữ ký public key X25519 của `PUT /users/me/key` trong tài liệu đã đối chiếu.
- Cần thống nhất độ dài `enc_public_key` (`VARCHAR(64)` và tiền tố `0x`), encoding JSON của `wrapped_dek`/`wrapped_keys.payload`, chữ thường khi lưu địa chỉ ví, cấu trúc JSON Merkle `proof` và cách biểu diễn `cipherHash` đầu vào hàm băm.

## 4. Việc tiếp theo

**Thành**

- Hoàn thiện các hàm và test Bước 6 còn thiếu trên máy theo quy trình của nhóm.
- Deploy/verify công khai nếu nhóm yêu cầu và cho phép; hiện chỉ có bằng chứng local.

**PR với Minh và Dũng**

- Chốt domain, đặc tả chữ ký public key và các định dạng dữ liệu nêu trên.
- Rà bàn giao ABI, địa chỉ local, metadata và module demo trước khi tích hợp.

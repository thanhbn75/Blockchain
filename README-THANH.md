# THÀNH: Smart Contract (chương 4) và Ví HD (chương 3)

Đọc [README.md](README.md) trước. Bạn làm `packages/contracts`, `packages/shared` (ABI, type) và module ví HD.

## Cần hiểu trước
- **Smart contract** (hợp đồng thông minh): chương trình chạy trên blockchain.
- **EVM** (Ethereum Virtual Machine): máy ảo thực thi contract.
- **ACL** (Access Control List): danh sách quyền truy cập.
- **Gas:** phí tính theo lượng tính toán và lưu trữ.
- **Event** (sự kiện): log để ứng dụng ngoài chuỗi theo dõi.
- **HD Wallet** (ví phân cấp xác định): một seed sinh ra nhiều khóa theo đường dẫn.

EVM **không tự kiểm tra việc tải file**. Nó xác thực chữ ký của giao dịch (`msg.sender`); `hasAccess()` chỉ trả lời có quyền hay không, backend mới là nơi chặn.

## Cài đặt
```bash
cd packages/contracts
pnpm dlx hardhat --init     # chọn Hardhat 3, TypeScript, viem, node test runner
pnpm add @openzeppelin/contracts
pnpm hardhat test
```
Cấu hình `SEPOLIA_RPC_URL`, `SEPOLIA_PRIVATE_KEY` bằng configuration variables của Hardhat, không viết vào code. Ví deploy chỉ dùng cho thử nghiệm; xin Sepolia ETH từ faucet (vòi phát coin thử) sớm.

## Các bước (dán prompt vào AI)

Mở đầu mỗi phiên, gửi cho AI: README.md và file này.

**Bước 1. Interface** (giai đoạn 1)
> Đưa IRecordRegistry trong README vào contracts/, thêm custom error (lỗi tự định nghĩa): AlreadyExists, NotFound, NotOwner, NotAllowed, InvalidGrantee, InvalidRole, InvalidExpiry. Biên dịch và xuất ABI sang packages/shared.

✅ Minh và Dũng nhận ABI.

**Bước 2. Cài đặt contract**
> Viết RecordRegistry implements IRecordRegistry. Kiểm tra: ID chưa tồn tại và khác 0; chỉ chủ thư mục đăng ký hồ sơ vào đó; addVersion cần quyền EDIT; chỉ chủ sở hữu cấp/thu hồi; grantee khác 0 và khác chủ; role là VIEW hoặc EDIT; expiresAt = 0 hoặc ở tương lai. Quyền hiệu lực là mức cao hơn giữa quyền file và thư mục còn hạn. Không dùng vòng lặp trên mảng không giới hạn. Phát event cho mọi thay đổi. Giải thích từng hàm.

Gợi ý: dùng mapping (bảng ánh xạ), không cần `Ownable` vì không có quản trị viên toàn cục.

**Bước 3. Test**
> Viết test TypeScript bằng viem cho mọi hàm, gồm: người lạ cấp quyền bị revert (hoàn tác); hết hạn (tua thời gian); đã thu hồi; VIEW không addVersion được; quyền thư mục áp cho hồ sơ; thu hồi quyền file vẫn còn quyền thư mục; ID trùng; docId không tồn tại; kiểm tra event.

✅ Tất cả đạt, có báo cáo coverage (độ phủ test).

**Bước 4. Deploy (triển khai)**
> Viết module Hardhat Ignition cho RecordRegistry; hướng dẫn chạy local, deploy Sepolia, verify trên Etherscan; ghi địa chỉ, chainId, block deploy vào packages/shared/deployments.json.

✅ Contract xem được trên trình khám phá. Chain ID nằm trong cấu hình vì Sepolia sẽ được thay thế.

**Bước 5. Gas**
> Đo gas từng hàm, lập bảng cho báo cáo và giải thích hàm nào tốn nhất, vì sao.

**Bước 6. Ví HD**
> Viết module TypeScript trong packages/shared/hd: sinh mnemonic (cụm từ khôi phục) BIP-39; dẫn xuất khóa Ethereum theo m/44'/60'/0'/0/i và khóa Bitcoin Signet theo m/84'/1'/0'/0/i; hiển thị địa chỉ; ký và xác minh EIP-712 OwnershipClaim { docId, cipherHash } với domain có chainId và địa chỉ contract. Có test với test vector chuẩn. Không lưu, không log seed.

✅ Cùng seed cho cùng địa chỉ; đổi 1 byte thì xác minh sai.

Ứng dụng chính dùng MetaMask (bản thân là ví HD). Module này để **minh họa** chương 3, tuyệt đối không nhập seed thật.

## Bàn giao
- Cuối giai đoạn 1: ABI.
- Giai đoạn 2: địa chỉ local và script deploy cho Minh, Dũng.
- Giai đoạn 4: hàm HD cho Dũng làm trang demo.

## Câu hỏi vấn đáp / phỏng vấn

1. **`view` khác hàm ghi thế nào?** `view` chỉ đọc; gọi từ ngoài chuỗi không tốn phí. Hàm ghi cần giao dịch và gas.
2. **Mapping và array?** Mapping tra cứu trực tiếp, không duyệt được; array duyệt được nhưng gas tăng theo độ dài.
3. **Vì sao không dùng `tx.origin` để phân quyền?** Contract trung gian độc hại có thể lợi dụng; dùng `msg.sender`.
4. **Reentrancy (tấn công gọi lại) có xảy ra không?** Contract này không gọi ra ngoài và không giữ tiền nên không có đường tấn công đó.
5. **Kiểm tra hết hạn bằng gì?** `block.timestamp`; lệch vài giây không đáng kể với hạn chia sẻ.
6. **Dữ liệu `private` có bí mật không?** Không, ai cũng đọc được từ node.
7. **Sửa lỗi contract đã deploy?** Code không sửa được; deploy bản mới hoặc dùng proxy (hợp đồng ủy quyền), đổi lại phải tin người nâng cấp.
8. **Thu hồi quyền có xóa lịch sử không?** Không, event cấp quyền vẫn còn mãi.
9. **BIP-32, 39, 44 là gì?** 32: cây khóa; 39: cụm từ khôi phục; 44: quy ước đường dẫn.
10. **Lộ seed thì sao?** Mất mọi khóa dẫn xuất từ nó; phải chuyển sang seed mới.

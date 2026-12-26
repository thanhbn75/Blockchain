# DŨNG: Frontend và mã hóa phía client (chương 1, 2)

Đọc [README.md](README.md) trước, nhất là mục **Mô hình khóa**. Bạn làm `apps/web` và `packages/crypto`.

## Cần hiểu trước
- **AES-256-GCM:** mã hóa đối xứng, phát hiện được dữ liệu bị sửa.
- **SHA-256:** hàm băm, tạo "dấu vân tay" 32 byte; không giải ngược được.
- **X25519:** hai bên tạo ra bí mật chung từ khóa của nhau.
- **IV** (vector khởi tạo): giá trị không được lặp lại với cùng một khóa.
- **DApp** (ứng dụng phi tập trung): giao diện tương tác với smart contract.

## Cài đặt
```bash
pnpm create vite apps/web --template react-ts
cd apps/web && pnpm add wagmi viem @tanstack/react-query react-router
```
`.env`: `VITE_API_URL`, `VITE_CHAIN_ID`, `VITE_CONTRACT_ADDRESS` (đều công khai, không đặt bí mật ở đây).

## Các bước (dán prompt vào AI)

Mở đầu mỗi phiên, gửi cho AI: README.md và file này.

**Bước 1. Thư viện mã hóa** (làm trước giao diện)
> Viết packages/crypto bằng Web Crypto API: tạo FK, DK, DEK; wrap/unwrap khóa bằng AES-256-GCM; wrap cho người nhận bằng X25519 khóa tạm + HKDF-SHA256 + AES-256-GCM; mã hóa/giải mã file đúng định dạng "HSV1" + IV + bản mã, AAD = docId; sha256. Viết test: giải mã đúng; sai khóa, sai docId, sửa 1 byte đều thất bại. Không tự viết thuật toán mật mã.

✅ Test đạt trên trình duyệt đích.

**Bước 2. Khóa người dùng**
> Tạo cặp khóa X25519 khi đăng nhập lần đầu; ký public key bằng EIP-712 và gửi PUT /users/me/key; cho tải file sao lưu private key đã mã hóa bằng mật khẩu (PBKDF2-SHA256 ít nhất 600.000 vòng + AES-GCM) và khôi phục. Lưu trên máy (IndexedDB) ở dạng CryptoKey không xuất được. Không gửi private key lên server.

✅ Xóa dữ liệu trình duyệt rồi khôi phục vẫn mở được hồ sơ cũ.

**Bước 3. Ví và đăng nhập**
> Dùng wagmi kết nối MetaMask, kiểm tra đúng chain, đăng nhập SIWE, xử lý khi đổi tài khoản (đăng xuất, xóa khóa trong bộ nhớ).

**Bước 4. Tủ hồ sơ** (dùng API mock trước)
> Làm trang thư mục (registerFolder), danh sách có tìm kiếm và phân trang, form metadata theo 4 loại dùng schema trong packages/shared. Upload: mã hóa → băm → POST /documents → gọi registerDocument → hiển thị Đang chờ / Đã xác nhận. Người dùng từ chối ký thì cho thử lại giao dịch, không upload lại.

✅ Tab Network không thấy nội dung gốc.

**Bước 5. Tải và giải mã**
> Lấy file và khóa, đọc cipherHash từ contract qua getVersion, so với SHA-256 của file tải về; khớp mới giải mã. Xem trước hoặc tải xuống.

✅ Sửa file trên server thì giao diện báo bị thay đổi.

**Bước 6. Chia sẻ và thu hồi**
> Màn hình nhập địa chỉ, chọn file hoặc thư mục, quyền VIEW/EDIT, thời hạn. Lấy public key người nhận và xác minh chữ ký trước khi wrap; POST /shares rồi gọi grantAccess hoặc grantFolderAccess. Thu hồi: revoke, tạo khóa đời mới cho phiên bản sau, chia lại cho người còn quyền. Cảnh báo: dữ liệu đã tải không lấy lại được; quyền thư mục vẫn còn nếu chỉ thu hồi quyền file.

✅ B giải mã được khi có quyền, bị từ chối sau khi thu hồi.

**Bước 7. Xác minh và ví HD**
> Trang xác minh: chọn file đã mã hóa, tính SHA-256, gọi /verify, tự tính lại Merkle proof trong trình duyệt, đối chiếu OP_RETURN qua trình khám phá Signet, hiện thời gian khối. Trang demo ví HD dùng module của Thành, cảnh báo không nhập seed thật.

## Bàn giao
- Cuối giai đoạn 1: định dạng file và khóa (cho Minh lưu đúng).
- Nhận: Swagger từ Minh; ABI và địa chỉ contract từ Thành.

## Câu hỏi vấn đáp / phỏng vấn

1. **Mã hóa và băm khác gì?** Mã hóa giải lại được bằng khóa; băm là một chiều.
2. **Đối xứng và bất đối xứng?** Đối xứng dùng một khóa, nhanh. Bất đối xứng dùng cặp khóa, tiện trao khóa.
3. **Vì sao kết hợp cả hai?** File mã hóa bằng AES; khóa AES được chia sẻ qua X25519.
4. **Vì sao nhiều tầng khóa?** Chia sẻ thư mục hay file mà không phải mã hóa lại nội dung.
5. **Lặp IV trong GCM thì sao?** Phá vỡ cả tính bí mật lẫn khả năng phát hiện sửa đổi.
6. **Vì sao băm bản mã?** Server và người kiểm tra xác minh được mà không cần nội dung gốc.
7. **Vì sao phải ký public key?** Chống server tráo khóa, tức tấn công xen giữa (man-in-the-middle).
8. **XSS (chèn mã script) nguy hiểm gì ở đây?** Mã độc dùng được khóa và đọc nội dung đã giải mã; cần CSP (chính sách bảo mật nội dung), không chèn HTML thô.
9. **Mất khóa và file sao lưu?** Không khôi phục được từ server. Đây là đánh đổi của thiết kế.
10. **Ví ký giao dịch, sao không dùng luôn để mã hóa?** Khóa ví dùng để ký; MetaMask đã ngừng khuyến nghị các hàm mã hóa cũ, nên tách khóa riêng.

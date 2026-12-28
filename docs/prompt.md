# Prompt cho phần bàn giao còn thiếu

Các prompt dưới đây dành cho công việc tài liệu và kiểm kê. Đọc `docs/README-THANH.md`, `docs/missing.md` và kiểm tra repo hiện tại trước khi cập nhật trạng thái.

## 1. Rà soát tài liệu và bằng chứng

> Đối chiếu Bước 1–6 trong `docs/README-THANH.md` với các tệp thực tế. Cập nhật `docs/missing.md` bằng đường dẫn bằng chứng, kết quả đã xác nhận và phần chưa kiểm tra. Phân biệt tệp trên máy với tệp được Git theo dõi. Không chạy lại phép đo gas.

## 2. Bàn giao cho Dũng và Minh

> Viết ghi chú bàn giao ngắn cho ABI, thông tin triển khai local và export `@hoso/shared/hd` hiện có. Ghi rõ các hàm HD chưa triển khai. Chỉ sử dụng dữ liệu có trong repo, không kết nối mạng blockchain.

## 3. Metadata

> Rà soát tài liệu metadata cho MEDICAL, ACADEMIC, LEGAL, FINANCE và đối chiếu với `packages/shared/src/metadata.ts`. Ghi rõ trường bắt buộc và giới hạn kiểm tra hiện tại. Liệt kê các quyết định về định dạng ngày và số còn cần nhóm thống nhất.

## 4. Các quyết định tích hợp

> Lập danh sách câu hỏi cho Minh và Dũng về domain name/version, đặc tả dữ liệu public key, độ dài `enc_public_key`, encoding của `wrapped_dek` và `wrapped_keys.payload`, chữ thường địa chỉ ví, cấu trúc Merkle proof và biểu diễn `cipherHash`. Không tự chốt giá trị khi tài liệu chưa thống nhất.

## 5. Danh mục còn tồn đọng

> Cập nhật danh mục Bước 6 trong `docs/missing.md` theo bằng chứng hiện tại. Ghi nhận phần thực thi ví HD và bộ test vector còn thiếu ở mức tổng quan. Giữ nguyên mã nguồn và phân biệt test cấu hình đã chạy với các test chưa có.

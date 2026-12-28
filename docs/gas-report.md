# Báo cáo gas — RecordRegistry

## Môi trường và tái lập

Số liệu do nhóm cung cấp từ phép đo cục bộ bằng Hardhat. Chạy tại `packages/contracts` với `pnpm hardhat test test/gasReport.ts`. Báo cáo này sử dụng kết quả đã đo, không chạy lại phép đo. Phiên bản môi trường và cấu hình chi tiết chưa được cung cấp.

## Kết quả

Chênh lệch là gas đo được trừ 21.000. Với hàm view, đây chỉ là mốc so sánh số học, không phải phí giao dịch off-chain.

| Hàm | Loại | Gas | Vượt 21.000 | Thao tác chính |
|---|---|---:|---:|---|
| `registerFolder` | Write (tx) | 46.102 | 25.102 | Ghi chủ thư mục, phát `FolderRegistered` |
| `registerDocument` | Write (tx) | 118.078 | 97.078 | Ghi hồ sơ và phiên bản 1, phát `DocumentRegistered` |
| `addVersion` | Write (tx) | 76.272 | 55.272 | Tăng bộ đếm, ghi phiên bản, phát `VersionAdded` |
| `grantAccess` | Write (tx) | 50.993 | 29.993 | Ghi quyền hồ sơ, phát `AccessGranted` |
| `grantFolderAccess` | Write (tx) | 51.045 | 30.045 | Ghi quyền thư mục, phát `FolderAccessGranted` |
| `revokeAccess` | Write (tx) | 27.343 | 6.343 | Xóa quyền hồ sơ, phát `AccessRevoked` |
| `revokeFolderAccess` | Write (tx) | 27.285 | 6.285 | Xóa quyền thư mục, phát `FolderAccessRevoked` |
| `getRole` | View (estimateGas) | 25.324 | 4.324 | Đọc vai trò hiệu lực |
| `hasAccess` | View (estimateGas) | 25.635 | 4.635 | So sánh vai trò với mức yêu cầu |
| `getVersion` | View (estimateGas) | 29.965 | 8.965 | Kiểm tra hồ sơ, đọc phiên bản |

Tổng 7 giao dịch ghi là **397.118 gas**.

## Đối chiếu với hợp đồng

`registerDocument` tốn nhất trong phép đo. Hàm đọc `_documents[docId].owner` để kiểm tra trùng và `_folders[folderId].owner` để đối chiếu chủ thư mục. `Document` có `owner` (20 byte) và `versionCount` (4 byte) cùng một slot, `folderId` (32 byte) ở slot thứ hai. `Version` có `cipherHash` (32 byte) ở một slot, `author` (20 byte) và `createdAt` (8 byte) cùng slot kế tiếp. Như vậy ghi hồ sơ và phiên bản đầu chạm 4 slot dữ liệu mới, tương ứng ít nhất 4 lần ghi slot bằng SSTORE ở mức thao tác dữ liệu. Các kiểm tra cần đọc storage bằng SLOAD và hàm còn phát `DocumentRegistered` với các trường được khai báo trong interface.

`Permission` gồm `role` và `expiresAt` (8 byte), nằm trong một slot. Hai hàm grant đọc chủ sở hữu rồi ghi một slot quyền trong `_docPermissions` hoặc `_folderPermissions` và phát event tương ứng. Hai hàm revoke cũng đọc chủ sở hữu, xóa slot quyền và phát event thu hồi. Với quyền đã tồn tại và slot được xóa về 0, EIP-3529 quy định hoàn gas khi đủ điều kiện, với mức hoàn tối đa 20% gas đã dùng của giao dịch. Số đo thấp hơn của revoke phù hợp với việc xóa quyền, nhưng bảng không tách riêng khoản hoàn gas.

`getRole` có thể trả về EDIT ngay khi người dùng là chủ hồ sơ, nếu không có thể đọc thêm quyền hồ sơ và thư mục. `hasAccess` dùng `_getRole` để so sánh mức quyền. `getVersion` đọc hồ sơ để kiểm tra số phiên bản rồi đọc `_versions[docId][version]`. Gọi view bằng `eth_call` off-chain không mất phí; `estimateGas` vẫn ước lượng gas thực thi. Nếu gọi trong giao dịch on-chain, phần đọc vẫn tiêu thụ gas.

Số SLOAD/SSTORE ở cấp opcode có thể khác số slot vì cách trình biên dịch sinh mã, đọc lặp và nhánh thực thi. Không có trace opcode trong số liệu được cung cấp, nên không khẳng định số opcode thực tế.

## Giới hạn phép đo

- `getRole` và `hasAccess` được đo bằng `owner`, đi theo nhánh trả về sớm.
- `grant*` mới đo trường hợp ghi mới với `expiresAt = 0`.
- Chưa bao gồm chi phí deploy contract.

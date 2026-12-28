# Dữ liệu minh họa HD

`packages/shared/hd` trong tài liệu tương ứng với `packages/shared/src/hd/` trong mã nguồn. Import qua subpath `@hoso/shared/hd`.

```ts
import {
  ETHEREUM_BASE_PATH,
  DEFAULT_OWNERSHIP_CLAIM_DOMAIN_NAME,
  OWNERSHIP_CLAIM_TYPES,
} from "@hoso/shared/hd";
import type { OwnershipClaim, OwnershipClaimDomain } from "@hoso/shared/hd";
```

Tên và phiên bản domain là mặc định tạm thời, chờ nhóm thống nhất trong `docs/README.md`. Khi tích hợp demo, tra `chainId` và `verifyingContract` (trường `address`) theo mạng trong `packages/shared/deployments.json`.

Module hiện chỉ xuất kiểu và hằng số. Xem `docs/missing.md` về các hàm chưa triển khai.

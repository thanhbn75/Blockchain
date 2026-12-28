/**
 * Kiểu dữ liệu minh họa cho demo. `name` và `version` chỉ là mặc định tạm thời,
 * chờ nhóm chốt trong docs/README.md. Các hàm thực thi sẽ được bổ sung thủ công sau.
 */

/** Đường dẫn cơ sở Ethereum; nối chỉ số địa chỉ ở cuối khi minh họa. */
export const ETHEREUM_BASE_PATH = "m/44'/60'/0'/0";
/** Đường dẫn cơ sở Bitcoin Signet. */
export const BITCOIN_SIGNET_BASE_PATH = "m/84'/1'/0'/0";
/** Tên domain tạm thời cho ví dụ OwnershipClaim. */
export const DEFAULT_OWNERSHIP_CLAIM_DOMAIN_NAME = "RecordRegistry";
/** Phiên bản domain tạm thời cho ví dụ OwnershipClaim. */
export const DEFAULT_OWNERSHIP_CLAIM_DOMAIN_VERSION = "1";
/** Mô tả cấu trúc dữ liệu OwnershipClaim. */
export const OWNERSHIP_CLAIM_TYPES = {
  OwnershipClaim: [
    { name: "docId", type: "bytes32" },
    { name: "cipherHash", type: "bytes32" },
  ],
} as const;

/** Số từ dự kiến trong cụm từ BIP-39. */
export type MnemonicWordCount = 12 | 24;
/** Địa chỉ và chỉ số dùng trong màn hình minh họa. */
export interface DerivedAddress {
  index: number;
  address: string;
}
/** Địa chỉ Ethereum dạng hex có tiền tố 0x. */
export interface DerivedEthereumAddress extends DerivedAddress {
  address: `0x${string}`;
}
/** Dữ liệu mô tả hồ sơ, tương ứng hai trường bytes32 trong ABI. */
export interface OwnershipClaim {
  docId: `0x${string}`;
  cipherHash: `0x${string}`;
}
/** Thông tin domain của OwnershipClaim. */
export interface OwnershipClaimDomain {
  name: string;
  version: string;
  chainId: number;
  verifyingContract: `0x${string}`;
}
/** Kiểu kết quả dự kiến cho phần xác minh sẽ được bổ sung. */
export interface VerifyOwnershipClaimResult {
  valid: boolean;
  signer: `0x${string}` | null;
}

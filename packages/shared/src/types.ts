/** Chuỗi hex 32 byte có tiền tố 0x (folderId, docId, cipherHash). */
export type Bytes32Hex = `0x${string}`;

/** Địa chỉ ví EVM dạng chuỗi hex có tiền tố 0x. */
export type AddressHex = `0x${string}`;

/** Vai trò truy cập tương ứng enum `Role` trong `IRecordRegistry`. */
export const RECORD_ROLES = {
  NONE: 0,
  VIEW: 1,
  EDIT: 2,
} as const;

export type RecordRoleName = keyof typeof RECORD_ROLES;
export type RecordRole = (typeof RECORD_ROLES)[RecordRoleName];

/** Danh sách custom error được định nghĩa trong `IRecordRegistry`. */
export const RECORD_REGISTRY_ERRORS = [
  "AlreadyExists",
  "NotFound",
  "NotOwner",
  "NotAllowed",
  "InvalidGrantee",
  "InvalidRole",
  "InvalidExpiry",
] as const;

export type RecordRegistryErrorName = (typeof RECORD_REGISTRY_ERRORS)[number];

/** Trạng thái đồng bộ phiên bản hồ sơ trên backend. */
export const VERSION_STATUSES = ["PENDING", "CONFIRMED"] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];

/** Kích thước tệp tải lên tối đa theo quy ước chung (10 MB). */
export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

/** Khóa đối xứng đã bọc bằng AES-256-GCM (lưu dạng chuỗi hex hoặc base64 trên API/DB). */
export interface WrappedKeyPayload {
  iv: string;
  ciphertext: string;
}

/** Khóa đã bọc cho người nhận qua X25519 + HKDF-SHA256 + AES-256-GCM. */
export interface RecipientWrappedKeyPayload extends WrappedKeyPayload {
  ephemeralPublicKey: string;
}

/** Dữ liệu trả về từ `IRecordRegistry.getVersion(docId, version)`. */
export interface OnChainVersion {
  cipherHash: Bytes32Hex;
  author: AddressHex;
  createdAt: bigint;
}

/** Thông tin triển khai contract dùng chung cho backend và frontend. */
export interface ContractDeployment {
  contractName: "RecordRegistry";
  address: AddressHex;
  chainId: number;
  deployBlock: number;
  network?: string;
  txHash?: Bytes32Hex;
  deployedAt?: string;
}

export type DeploymentMap = Record<string, ContractDeployment>;

# Demo ví HD

Module dùng `viem/accounts` (BIP-39/BIP-32/Ethereum) và `bitcoinjs-lib` cùng `tiny-secp256k1` để tạo địa chỉ native SegWit cho Bitcoin Signet. Signet dùng tham số địa chỉ testnet; đường dẫn là:

- Ethereum: `m/44'/60'/0'/0/i`
- Bitcoin Signet: `m/84'/1'/0'/0/i`

`generateDemoMnemonic()` chỉ sinh seed demo. Các hàm không ghi seed ra storage hay log. `signOwnershipClaim()` và `verifyOwnershipClaim()` dùng EIP-712 với domain `{ name, version, chainId, verifyingContract }`; domain mặc định hiện là `RecordRegistry`, phiên bản `1`.

```ts
import {
  deriveDemoAddresses,
  generateDemoMnemonic,
  signOwnershipClaim,
  verifyOwnershipClaim,
} from "@hoso/shared/hd";

const mnemonic = generateDemoMnemonic(12);
const addresses = deriveDemoAddresses(mnemonic, 3);
```

Chỉ dùng dữ liệu giả trong tab demo. Tuyệt đối không nhập seed thật.

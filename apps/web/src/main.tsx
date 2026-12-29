import "./polyfills";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  WagmiProvider,
  createConfig,
  http,
  useAccount,
  useConnect,
  useDisconnect,
  useSignMessage,
  useSignTypedData,
  useSwitchChain,
  useWalletClient,
  usePublicClient,
} from "wagmi";
import { defineChain, parseAbiItem, verifyTypedData } from "viem";
import { injected } from "wagmi/connectors";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  api,
  apiBytes,
  clearSession,
  getActiveRecipients,
  getDocumentKeys,
  getFolderKeys,
  saveOwnerFolderKey,
  saveWrappedShare,
  setSession,
  type DocumentKeyBundle,
} from "./api";
import { exportBackupFile, loadIdentity, restoreBackupFile, saveIdentity, type Identity } from "./key-store";
import {
  createDocumentKey,
  createFileKey,
  createFolderKey,
  createX25519KeyPair,
  decryptFile,
  encryptFile,
  sha256,
  unwrapKey,
  unwrapKeyForRecipient,
  wrapKey,
  wrapKeyForRecipient,
} from "@hoso/crypto";
import { metadataFields, recordTypes, validateMetadata, type Metadata, type RecordType } from "@hoso/shared/metadata";
import { recordRegistryAbi } from "@hoso/shared/abi";
import deployments from "@hoso/shared/deployments.json";
import {
  DEFAULT_OWNERSHIP_CLAIM_DOMAIN_NAME,
  DEFAULT_OWNERSHIP_CLAIM_DOMAIN_VERSION,
  deriveDemoAddresses,
  generateDemoMnemonic,
  signOwnershipClaim,
  verifyOwnershipClaim,
  type OwnershipClaim,
} from "@hoso/shared/hd";
import "./style.css";

const chainId = Number(import.meta.env.VITE_CHAIN_ID || 31337);
const chain = defineChain({
  id: chainId,
  name: chainId === 31337 ? "Localhost 31337" : `Chain ${chainId}`,
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [import.meta.env.VITE_RPC_URL || "http://127.0.0.1:8545"] } },
});
const config = createConfig({ chains: [chain], connectors: [injected()], transports: { [chain.id]: http() } });
const contractAddress = (import.meta.env.VITE_CONTRACT_ADDRESS || (deployments as any)[String(chainId)]?.address) as `0x${string}`;
const folderRegisteredEvent = parseAbiItem("event FolderRegistered(bytes32 indexed folderId, address indexed owner)");
const queryClient = new QueryClient();
type Folder = { id: string; name: string; type: RecordType };
type Item = { id: string; folderId: string; metadata: Metadata; versions: { versionNo: number | null; cipherHash: string; keyEpoch: number; status: string }[] };
type Wrapped = { iv: string; ciphertext: string; ephemeralPublicKey?: string };
type PendingTx =
  | { kind: "REGISTER_FOLDER"; folderId: string }
  | { kind: "REGISTER_DOCUMENT"; folderId: string; docId: string; hash: `0x${string}`; needsFolder: boolean }
  | { kind: "ADD_VERSION"; docId: string; hash: `0x${string}` };

const hex = (v: Uint8Array) => `0x${Array.from(v, (x) => x.toString(16).padStart(2, "0")).join("")}` as `0x${string}`;
const unhex = (v: string) => Uint8Array.from(v.replace(/^0x/, "").match(/../g) || [], (x) => Number.parseInt(x, 16));
const id = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const json = (v: unknown) => JSON.stringify(v);
const isRejected = (e: unknown) => /user rejected|user denied|4001/i.test(String(e));
const toPayload = (wrapped: { iv: Uint8Array; ciphertext: Uint8Array; ephemeralPublicKey?: Uint8Array }): Wrapped => ({
  iv: hex(wrapped.iv),
  ciphertext: hex(wrapped.ciphertext),
  ...(wrapped.ephemeralPublicKey ? { ephemeralPublicKey: hex(wrapped.ephemeralPublicKey) } : {}),
});
const fromPayload = (wrapped: Record<string, string>): Wrapped => ({
  iv: wrapped.iv,
  ciphertext: wrapped.ciphertext,
  ...(wrapped.ephemeralPublicKey ? { ephemeralPublicKey: wrapped.ephemeralPublicKey } : {}),
});
const asRecipientWrap = (wrapped: Wrapped) => {
  if (!wrapped.ephemeralPublicKey) throw new Error("Khóa bọc không có ephemeral public key.");
  return { iv: unhex(wrapped.iv), ciphertext: unhex(wrapped.ciphertext), ephemeralPublicKey: unhex(wrapped.ephemeralPublicKey) };
};
const asAesWrap = (wrapped: Wrapped) => ({ iv: unhex(wrapped.iv), ciphertext: unhex(wrapped.ciphertext) });
const download = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

function App() {
  const account = useAccount();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  const { signMessageAsync } = useSignMessage();
  const { signTypedDataAsync } = useSignTypedData();
  const { data: wallet } = useWalletClient();
  const publicClient = usePublicClient({ chainId });

  const [jwt, setJwt] = useState(sessionStorage.getItem("hoso.jwt"));
  const [identity, setIdentity] = useState<Identity>();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [folderName, setFolderName] = useState("");
  const [folderType, setFolderType] = useState<RecordType>("LEGAL");
  const [type, setType] = useState<RecordType>("LEGAL");
  const [uploadFolderId, setUploadFolderId] = useState("");
  const [meta, setMeta] = useState<Metadata>({});
  const [file, setFile] = useState<File>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingTx, setPendingTx] = useState<PendingTx>();
  const [recipient, setRecipient] = useState("");
  const [target, setTarget] = useState("");
  const [targetType, setTargetType] = useState<"DOCUMENT" | "FOLDER">("DOCUMENT");
  const [role, setRole] = useState<1 | 2>(1);
  const [expiry, setExpiry] = useState("");
  const [verifyFile, setVerifyFile] = useState<File>();
  const [verifyResult, setVerifyResult] = useState("");
  const [verifyLink, setVerifyLink] = useState("");
  const [tab, setTab] = useState("vault");
  const [hdMnemonic, setHdMnemonic] = useState("");
  const [hdAddresses, setHdAddresses] = useState<{ ethereum: { index: number; address: string; path: string }[]; bitcoinSignet: { index: number; address: string; path: string }[] }>();
  const [claimDocId, setClaimDocId] = useState(`0x${"00".repeat(32)}` as `0x${string}`);
  const [claimCipherHash, setClaimCipherHash] = useState(`0x${"00".repeat(32)}` as `0x${string}`);
  const [claimSignature, setClaimSignature] = useState<`0x${string}`>();
  const [claimCheck, setClaimCheck] = useState("");
  const uploadFolders = folders.filter((folder) => folder.type === type);
  const selectedUploadFolderId = uploadFolders.some((folder) => folder.id === uploadFolderId)
    ? uploadFolderId
    : (uploadFolders[0]?.id ?? "");

  useEffect(() => {
    const changed = () => {
      clearSession();
      setJwt(null);
      setIdentity(undefined);
      setItems([]);
      setFolders([]);
      setHdMnemonic("");
      setHdAddresses(undefined);
      setClaimSignature(undefined);
    };
    window.addEventListener("hoso:account-change", changed);
    return () => window.removeEventListener("hoso:account-change", changed);
  }, []);

  useEffect(() => {
    if (account.status === "connected" && account.chainId !== chainId) {
      clearSession();
      setJwt(null);
      setIdentity(undefined);
    }
  }, [account.address, account.chainId, account.status]);

  useEffect(() => {
    if (!jwt || !account.address) return;
    void (async () => {
      try {
        setIdentity(await loadIdentity(account.address!));
        await refresh();
      } catch (error) {
        setNotice(String(error));
      }
    })();
  }, [jwt, account.address]);

  useEffect(() => {
    if (jwt) void refresh();
  }, [q, page]);

  async function refresh() {
    const [folderRows, documentRows] = await Promise.all([
      api<Folder[]>("/folders"),
      api<{ items: Item[]; total: number }>(`/documents?q=${encodeURIComponent(q)}&page=${page}&limit=10`),
    ]);
    setFolders(folderRows);
    setItems(documentRows.items);
    setTotal(documentRows.total);
  }

  async function sendContract(functionName: string, args: readonly unknown[]) {
    if (!wallet || !publicClient) throw new Error("Kết nối ví và RPC trước khi gửi giao dịch.");
    const request = {
      address: contractAddress,
      abi: recordRegistryAbi,
      functionName: functionName as any,
      args: args as any,
      account: wallet.account.address,
    };
    // Simulate first so contract reverts surface before MetaMask asks for gas.
    const simulation = await publicClient.simulateContract(request as any);
    const hardhatGasCap = 16_777_216n;
    const maxGasLimit = hardhatGasCap - 1n;
    let estimatedGas: bigint;
    try {
      estimatedGas = await publicClient.estimateContractGas(request as any);
    } catch {
      // The registry writes are small mapping updates; simulation has already succeeded.
      estimatedGas = 500_000n;
    }
    if (estimatedGas >= hardhatGasCap) throw new Error(`Ước tính gas ${estimatedGas} vượt cap Hardhat ${hardhatGasCap}. Giao dịch chưa được gửi.`);
    const paddedGas = estimatedGas + estimatedGas / 4n + 50_000n;
    const gas = paddedGas > maxGasLimit ? maxGasLimit : paddedGas;
    const hash = await wallet.writeContract({ ...simulation.request, gas } as any);
    await publicClient.waitForTransactionReceipt({ hash });
    return hash;
  }

  async function login() {
    if (!account.address) return;
    if (account.chainId !== chainId) {
      await switchChain({ chainId });
      return;
    }
    setBusy(true);
    try {
      const { nonce } = await api<{ nonce: string }>(`/auth/nonce?address=${account.address}`);
      const domain = window.location.host;
      const uri = window.location.origin;
      const message = `${domain} wants you to sign in with your Ethereum account:\n${account.address}\n\nSign in to HoSo.\n\nURI: ${uri}\nVersion: 1\nChain ID: ${chainId}\nNonce: ${nonce}\nIssued At: ${new Date().toISOString()}`;
      const signature = await signMessageAsync({ message });
      const result = await api<{ accessToken: string }>("/auth/verify", { method: "POST", body: json({ message, signature }) });
      setSession(result.accessToken);
      setJwt(result.accessToken);
      let keys = await loadIdentity(account.address);
      if (!keys) {
        const password = prompt("Tạo mật khẩu để mã hóa file backup khóa X25519");
        if (!password) throw new Error("Cần tạo backup có mật khẩu trước khi lưu khóa không xuất được.");
        const pair = await createX25519KeyPair(true);
        keys = await saveIdentity(account.address, pair, password);
        download(await exportBackupFile(account.address), "hoso-x25519-backup.json");
      }
      setIdentity(keys);
      const publicKey = hex(keys.publicRaw);
      const signatureKey = await signTypedDataAsync({
        domain: { name: "HoSo Encryption Key", version: "1", chainId },
        types: { EncryptionPublicKey: [{ name: "publicKey", type: "bytes32" }] },
        primaryType: "EncryptionPublicKey",
        message: { publicKey },
      });
      await api("/users/me/key", { method: "PUT", body: json({ publicKey, signature: signatureKey }) });
      setNotice("Đăng nhập SIWE thành công.");
    } catch (error) {
      setNotice(isRejected(error) ? "Bạn đã từ chối ký. Có thể thử lại." : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function saveOwnerFolderKeyRecord(folderId: string, folderKey: CryptoKey, keyEpoch: number) {
    if (!identity) throw new Error("Chưa có khóa X25519 của tài khoản.");
    const wrapped = await wrapKeyForRecipient(identity.publicKey, folderKey);
    await saveOwnerFolderKey(folderId, keyEpoch, toPayload(wrapped));
  }

  async function loadFolderKey(folderId: string): Promise<{ key: CryptoKey; keyEpoch: number }> {
    if (!identity) throw new Error("Chưa có khóa X25519 của tài khoản.");
    const result = await getFolderKeys(folderId);
    if (!result.current) throw new Error("Chưa tìm thấy FK đã bọc cho tài khoản này.");
    const key = await unwrapKeyForRecipient(identity.privateKey, identity.publicKey, asRecipientWrap(fromPayload(result.current.payload)));
    return { key, keyEpoch: result.current.keyEpoch };
  }

  async function ensureOwnerFolderKey(folderId: string): Promise<{ key: CryptoKey; keyEpoch: number }> {
    try {
      return await loadFolderKey(folderId);
    } catch (error) {
      if (!String(error).includes("Chưa tìm thấy FK")) throw error;
      const key = await createFolderKey(true);
      await saveOwnerFolderKeyRecord(folderId, key, 1);
      return { key, keyEpoch: 1 };
    }
  }

  async function isFolderRegistered(folderId: string): Promise<boolean> {
    if (!publicClient) throw new Error("Không kết nối được RPC để kiểm tra thư mục on-chain.");
    const deployBlock = BigInt((deployments as any)[String(chainId)]?.deployBlock ?? 0);
    const logs = await publicClient.getLogs({
      address: contractAddress,
      event: folderRegisteredEvent,
      args: { folderId: folderId as `0x${string}` },
      fromBlock: deployBlock,
      toBlock: "latest",
    });
    return logs.length > 0;
  }

  async function createFolder() {
    if (!folderName.trim() || !identity) return;
    setBusy(true);
    const folderId = id();
    try {
      await api("/folders", { method: "POST", body: json({ id: folderId, name: folderName, type: folderType }) });
      const folderKey = await createFolderKey(true);
      await saveOwnerFolderKeyRecord(folderId, folderKey, 1);
      setPendingTx({ kind: "REGISTER_FOLDER", folderId });
      await sendContract("registerFolder", [folderId]);
      setPendingTx(undefined);
      setFolderName("");
      await refresh();
      setNotice("Đã tạo thư mục, lưu FK đã bọc và đăng ký on-chain.");
    } catch (error) {
      setNotice(isRejected(error) ? "Thư mục đã lưu trên API; bấm Thử lại giao dịch để đăng ký on-chain." : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function upload(event: React.FormEvent) {
    event.preventDefault();
    if (!file || !identity) return setNotice("Cần đăng nhập và chọn file.");
    const destinationFolder = uploadFolders.find((folder) => folder.id === selectedUploadFolderId) ?? uploadFolders[0];
    if (!destinationFolder) return setNotice(`Chưa có thư mục loại ${type}. Hãy tạo thư mục trước khi tải hồ sơ.`);
    const folderId = destinationFolder.id;
    setUploadFolderId(folderId);
    const errors = validateMetadata(type, meta);
    if (errors.length) return setNotice(errors.join(" · "));
    setBusy(true);
    const docId = id();
    try {
      const folderAlreadyRegistered = await isFolderRegistered(folderId);
      const { key: folderKey, keyEpoch } = await ensureOwnerFolderKey(folderId);

      const documentKey = await createDocumentKey(true);
      const fileKey = await createFileKey(true);
      const wrappedDocumentKey = await wrapKey(folderKey, documentKey);
      const wrappedDek = await wrapKey(documentKey, fileKey);
      const ciphertext = await encryptFile(fileKey, await file.arrayBuffer(), docId);
      const cipherHash = hex(await sha256(new Uint8Array(ciphertext)));

      const form = new FormData();
      form.set("file", new Blob([new Uint8Array(ciphertext)]), `${file.name}.hsv`);
      form.set("docId", docId);
      form.set("folderId", folderId);
      form.set("type", type);
      form.set("metadata", json(meta));
      form.set("cipherHash", cipherHash);
      form.set("wrappedDek", json(toPayload(wrappedDek)));
      form.set("wrappedDocumentKey", json(toPayload(wrappedDocumentKey)));
      form.set("keyEpoch", String(keyEpoch));
      await api("/documents", { method: "POST", body: form });
      setPendingTx({ kind: "REGISTER_DOCUMENT", folderId, docId, hash: cipherHash, needsFolder: !folderAlreadyRegistered });
      setNotice("Ciphertext đã upload; đăng ký on-chain đang chờ.");
      try {
        if (!folderAlreadyRegistered) {
          await sendContract("registerFolder", [folderId]);
          setPendingTx({ kind: "REGISTER_DOCUMENT", folderId, docId, hash: cipherHash, needsFolder: false });
        }
        await sendContract("registerDocument", [docId, folderId, cipherHash]);
        setPendingTx(undefined);
        setNotice("Ciphertext đã upload và hồ sơ đã đăng ký on-chain.");
      } catch (error) {
        setNotice(isRejected(error) ? "Đã upload ciphertext. Bạn từ chối ký; bấm Thử lại giao dịch, không upload lại file." : String(error));
      }
      await refresh();
    } catch (error) {
      setNotice(String(error));
    } finally {
      setBusy(false);
    }
  }

  async function retryTx() {
    if (!pendingTx) return;
    try {
      if (pendingTx.kind === "REGISTER_FOLDER") {
        await sendContract("registerFolder", [pendingTx.folderId as `0x${string}`]);
      } else if (pendingTx.kind === "REGISTER_DOCUMENT") {
        if (pendingTx.needsFolder) {
          await sendContract("registerFolder", [pendingTx.folderId as `0x${string}`]);
          setPendingTx({ ...pendingTx, needsFolder: false });
        }
        await sendContract("registerDocument", [pendingTx.docId, pendingTx.folderId, pendingTx.hash]);
      } else {
        await sendContract("addVersion", [pendingTx.docId, pendingTx.hash]);
      }
      setPendingTx(undefined);
      await refresh();
      setNotice("Giao dịch đã xác nhận; dữ liệu không phải upload lại.");
    } catch (error) {
      setNotice(isRejected(error) ? "Bạn đã từ chối ký. Có thể thử lại giao dịch." : String(error));
    }
  }

  async function resolveDocumentKeys(bundle: DocumentKeyBundle): Promise<{ documentKey?: CryptoKey; fileKey: CryptoKey; folderKey?: CryptoKey }> {
    if (!identity) throw new Error("Chưa có khóa X25519 của tài khoản.");
    if (bundle.wrappedDek.ephemeralPublicKey) {
      const fileKey = await unwrapKeyForRecipient(identity.privateKey, identity.publicKey, asRecipientWrap(fromPayload(bundle.wrappedDek)));
      return { fileKey };
    }
    let documentKey: CryptoKey;
    let folderKey: CryptoKey | undefined;
    if (bundle.directKey?.payload.ephemeralPublicKey) {
      documentKey = await unwrapKeyForRecipient(identity.privateKey, identity.publicKey, asRecipientWrap(fromPayload(bundle.directKey.payload)));
    } else {
      if (!bundle.folderKey?.payload.ephemeralPublicKey || !bundle.wrappedDocumentKey) throw new Error("API không trả FK/DK đã bọc cho tài khoản này.");
      folderKey = await unwrapKeyForRecipient(identity.privateKey, identity.publicKey, asRecipientWrap(fromPayload(bundle.folderKey.payload)));
      documentKey = await unwrapKey(folderKey, asAesWrap(fromPayload(bundle.wrappedDocumentKey.payload)));
    }
    const fileKey = await unwrapKey(documentKey, asAesWrap(fromPayload(bundle.wrappedDek)));
    return { documentKey, fileKey, folderKey };
  }

  async function openRecord(row: Item) {
    try {
      const version = row.versions[0];
      const versionNo = version?.versionNo;
      if (!versionNo || version.status !== "CONFIRMED") {
        setNotice("Đang chờ xác nhận on-chain. Làm mới danh sách rồi thử lại sau khi indexer đồng bộ.");
        return;
      }
      const chainVersion = await publicClient!.readContract({ address: contractAddress, abi: recordRegistryAbi, functionName: "getVersion", args: [row.id as `0x${string}`, versionNo] }) as readonly [`0x${string}`, `0x${string}`, bigint];
      const file = await apiBytes(`/documents/${row.id}/versions/${versionNo}/content`);
      const actual = hex(await sha256(new Uint8Array(file.bytes)));
      if (actual.toLowerCase() !== chainVersion[0].toLowerCase()) throw new Error("cipherHash lệch contract: file bị thay đổi, đã chặn giải mã.");
      const bundle = await getDocumentKeys(row.id, versionNo);
      const { fileKey } = await resolveDocumentKeys(bundle);
      const plain = await decryptFile(fileKey, new Uint8Array(file.bytes), row.id);
      download(new Blob([new Uint8Array(plain)]), String((row.metadata as any).fileName || row.metadata.title || "record"));
    } catch (error) {
      if (/Confirmed version not found|400/i.test(String(error))) setNotice("Đang chờ xác nhận on-chain hoặc indexer chưa đồng bộ. Bấm Làm mới rồi thử lại.");
      else setNotice(String(error));
    }
  }

  async function verifiedRecipientKey(address: string): Promise<CryptoKey> {
    const result = await api<{ publicKey: string; signature: string }>(`/users/${address}/key`);
    const valid = await verifyTypedData({
      address: address as `0x${string}`,
      domain: { name: "HoSo Encryption Key", version: "1", chainId },
      types: { EncryptionPublicKey: [{ name: "publicKey", type: "bytes32" }] },
      primaryType: "EncryptionPublicKey",
      message: { publicKey: result.publicKey as `0x${string}` },
      signature: result.signature as `0x${string}`,
    });
    if (!valid) throw new Error("Chữ ký public key của người nhận không hợp lệ.");
    return crypto.subtle.importKey("raw", unhex(result.publicKey), { name: "X25519" }, true, []);
  }

  async function allDocumentsInFolder(folderId: string): Promise<Item[]> {
    const first = await api<{ items: Item[]; total: number }>(`/documents?folderId=${folderId}&page=1&limit=100`);
    const pages = Math.ceil(first.total / 100);
    const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, index) => api<{ items: Item[] }>(`/documents?folderId=${folderId}&page=${index + 2}&limit=100`)));
    return [...first.items, ...rest.flatMap((pageResult) => pageResult.items)];
  }

  async function rotateDocumentVersion(row: Item, folderKey?: CryptoKey, removedRecipient?: string) {
    if (!identity) throw new Error("Chưa có khóa X25519 của tài khoản.");
    const bundle = await getDocumentKeys(row.id);
    const versionNo = bundle.version.versionNo;
    if (!versionNo || bundle.version.status !== "CONFIRMED") throw new Error(`Hồ sơ ${row.id} chưa CONFIRMED; chưa thể xoay khóa.`);
    const chainVersion = await publicClient!.readContract({ address: contractAddress, abi: recordRegistryAbi, functionName: "getVersion", args: [row.id as `0x${string}`, versionNo] }) as readonly [`0x${string}`, `0x${string}`, bigint];
    const encrypted = await apiBytes(`/documents/${row.id}/versions/${versionNo}/content`);
    if (hex(await sha256(new Uint8Array(encrypted.bytes))).toLowerCase() !== chainVersion[0].toLowerCase()) throw new Error(`cipherHash lệch contract cho ${row.id}; rotation đã dừng.`);
    const oldKeys = await resolveDocumentKeys(bundle);
    const plaintext = await decryptFile(oldKeys.fileKey, new Uint8Array(encrypted.bytes), row.id);
    let currentFolderKey = folderKey;
    if (!currentFolderKey) currentFolderKey = (await ensureOwnerFolderKey(row.folderId)).key;

    const nextEpoch = bundle.version.keyEpoch + 1;
    const documentKey = await createDocumentKey(true);
    const fileKey = await createFileKey(true);
    const wrappedDocumentKey = await wrapKey(currentFolderKey, documentKey);
    const wrappedDek = await wrapKey(documentKey, fileKey);
    const ciphertext = await encryptFile(fileKey, new Uint8Array(plaintext), row.id);
    const cipherHash = hex(await sha256(new Uint8Array(ciphertext)));
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(ciphertext)]), `${row.id}.v${versionNo + 1}.hsv`);
    form.set("cipherHash", cipherHash);
    form.set("wrappedDek", json(toPayload(wrappedDek)));
    form.set("wrappedDocumentKey", json(toPayload(wrappedDocumentKey)));
    form.set("keyEpoch", String(nextEpoch));
    await api(`/documents/${row.id}/versions`, { method: "POST", body: form });
    setPendingTx({ kind: "ADD_VERSION", docId: row.id, hash: cipherHash });

    const active = await getActiveRecipients("DOCUMENT", row.id);
    for (const grantee of active.items) {
      if (grantee.sources.includes("FOLDER") || grantee.address.toLowerCase() === removedRecipient?.toLowerCase()) continue;
      const publicKey = await verifiedRecipientKey(grantee.address);
      const wrapped = await wrapKeyForRecipient(publicKey, documentKey);
      await saveWrappedShare("DOCUMENT", row.id, grantee.address, nextEpoch, toPayload(wrapped));
    }
    await sendContract("addVersion", [row.id, cipherHash]);
    setPendingTx(undefined);
  }

  async function share() {
    if (!identity || !wallet) return setNotice("Đăng nhập và kết nối ví trước khi chia sẻ.");
    if (!/^0x[\da-fA-F]{40}$/.test(recipient)) return setNotice("Địa chỉ người nhận không hợp lệ.");
    setBusy(true);
    try {
      const publicKey = await verifiedRecipientKey(recipient);
      const expiresAt = expiry ? BigInt(Math.floor(new Date(expiry).getTime() / 1000)) : 0n;
      if (targetType === "FOLDER") {
        const folderKey = await ensureOwnerFolderKey(target);
        const docs = await allDocumentsInFolder(target);
        for (const document of docs) await rotateDocumentVersion(document, folderKey.key);
        const nextEpoch = folderKey.keyEpoch;
        const wrapped = await wrapKeyForRecipient(publicKey, folderKey.key);
        await saveWrappedShare("FOLDER", target, recipient, nextEpoch, toPayload(wrapped));
        await sendContract("grantFolderAccess", [target as `0x${string}`, recipient as `0x${string}`, role, expiresAt]);
        setNotice("Đã chia sẻ FK thư mục on-chain. Các hồ sơ hiện có đã được rekey và upload ciphertext phiên bản mới.");
      } else {
        let bundle = await getDocumentKeys(target);
        let keys = await resolveDocumentKeys(bundle);
        if (!keys.documentKey) {
          const folderKey = await ensureOwnerFolderKey(bundle.folderId);
          const legacyRow: Item = { id: bundle.docId, folderId: bundle.folderId, metadata: {}, versions: [{ ...bundle.version, versionNo: bundle.version.versionNo }] };
          await rotateDocumentVersion(legacyRow, folderKey.key);
          bundle = await getDocumentKeys(target);
          keys = await resolveDocumentKeys(bundle);
        }
        if (!keys.documentKey) throw new Error("Không tìm thấy DK để chia sẻ hồ sơ.");
        const wrapped = await wrapKeyForRecipient(publicKey, keys.documentKey);
        await saveWrappedShare("DOCUMENT", target, recipient, bundle.version.keyEpoch, toPayload(wrapped));
        await sendContract("grantAccess", [target as `0x${string}`, recipient as `0x${string}`, role, expiresAt]);
        setNotice("Đã chia sẻ DK hồ sơ và gửi grant transaction.");
      }
    } catch (error) {
      setNotice(isRejected(error) ? "Bạn đã từ chối ký giao dịch. Khóa đã bọc được lưu; có thể thử chia sẻ lại." : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!identity || !wallet) return setNotice("Đăng nhập và kết nối ví trước khi thu hồi.");
    if (!/^0x[\da-fA-F]{40}$/.test(recipient)) return setNotice("Địa chỉ người nhận không hợp lệ.");
    setBusy(true);
    try {
      if (targetType === "DOCUMENT") {
        await sendContract("revokeAccess", [target as `0x${string}`, recipient as `0x${string}`]);
        const bundle = await getDocumentKeys(target);
        const row: Item = { id: bundle.docId, folderId: bundle.folderId, metadata: {}, versions: [{ ...bundle.version, versionNo: bundle.version.versionNo }] };
        await rotateDocumentVersion(row, undefined, recipient);
      } else {
        await sendContract("revokeFolderAccess", [target as `0x${string}`, recipient as `0x${string}`]);
        const oldFolderKey = await ensureOwnerFolderKey(target);
        const recipients = await getActiveRecipients("FOLDER", target);
        const nextFolderKey = await createFolderKey(true);
        const nextEpoch = oldFolderKey.keyEpoch + 1;
        await saveOwnerFolderKeyRecord(target, nextFolderKey, nextEpoch);
        for (const grantee of recipients.items) {
          if (grantee.address.toLowerCase() === recipient.toLowerCase()) continue;
          const publicKey = await verifiedRecipientKey(grantee.address);
          const wrapped = await wrapKeyForRecipient(publicKey, nextFolderKey);
          await saveWrappedShare("FOLDER", target, grantee.address, nextEpoch, toPayload(wrapped));
        }
        const docs = await allDocumentsInFolder(target);
        for (const document of docs) await rotateDocumentVersion(document, nextFolderKey, recipient);
      }
      await refresh();
      setNotice("Đã thu hồi và tạo epoch mới cho các phiên bản tiếp theo. Dữ liệu đã tải không thể lấy lại; thu hồi file không xóa quyền thư mục.");
    } catch (error) {
      setNotice(isRejected(error) ? "Bạn đã từ chối ký. Có thể thử lại giao dịch." : `Thu hồi/rotation chưa hoàn tất: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    if (!verifyFile) return;
    setVerifyLink("");
    try {
      const hash = hex(await sha256(await verifyFile.arrayBuffer()));
      const result = await api<any>(`/verify/${hash}`);
      if (!result.anchored) {
        setVerifyResult("Chưa được neo Bitcoin.");
        return;
      }
      let value = await sha256(new Uint8Array([0, ...unhex(hash)]));
      for (const item of result.proof) {
        const sibling = unhex(item.hash);
        value = await sha256(new Uint8Array([1, ...(item.side === "left" ? [...sibling, ...value] : [...value, ...sibling])]));
      }
      const root = hex(value).slice(2).toLowerCase();
      const rootMatches = root === String(result.merkleRoot).replace(/^0x/, "").toLowerCase();
      let signetStatus = "API Merkle root mismatch";
      let blockTime = "chưa xác nhận";
      if (result.txid) {
        setVerifyLink(`https://mempool.space/signet/tx/${result.txid}`);
        try {
          const tx = await fetch(`https://mempool.space/signet/api/tx/${result.txid}`).then((response) => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.json();
          }) as any;
          const expected = `48535631${root}`.toLowerCase();
          const opReturn = tx.vout?.find((output: any) => String(output.scriptpubkey_asm || "").startsWith("OP_RETURN"));
          const asmHex = String(opReturn?.scriptpubkey_asm || "").split(/\s+/).slice(1).join("").toLowerCase();
          const scriptHex = String(opReturn?.scriptpubkey || "").toLowerCase();
          signetStatus = asmHex === expected || scriptHex === `6a24${expected}` ? "Signet OP_RETURN khớp" : "Signet OP_RETURN không khớp";
          blockTime = tx.status?.block_time ? new Date(tx.status.block_time * 1000).toISOString() : "chưa xác nhận";
        } catch {
          signetStatus = "Không truy cập được Mempool Signet (CORS/offline); dùng link explorer bên dưới.";
        }
      }
      setVerifyResult(`${rootMatches ? "Merkle proof hợp lệ" : "Merkle proof sai"} · ${signetStatus} · block time ${blockTime} · tx ${result.txid || "—"}`);
    } catch (error) {
      setVerifyResult(String(error));
    }
  }

  async function backup() {
    if (!account.address) return;
    try {
      download(await exportBackupFile(account.address), "hoso-x25519-backup.json");
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function restore(event: React.ChangeEvent<HTMLInputElement>) {
    const backupFile = event.target.files?.[0];
    if (!backupFile || !account.address) return;
    const password = prompt("Mật khẩu backup");
    if (!password) return;
    try {
      const restored = await restoreBackupFile(account.address, backupFile, password);
      setIdentity(restored);
      const publicKey = hex(restored.publicRaw);
      const signature = await signTypedDataAsync({
        domain: { name: "HoSo Encryption Key", version: "1", chainId },
        types: { EncryptionPublicKey: [{ name: "publicKey", type: "bytes32" }] },
        primaryType: "EncryptionPublicKey",
        message: { publicKey },
      });
      await api("/users/me/key", { method: "PUT", body: json({ publicKey, signature }) });
      setNotice("Đã khôi phục private/public key và lưu CryptoKey không xuất được vào IndexedDB.");
    } catch (error) {
      setNotice(String(error));
    }
  }

  function createHdDemo() {
    try {
      const mnemonic = generateDemoMnemonic(12);
      setHdMnemonic(mnemonic);
      setHdAddresses(deriveDemoAddresses(mnemonic, 3));
      setClaimSignature(undefined);
      setClaimCheck("");
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function signHdClaim() {
    if (!hdMnemonic) return;
    try {
      const claim: OwnershipClaim = { docId: claimDocId, cipherHash: claimCipherHash };
      const result = await signOwnershipClaim(hdMnemonic, 0, claim, {
        name: DEFAULT_OWNERSHIP_CLAIM_DOMAIN_NAME,
        version: DEFAULT_OWNERSHIP_CLAIM_DOMAIN_VERSION,
        chainId,
        verifyingContract: contractAddress,
      });
      setClaimSignature(result.signature);
      const checked = await verifyOwnershipClaim(claim, {
        name: DEFAULT_OWNERSHIP_CLAIM_DOMAIN_NAME,
        version: DEFAULT_OWNERSHIP_CLAIM_DOMAIN_VERSION,
        chainId,
        verifyingContract: contractAddress,
      }, result.signature, result.address);
      setClaimCheck(checked.valid ? `Chữ ký hợp lệ · ${checked.signer}` : "Chữ ký không hợp lệ.");
    } catch (error) {
      setClaimCheck(String(error));
    }
  }

  return <main>
    <header>
      <div><p className="eyebrow">HỒ SƠ SỐ</p><h1>Tủ hồ sơ</h1></div>
      <section className="wallet">
        {account.status === "connected" ? <><span>{account.address}</span><button onClick={() => disconnect()}>Ngắt ví</button></> : <button onClick={() => connect({ connector: connectors[0] })}>Kết nối MetaMask</button>}
        {account.status === "connected" && <button onClick={login} disabled={busy || account.chainId !== chainId}>{account.chainId !== chainId ? `Đổi sang ${chainId}` : jwt ? "Đăng nhập lại" : "Đăng nhập SIWE"}</button>}
        <button className="quiet" onClick={() => { clearSession(); setJwt(null); setIdentity(undefined); }}>Đăng xuất</button>
      </section>
    </header>
    <nav>{[["vault", "Tủ hồ sơ"], ["share", "Chia sẻ"], ["verify", "Xác minh"], ["hd", "Ví HD demo"]].map(([value, label]) => <button className="quiet" onClick={() => setTab(value)} key={value}>{label}</button>)}</nav>
    {notice && <div className="notice">{notice}</div>}
    {pendingTx && <button onClick={() => void retryTx()}>Thử lại giao dịch</button>}

    {tab === "vault" && <>
      <div className="grid">
        <article className="panel"><h2>Khóa tài khoản</h2><button onClick={() => void backup()}>Tải backup khóa</button><label>Khôi phục backup<input type="file" onChange={restore} /></label><small>Private key không được gửi lên API.</small></article>
        <article className="panel"><h2>Tạo thư mục</h2><label>Tên<input value={folderName} onChange={(event) => setFolderName(event.target.value)} /></label><label>Loại<select value={folderType} onChange={(event) => setFolderType(event.target.value as RecordType)}>{recordTypes.map((value) => <option key={value}>{value}</option>)}</select></label><button disabled={!jwt || busy} onClick={() => void createFolder()}>Tạo thư mục</button></article>
        <article className="panel"><h2>Tải hồ sơ</h2><form onSubmit={upload}><select value={type} onChange={(event) => { setType(event.target.value as RecordType); setMeta({}); }}>{recordTypes.map((value) => <option key={value}>{value}</option>)}</select><label>Thư mục đích<select value={selectedUploadFolderId} onChange={(event) => setUploadFolderId(event.target.value)} disabled={busy || uploadFolders.length === 0}><option value="">{uploadFolders.length ? "Chọn thư mục" : `Chưa có thư mục loại ${type}`}</option>{uploadFolders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}</select></label>{metadataFields[type].map((field) => <label key={field.key}>{field.label}<input required type={field.type || "text"} value={meta[field.key] || ""} onChange={(event) => setMeta({ ...meta, [field.key]: event.target.value })} /></label>)}<input type="file" onChange={(event) => setFile(event.target.files?.[0])} /><button disabled={!jwt || busy || uploadFolders.length === 0}>Mã hóa, upload, đăng ký</button></form></article>
      </div>
      <section className="records"><input placeholder="Tìm kiếm" value={q} onChange={(event) => { setPage(1); setQ(event.target.value); }} /><button onClick={() => void refresh()}>Tải lại</button>{items.map((item) => <article className="record" key={item.id}><strong>{item.metadata.title || item.id}</strong><span>{item.versions[0]?.status || "PENDING"}</span><button onClick={() => void openRecord(item)}>Xác minh và giải mã</button></article>)}<button disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</button><span>Trang {page} · {total} hồ sơ</span><button disabled={page * 10 >= total} onClick={() => setPage(page + 1)}>Sau</button></section>
      {folders.length > 0 && <section className="panel"><h2>Thư mục của tôi</h2>{folders.map((folder) => <p key={folder.id}>{folder.name} · {folder.type} · {folder.id}</p>)}</section>}
    </>}

    {tab === "share" && <section className="panel"><h2>Chia sẻ / thu hồi</h2><label>Địa chỉ nhận<input value={recipient} onChange={(event) => setRecipient(event.target.value)} /></label><label>Loại<select value={targetType} onChange={(event) => setTargetType(event.target.value as "DOCUMENT" | "FOLDER")}><option value="DOCUMENT">Hồ sơ</option><option value="FOLDER">Thư mục</option></select></label><label>ID<input value={target} onChange={(event) => setTarget(event.target.value)} /></label><label>Quyền<select value={role} onChange={(event) => setRole(Number(event.target.value) as 1 | 2)}><option value="1">VIEW</option><option value="2">EDIT</option></select></label><label>Hết hạn<input type="datetime-local" value={expiry} onChange={(event) => setExpiry(event.target.value)} /></label><button disabled={busy} onClick={() => void share()}>Chia sẻ</button><button disabled={busy} onClick={() => void revoke()}>Thu hồi và xoay khóa</button><p>Cảnh báo: dữ liệu đã tải không lấy lại được. Thu hồi file không xóa quyền thư mục.</p></section>}

    {tab === "verify" && <section className="panel"><h2>Xác minh bản mã</h2><input type="file" onChange={(event) => setVerifyFile(event.target.files?.[0])} /><button onClick={() => void verify()}>Tính hash và xác minh</button><p>{verifyResult}</p>{verifyLink && <p><a href={verifyLink} target="_blank" rel="noreferrer">Mở giao dịch trên Mempool Signet</a></p>}</section>}

    {tab === "hd" && <section className="panel"><h2>Demo ví HD</h2><strong>Không nhập seed thật.</strong><p>Trang này tạo seed ngẫu nhiên chỉ trong bộ nhớ demo. Không dùng cụm từ khôi phục của ví cá nhân.</p><button onClick={createHdDemo}>Tạo ví demo</button>{hdMnemonic && <><label>Mnemonic demo (chỉ hiển thị trong phiên này)<textarea readOnly value={hdMnemonic} /></label><h3>Ethereum · m/44&apos;/60&apos;/0&apos;/0/i</h3>{hdAddresses?.ethereum.map((entry) => <p key={entry.path}>{entry.path} · {entry.address}</p>)}<h3>Bitcoin Signet · m/84&apos;/1&apos;/0&apos;/0/i</h3>{hdAddresses?.bitcoinSignet.map((entry) => <p key={entry.path}>{entry.path} · {entry.address}</p>)}<h3>OwnershipClaim EIP-712</h3><label>docId<input value={claimDocId} onChange={(event) => setClaimDocId(event.target.value as `0x${string}`)} /></label><label>cipherHash<input value={claimCipherHash} onChange={(event) => setClaimCipherHash(event.target.value as `0x${string}`)} /></label><button onClick={() => void signHdClaim()}>Ký và xác minh</button>{claimSignature && <p><code>{claimSignature}</code></p>}<p>{claimCheck}</p></>}</section>}
  </main>;
}

createRoot(document.getElementById("root")!).render(<WagmiProvider config={config}><QueryClientProvider client={queryClient}><App /></QueryClientProvider></WagmiProvider>);

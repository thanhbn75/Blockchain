import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { WagmiProvider, createConfig, http, useAccount, useConnect, useDisconnect, useSignMessage, useSwitchChain } from "wagmi";
import { mainnet, sepolia } from "wagmi/chains";
import { injected } from "wagmi/connectors";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createFileKey, decryptFile, encryptFile, sha256 } from "@hoso/crypto";
import { metadataFields, recordTypes, validateMetadata, type Metadata, type RecordType } from "@hoso/shared/metadata";
import "./style.css";

const chainId = Number(import.meta.env.VITE_CHAIN_ID || 11155111);
const chain = chainId === 1 ? mainnet : sepolia;
const config = createConfig({ chains: [chain], connectors: [injected()], transports: { [chain.id]: http() } });
const queryClient = new QueryClient();
type RecordItem = { docId: string; folderId: string; type: RecordType; metadata: Metadata; fileName: string; cipher: string; hash: string; createdAt: number; status: "PENDING" | "CONFIRMED" };
const STORE = "hoso-demo-records-v1";
const b64 = (b: Uint8Array) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(""));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (b: Uint8Array) => `0x${Array.from(b, (n) => n.toString(16).padStart(2, "0")).join("")}`;
const newId = () => hex(crypto.getRandomValues(new Uint8Array(32)));

function App() {
  const account = useAccount();
  const { connect, connectors, isPending: connecting } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  const { signMessageAsync } = useSignMessage();
  const [items, setItems] = useState<RecordItem[]>([]);
  const [search, setSearch] = useState(""); const [page, setPage] = useState(0);
  const [folderName, setFolderName] = useState(""); const [folderType, setFolderType] = useState<RecordType>("LEGAL");
  const [type, setType] = useState<RecordType>("LEGAL"); const [meta, setMeta] = useState<Metadata>({}); const [file, setFile] = useState<File>();
  const [message, setMessage] = useState(""); const [loading, setLoading] = useState(false);
  useEffect(() => { try { setItems(JSON.parse(localStorage.getItem(STORE) || "[]")); } catch { localStorage.removeItem(STORE); } }, []);
  useEffect(() => { setPage(0); }, [search]);
  useEffect(() => { setMessage(""); }, [account.address]);
  const visible = useMemo(() => items.filter((x) => `${x.fileName} ${x.type} ${Object.values(x.metadata).join(" ")}`.toLowerCase().includes(search.toLowerCase())), [items, search]);
  const current = visible.slice(page * 5, page * 5 + 5);
  const persist = (next: RecordItem[]) => { setItems(next); localStorage.setItem(STORE, JSON.stringify(next)); };
  async function createFolder() {
    if (!account.address || !folderName.trim()) return setMessage("Kết nối ví và nhập tên thư mục trước.");
    // Mock registerFolder until contract ABI/address is supplied by Thành.
    const folders = JSON.parse(localStorage.getItem("hoso-demo-folders") || "[]");
    folders.push({ folderId: newId(), name: folderName, type: folderType, owner: account.address });
    localStorage.setItem("hoso-demo-folders", JSON.stringify(folders)); setFolderName(""); setMessage("Thư mục đã tạo trong mock (chưa ghi on-chain).");
  }
  async function upload(e: React.FormEvent) {
    e.preventDefault(); setMessage("");
    if (!account.address) return setMessage("Kết nối ví trước khi tải lên.");
    if (!file) return setMessage("Chọn file cần tải lên.");
    const errors = validateMetadata(type, meta); if (errors.length) return setMessage(errors.join(" · "));
    if (file.size > 10 * 1024 * 1024) return setMessage("File vượt giới hạn 10 MB.");
    setLoading(true);
    try {
      const docId = newId(), folderId = newId(), key = await createFileKey();
      const cipher = await encryptFile(key, await file.arrayBuffer(), docId);
      const hash = hex(await sha256(cipher));
      // This local mock represents POST /documents and a pending registerDocument transaction.
      // Only the encrypted bytes are persisted; plaintext is never sent or stored.
      const row: RecordItem = { docId, folderId, type, metadata: meta, fileName: file.name, cipher: b64(cipher), hash, createdAt: Date.now(), status: "PENDING" };
      persist([row, ...items]);
      await saveKey(docId, key);
      setMessage("Tải mã hóa xong · Đang chờ giao dịch registerDocument. Metadata mock và mã hóa được lưu cục bộ.");
      setMeta({}); setFile(undefined);
    } catch (err) { setMessage(`Không thể mã hóa: ${String(err)}`); } finally { setLoading(false); }
  }
  async function download(row: RecordItem) {
    try {
      const encrypted = unb64(row.cipher), actual = hex(await sha256(encrypted));
      // Mock version hash. Production must compare against contract getVersion before decrypting.
      if (actual.toLowerCase() !== row.hash.toLowerCase()) throw new Error("File đã bị thay đổi: cipherHash không khớp.");
      const key = await getKey(row.docId); if (!key) throw new Error("Không có khóa trong kho khóa trình duyệt.");
      const plain = await decryptFile(key, encrypted, row.docId);
      const url = URL.createObjectURL(new Blob([plain])); const a = document.createElement("a"); a.href = url; a.download = row.fileName; a.click(); URL.revokeObjectURL(url);
      setMessage(`Đã xác minh hash và giải mã ${row.fileName}.`);
    } catch (err) { setMessage(String(err)); }
  }
  async function signIn() {
    if (!account.address) return;
    if (account.chainId !== chain.id) { switchChain({ chainId: chain.id }); return; }
    try { const nonce = crypto.randomUUID(); await signMessageAsync({ message: `Đăng nhập hồ sơ số\nĐịa chỉ: ${account.address}\nNonce: ${nonce}` }); setMessage("Ví đã ký thông điệp demo. Cần API SIWE để cấp JWT thực."); }
    catch { setMessage("Bạn đã từ chối ký. Có thể thử lại mà không tải file lên lần nữa."); }
  }
  return <main>
    <header><div><p className="eyebrow">HỒ SƠ SỐ · BẢN DEMO</p><h1>Tủ hồ sơ của bạn</h1><p className="sub">Mã hóa nội dung ngay trên trình duyệt trước khi lưu.</p></div><section className="wallet">
      {account.status === "connected" ? <><span className="address">{account.address?.slice(0, 6)}…{account.address?.slice(-4)}</span>{account.chainId !== chain.id && <button onClick={() => switchChain({ chainId: chain.id })}>Đổi mạng</button>}<button className="quiet" onClick={() => disconnect()}>Ngắt ví</button></> : <button disabled={connecting} onClick={() => connect({ connector: connectors[0] })}>Kết nối MetaMask</button>}
      {account.status === "connected" && <button className="quiet" onClick={signIn}>Đăng nhập SIWE demo</button>}
    </section></header>
    {message && <div role="status" className="notice">{message}</div>}
    <section className="grid">
      <article className="panel"><h2>Tạo thư mục</h2><label>Tên thư mục<input value={folderName} onChange={(e) => setFolderName(e.target.value)} placeholder="Ví dụ: Hợp đồng 2026" /></label><label>Loại hồ sơ<select value={folderType} onChange={(e) => setFolderType(e.target.value as RecordType)}>{recordTypes.map((t) => <option key={t}>{t}</option>)}</select></label><button onClick={createFolder}>Tạo thư mục mock</button></article>
      <article className="panel"><h2>Tải hồ sơ lên</h2><form onSubmit={upload}><label>Loại hồ sơ<select value={type} onChange={(e) => { setType(e.target.value as RecordType); setMeta({}); }}>{recordTypes.map((t) => <option key={t}>{t}</option>)}</select></label><div className="fields">{metadataFields[type].map((f) => <label key={f.key}>{f.label}<input required type={f.type || "text"} value={meta[f.key] || ""} onChange={(e) => setMeta({ ...meta, [f.key]: e.target.value })} /></label>)}</div><label>File (tối đa 10 MB)<input type="file" onChange={(e) => setFile(e.target.files?.[0])} /></label><button disabled={loading}>{loading ? "Đang mã hóa…" : "Mã hóa và tải lên"}</button></form></article>
    </section>
    <section className="records"><div className="row"><div><p className="eyebrow">KHO CỦA BẠN</p><h2>Hồ sơ</h2></div><input className="search" placeholder="Tìm kiếm hồ sơ…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      {current.length ? <div className="list">{current.map((x) => <article className="record" key={x.docId}><div className="icon">{x.type.slice(0, 1)}</div><div className="record-info"><strong>{x.metadata.title || x.fileName}</strong><span>{x.type} · {x.fileName}</span></div><span className="pending">{x.status === "PENDING" ? "Đang chờ" : "Đã xác nhận"}</span><button className="quiet" onClick={() => download(x)}>Xác minh & tải</button></article>)}</div> : <div className="empty">Chưa có hồ sơ phù hợp.</div>}
      <div className="pagination"><span>{visible.length} hồ sơ</span><button className="quiet" disabled={page === 0} onClick={() => setPage(page - 1)}>Trước</button><span>{page + 1} / {Math.max(1, Math.ceil(visible.length / 5))}</span><button className="quiet" disabled={(page + 1) * 5 >= visible.length} onClick={() => setPage(page + 1)}>Sau</button></div>
    </section>
    <footer>Demo cục bộ · Dữ liệu giả · Chưa kết nối API hoặc smart contract</footer>
  </main>;
}

const DB = "hoso-crypto", STORE_KEYS = "keys";
function openDb(): Promise<IDBDatabase> { return new Promise((resolve, reject) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE_KEYS); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); }
async function saveKey(id: string, key: CryptoKey) { const raw = await crypto.subtle.exportKey("raw", key); const localKey = await crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]); const db = await openDb(); await new Promise<void>((resolve, reject) => { const tx = db.transaction(STORE_KEYS, "readwrite"); tx.objectStore(STORE_KEYS).put(localKey, id); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); }); db.close(); }
async function getKey(id: string): Promise<CryptoKey | undefined> { const db = await openDb(); const value = await new Promise<CryptoKey | undefined>((resolve, reject) => { const r = db.transaction(STORE_KEYS).objectStore(STORE_KEYS).get(id); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); db.close(); return value; }

createRoot(document.getElementById("root")!).render(<WagmiProvider config={config}><QueryClientProvider client={queryClient}><App /></QueryClientProvider></WagmiProvider>);

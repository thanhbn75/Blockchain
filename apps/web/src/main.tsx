import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { WagmiProvider, createConfig, http, useAccount, useConnect, useDisconnect, useSignMessage, useSignTypedData, useSwitchChain, useWalletClient, usePublicClient } from "wagmi";
import { defineChain, verifyTypedData } from "viem";
import { injected } from "wagmi/connectors";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { api, apiBytes, clearSession, setSession, sharingApiCapabilities } from "./api";
import { exportBackupFile, loadIdentity, restoreBackupFile, saveIdentity, type Identity } from "./key-store";
import { createX25519KeyPair, createFileKey, encryptFile, decryptFile, sha256, wrapKeyForRecipient, unwrapKeyForRecipient } from "@hoso/crypto";
import { metadataFields, recordTypes, validateMetadata, type Metadata, type RecordType } from "@hoso/shared/metadata";
import { recordRegistryAbi } from "@hoso/shared/abi";
import deployments from "@hoso/shared/deployments.json";
import "./style.css";

const chainId = Number(import.meta.env.VITE_CHAIN_ID || 31337);
const chain = defineChain({ id: chainId, name: chainId === 31337 ? "Localhost 31337" : `Chain ${chainId}`, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [import.meta.env.VITE_RPC_URL || "http://127.0.0.1:8545"] } } });
const config = createConfig({ chains: [chain], connectors: [injected()], transports: { [chain.id]: http() } });
const contractAddress = (import.meta.env.VITE_CONTRACT_ADDRESS || (deployments as any)[String(chainId)]?.address) as `0x${string}`;
const queryClient = new QueryClient();
type Folder = { id: string; name: string; type: RecordType };
type Item = { id: string; folderId: string; metadata: Metadata; versions: { versionNo: number; cipherHash: string; status: string }[] };
type Wrapped = { iv: string; ciphertext: string; ephemeralPublicKey: string };
const enc = new TextEncoder();
const hex = (v: Uint8Array) => `0x${Array.from(v, x => x.toString(16).padStart(2, "0")).join("")}` as `0x${string}`;
const unhex = (v: string) => Uint8Array.from(v.replace(/^0x/, "").match(/../g) || [], x => parseInt(x, 16));
const id = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const b64 = (v: Uint8Array) => btoa(Array.from(v, x => String.fromCharCode(x)).join(""));
const unb64 = (v: string) => Uint8Array.from(atob(v), x => x.charCodeAt(0));
const json = (v: unknown) => JSON.stringify(v);
const isRejected = (e: unknown) => /user rejected|user denied|4001/i.test(String(e));
const download = (blob: Blob, name: string) => { const u = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); };

function App() {
  const account = useAccount(); const { connect, connectors } = useConnect(); const { disconnect } = useDisconnect(); const { switchChain } = useSwitchChain();
  const { signMessageAsync } = useSignMessage(); const { signTypedDataAsync } = useSignTypedData(); const { data: wallet } = useWalletClient();
  const publicClient = usePublicClient({ chainId });
  const [jwt, setJwt] = useState(sessionStorage.getItem("hoso.jwt")); const [identity, setIdentity] = useState<Identity>();
  const [folders, setFolders] = useState<Folder[]>([]); const [items, setItems] = useState<Item[]>([]); const [q, setQ] = useState(""); const [page, setPage] = useState(1); const [total, setTotal] = useState(0);
  const [folderName, setFolderName] = useState(""); const [folderType, setFolderType] = useState<RecordType>("LEGAL"); const [type, setType] = useState<RecordType>("LEGAL"); const [meta, setMeta] = useState<Metadata>({}); const [file, setFile] = useState<File>();
  const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false); const [pendingTx, setPendingTx] = useState<{ folderId: string; docId: string; hash: `0x${string}` }>();
  const [recipient, setRecipient] = useState(""); const [target, setTarget] = useState(""); const [targetType, setTargetType] = useState<"DOCUMENT"|"FOLDER">("DOCUMENT"); const [role, setRole] = useState<1|2>(1); const [expiry, setExpiry] = useState("");
  const [verifyFile, setVerifyFile] = useState<File>(); const [verifyResult, setVerifyResult] = useState(""); const [verifyLink,setVerifyLink]=useState(""); const [tab, setTab] = useState("vault");
  useEffect(() => { const changed = () => { clearSession(); setJwt(null); setIdentity(undefined); setItems([]); setFolders([]); }; window.addEventListener("hoso:account-change", changed); return () => window.removeEventListener("hoso:account-change", changed); }, []);
  useEffect(() => { if (account.status === "connected" && account.chainId !== chainId) { clearSession(); setJwt(null); setIdentity(undefined); } }, [account.address, account.chainId, account.status]);
  useEffect(() => { if (!jwt || !account.address) return; (async () => { try { setIdentity(await loadIdentity(account.address!)); await refresh(); } catch (e) { setNotice(String(e)); } })(); }, [jwt, account.address]);
  useEffect(() => { if (jwt) void refresh(); }, [q, page]);
  async function refresh() { const [f, d] = await Promise.all([api<Folder[]>("/folders"), api<{items: Item[]; total: number}>(`/documents?q=${encodeURIComponent(q)}&page=${page}&limit=10`)]); setFolders(f); setItems(d.items); setTotal(d.total); }
  async function login() {
    if (!account.address) return;
    if (account.chainId !== chainId) { await switchChain({ chainId }); return; }
    setBusy(true); try {
      const { nonce } = await api<{nonce:string}>(`/auth/nonce?address=${account.address}`);
      const domain = window.location.host; const uri = window.location.origin;
      const message = `${domain} wants you to sign in with your Ethereum account:\n${account.address}\n\nSign in to HoSo.\n\nURI: ${uri}\nVersion: 1\nChain ID: ${chainId}\nNonce: ${nonce}\nIssued At: ${new Date().toISOString()}`;
      const signature = await signMessageAsync({ message }); const result = await api<{accessToken:string}>("/auth/verify", { method:"POST", body:json({message,signature}) });
      setSession(result.accessToken); setJwt(result.accessToken); setNotice("Đăng nhập SIWE thành công.");
      let keys = await loadIdentity(account.address);
      if (!keys) { const password=prompt("Tạo mật khẩu để mã hóa file backup khóa X25519"); if(!password) throw new Error("Cần tạo backup có mật khẩu trước khi lưu khóa không xuất được."); const pair = await createX25519KeyPair(true); keys = await saveIdentity(account.address, pair, password); download(await exportBackupFile(account.address),"hoso-x25519-backup.json"); }
      setIdentity(keys);
      const publicKey = hex(keys.publicRaw);
      const signatureKey = await signTypedDataAsync({ domain:{name:"HoSo Encryption Key",version:"1",chainId}, types:{EncryptionPublicKey:[{name:"publicKey",type:"bytes32"}]}, primaryType:"EncryptionPublicKey", message:{publicKey} });
      await api("/users/me/key", {method:"PUT",body:json({publicKey,signature:signatureKey})});
    } catch(e) { setNotice(isRejected(e) ? "Bạn đã từ chối ký. Có thể thử lại." : String(e)); } finally { setBusy(false); }
  }
  async function createFolder() { if (!folderName.trim()) return; setBusy(true); try { const folderId=id(); await api("/folders",{method:"POST",body:json({id:folderId,name:folderName,type:folderType})}); await wallet!.writeContract({address:contractAddress,abi:recordRegistryAbi,functionName:"registerFolder",args:[folderId]}); setFolderName(""); await refresh(); setNotice("Đã tạo thư mục on-chain và trong API."); } catch(e) { setNotice(String(e)); } finally { setBusy(false); } }
  async function upload(e:React.FormEvent) { e.preventDefault(); if(!file||!identity) return setNotice("Cần đăng nhập và chọn file."); const errors=validateMetadata(type,meta); if(errors.length)return setNotice(errors.join(" · ")); setBusy(true); try {
    const folderId=id(), docId=id(), fk=await createFileKey(true), wrapped=await wrapKeyForRecipient(identity.publicKey,fk);
    const cipher=await encryptFile(fk,await file.arrayBuffer(),docId), cipherHash=hex(await sha256(new Uint8Array(cipher)));
    await api("/folders",{method:"POST",body:json({id:folderId,name:meta.title||file.name,type})});
    const form=new FormData(); form.set("file",new Blob([new Uint8Array(cipher)]),file.name+".hsv"); form.set("docId",docId); form.set("folderId",folderId); form.set("type",type); form.set("metadata",json(meta)); form.set("cipherHash",cipherHash); form.set("wrappedDek",json({iv:hex(wrapped.iv),ciphertext:hex(wrapped.ciphertext),ephemeralPublicKey:hex(wrapped.ephemeralPublicKey)})); form.set("keyEpoch","1");
    await api("/documents",{method:"POST",body:form}); setPendingTx({folderId,docId,hash:cipherHash}); setNotice("Ciphertext đã upload. Giao dịch registry đang chờ; nếu từ chối có thể thử lại bên dưới mà không upload lại."); await refresh();
    try { await wallet!.writeContract({address:contractAddress,abi:recordRegistryAbi,functionName:"registerFolder",args:[folderId]}); await wallet!.writeContract({address:contractAddress,abi:recordRegistryAbi,functionName:"registerDocument",args:[docId,folderId,cipherHash]}); setPendingTx(undefined); setNotice("Hồ sơ đã đăng ký on-chain."); }
    catch(err) { setNotice(isRejected(err)?"Đã upload ciphertext. Bạn từ chối ký; bấm Thử lại giao dịch, file không upload lại.":String(err)); }
  } catch(err){setNotice(String(err));} finally{setBusy(false);} }
  async function retryTx(){if(!pendingTx||!wallet)return; try{await wallet.writeContract({address:contractAddress,abi:recordRegistryAbi,functionName:"registerFolder",args:[pendingTx.folderId as `0x${string}`]});await wallet.writeContract({address:contractAddress,abi:recordRegistryAbi,functionName:"registerDocument",args:[pendingTx.docId as `0x${string}`,pendingTx.folderId as `0x${string}`,pendingTx.hash as `0x${string}`]});setPendingTx(undefined);setNotice("Giao dịch đã gửi.");}catch(e){setNotice(String(e));}}
  async function openRecord(row:Item){try{const v=row.versions[0]?.versionNo||1;if(row.versions[0]?.status!=="CONFIRMED"){setNotice("Đang chờ xác nhận on-chain. Làm mới danh sách để thử lại sau khi indexer đồng bộ.");return;}const chainVersion=await publicClient!.readContract({address:contractAddress,abi:recordRegistryAbi,functionName:"getVersion",args:[row.id as `0x${string}`,v]}) as any;let file;try{file=await apiBytes(`/documents/${row.id}/versions/${v}/content`);}catch(err){if(/Confirmed version not found|400/i.test(String(err))){setNotice("Đang chờ xác nhận on-chain hoặc indexer chưa đồng bộ. Bấm Làm mới rồi thử lại.");return;}throw err;}const actual=hex(await sha256(new Uint8Array(file.bytes)));if(actual.toLowerCase()!==String(chainVersion[0]).toLowerCase())throw Error("cipherHash lệch contract: file bị thay đổi, đã chặn giải mã.");const keys=await api<any[]>(`/documents/${row.id}/keys`);const k=keys[0]?.payload as Wrapped;if(!k)throw Error("API không trả khóa bọc.");const dek=await unwrapKeyForRecipient(identity!.privateKey,identity!.publicKey,{iv:unhex(k.iv),ciphertext:unhex(k.ciphertext),ephemeralPublicKey:unhex(k.ephemeralPublicKey)});const plain=await decryptFile(dek,new Uint8Array(file.bytes),row.id);download(new Blob([new Uint8Array(plain)]),String((row.metadata as any).fileName||row.metadata.title||"record"));}catch(e){setNotice(String(e));}}
  async function share() {
    try {
      if (targetType === "FOLDER") {
        throw Error("Không thể share an toàn: backend chưa có route đọc FK thư mục. api.ts ghi rõ folderKeyRead=false; cần backend hỗ trợ trước khi grant.");
      }
      const pk = await api<{ publicKey: string; signature: string }>(`/users/${recipient}/key`);
      const valid = await verifyTypedData({
        address: recipient as `0x${string}`,
        domain: { name: "HoSo Encryption Key", version: "1", chainId },
        types: { EncryptionPublicKey: [{ name: "publicKey", type: "bytes32" }] },
        primaryType: "EncryptionPublicKey",
        message: { publicKey: pk.publicKey as `0x${string}` },
        signature: pk.signature as `0x${string}`,
      });
      if (!valid) throw Error("Chữ ký public key không hợp lệ.");
      const pub = await crypto.subtle.importKey("raw", unhex(pk.publicKey), { name: "X25519" }, true, []);
      const keys = await api<any[]>(`/documents/${target}/keys`);
      const own = keys[0]?.payload as Wrapped | undefined;
      if (!own) throw Error("Không tìm thấy khóa bọc hồ sơ.");
      const dek = await unwrapKeyForRecipient(identity!.privateKey, identity!.publicKey, {
        iv: unhex(own.iv), ciphertext: unhex(own.ciphertext), ephemeralPublicKey: unhex(own.ephemeralPublicKey),
      });
      const wrapped = await wrapKeyForRecipient(pub, dek);
      await api("/shares", {
        method: "POST",
        body: json({ targetType: "DOCUMENT", targetId: target, recipient, keyEpoch: 1,
          payload: { iv: hex(wrapped.iv), ciphertext: hex(wrapped.ciphertext), ephemeralPublicKey: hex(wrapped.ephemeralPublicKey) } }),
      });
      const expiresAt = expiry ? BigInt(Math.floor(new Date(expiry).getTime() / 1000)) : 0n;
      await wallet!.writeContract({ address: contractAddress, abi: recordRegistryAbi, functionName: "grantAccess",
        args: [target as `0x${string}`, recipient as `0x${string}`, role, expiresAt] });
      setNotice("Đã lưu khóa bọc và gửi grant transaction.");
    } catch (e) {
      setNotice(String(e));
    }
  }
  async function revoke(){try{await wallet!.writeContract({address:contractAddress,abi:recordRegistryAbi,functionName:targetType==="DOCUMENT"?"revokeAccess":"revokeFolderAccess",args:[target as `0x${string}`,recipient as `0x${string}`] as any});setNotice(`Đã gửi thu hồi. Dữ liệu đã tải xuống không thể thu hồi; thu hồi file không xóa quyền thư mục. Rotation bị chặn an toàn: backend không có danh sách người còn quyền (${sharingApiCapabilities.listActiveGrantees}); cần route đó trước khi tạo epoch mới và chia lại khóa.`);}catch(e){setNotice(String(e));}}
  async function verify(){if(!verifyFile)return;setVerifyLink("");try{const hash=hex(await sha256(await verifyFile.arrayBuffer()));const result=await api<any>(`/verify/${hash}`);if(!result.anchored){setVerifyResult("Chưa được neo Bitcoin.");return;}let h=await sha256(new Uint8Array([0,...unhex(hash)]));for(const p of result.proof){const sibling=unhex(p.hash);h=await sha256(new Uint8Array([1,...(p.side==="left"?[...sibling,...h]:[...h,...sibling])]));}const root=hex(h).slice(2).toLowerCase();const ok=root===String(result.merkleRoot).replace(/^0x/,"").toLowerCase();let chainCheck="API Merkle root mismatch";let blockTime="chưa xác nhận";if(result.txid){setVerifyLink(`https://mempool.space/signet/tx/${result.txid}`);try{const tx=await fetch(`https://mempool.space/signet/api/tx/${result.txid}`).then(r=>{if(!r.ok)throw Error(`HTTP ${r.status}`);return r.json();});const expected=`48535631${root}`.toLowerCase();const op=tx.vout?.find((o:any)=>String(o.scriptpubkey_asm||"").startsWith("OP_RETURN"));const asmHex=String(op?.scriptpubkey_asm||"").split(/\s+/).slice(1).join("").toLowerCase();const scriptHex=String(op?.scriptpubkey||"").toLowerCase();chainCheck=(asmHex===expected||scriptHex===`6a24${expected}`)?"Signet OP_RETURN khớp":"Signet OP_RETURN không khớp";blockTime=tx.status?.block_time?new Date(tx.status.block_time*1000).toISOString():"chưa xác nhận";}catch{chainCheck="Không truy cập được Mempool Signet (CORS/offline); dùng link explorer bên dưới.";}}setVerifyResult(`${ok?"Merkle proof hợp lệ":"Merkle proof sai"} · ${chainCheck} · block time ${blockTime} · tx ${result.txid||"—"}`);}catch(e){setVerifyResult(String(e));}}
  async function backup(){if(!account.address)return;try{download(await exportBackupFile(account.address),"hoso-x25519-backup.json");}catch(e){setNotice(String(e));}}
  async function restore(e:React.ChangeEvent<HTMLInputElement>){const f=e.target.files?.[0];if(!f||!account.address)return;const pass=prompt("Mật khẩu backup");if(!pass)return;try{const restored=await restoreBackupFile(account.address,f,pass);setIdentity(restored);const publicKey=hex(restored.publicRaw);const signature=await signTypedDataAsync({domain:{name:"HoSo Encryption Key",version:"1",chainId},types:{EncryptionPublicKey:[{name:"publicKey",type:"bytes32"}]},primaryType:"EncryptionPublicKey",message:{publicKey}});await api("/users/me/key",{method:"PUT",body:json({publicKey,signature})});setNotice("Đã khôi phục private/public key và lưu CryptoKey không xuất được vào IndexedDB.");}catch(err){setNotice(String(err));}}
  return <main><header><div><p className="eyebrow">HỒ SƠ SỐ</p><h1>Tủ hồ sơ</h1></div><section className="wallet">{account.status==="connected"?<><span>{account.address}</span><button onClick={()=>disconnect()}>Ngắt ví</button></>:<button onClick={()=>connect({connector:connectors[0]})}>Kết nối MetaMask</button>}{account.status==="connected"&&<button onClick={login} disabled={busy||account.chainId!==chainId}>{account.chainId!==chainId?`Đổi sang ${chainId}`:jwt?"Đăng nhập lại":"Đăng nhập SIWE"}</button>}<button className="quiet" onClick={()=>{clearSession();setJwt(null);setIdentity(undefined);}}>Đăng xuất</button></section></header>
    <nav>{[["vault","Tủ hồ sơ"],["share","Chia sẻ"],["verify","Xác minh"],["hd","Ví HD demo"]].map(([v,l])=><button className="quiet" onClick={()=>setTab(v)} key={v}>{l}</button>)}</nav>{notice&&<div className="notice">{notice}</div>}{pendingTx&&<button onClick={retryTx}>Thử lại giao dịch</button>}
    {tab==="vault"&&<><div className="grid"><article className="panel"><h2>Khóa tài khoản</h2><button onClick={backup}>Tải backup khóa</button><label>Khôi phục backup<input type="file" onChange={restore}/></label><small>Private key không được gửi lên API.</small></article><article className="panel"><h2>Tạo thư mục</h2><label>Tên<input value={folderName} onChange={e=>setFolderName(e.target.value)}/></label><label>Loại<select value={folderType} onChange={e=>setFolderType(e.target.value as RecordType)}>{recordTypes.map(x=><option key={x}>{x}</option>)}</select></label><button disabled={!jwt||busy} onClick={createFolder}>Tạo thư mục</button></article><article className="panel"><h2>Tải hồ sơ</h2><form onSubmit={upload}><select value={type} onChange={e=>{setType(e.target.value as RecordType);setMeta({});}}>{recordTypes.map(x=><option key={x}>{x}</option>)}</select>{metadataFields[type].map(f=><label key={f.key}>{f.label}<input required type={f.type||"text"} value={meta[f.key]||""} onChange={e=>setMeta({...meta,[f.key]:e.target.value})}/></label>)}<input type="file" onChange={e=>setFile(e.target.files?.[0])}/><button disabled={!jwt||busy}>Mã hóa, upload, đăng ký</button></form></article></div><section className="records"><input placeholder="Tìm kiếm" value={q} onChange={e=>{setPage(1);setQ(e.target.value)}}/><button onClick={()=>void refresh()}>Tải lại</button>{items.map(x=><article className="record" key={x.id}><strong>{x.metadata.title||x.id}</strong><span>{x.versions[0]?.status||"PENDING"}</span><button onClick={()=>void openRecord(x)}>Xác minh và giải mã</button></article>)}<button disabled={page<=1} onClick={()=>setPage(page-1)}>Trước</button><span>Trang {page} · {total} hồ sơ</span><button disabled={page*10>=total} onClick={()=>setPage(page+1)}>Sau</button></section></>}
    {tab==="share"&&<section className="panel"><h2>Chia sẻ / thu hồi</h2><label>Địa chỉ nhận<input value={recipient} onChange={e=>setRecipient(e.target.value)}/></label><label>Loại<select value={targetType} onChange={e=>setTargetType(e.target.value as any)}><option value="DOCUMENT">Hồ sơ</option><option value="FOLDER">Thư mục</option></select></label><label>ID<input value={target} onChange={e=>setTarget(e.target.value)}/></label><label>Quyền<select value={role} onChange={e=>setRole(Number(e.target.value) as 1|2)}><option value="1">VIEW</option><option value="2">EDIT</option></select></label><label>Hết hạn<input type="datetime-local" value={expiry} onChange={e=>setExpiry(e.target.value)}/></label><button onClick={share}>Chia sẻ</button><button onClick={revoke}>Thu hồi</button><p>Cảnh báo: dữ liệu đã tải không lấy lại được. Thu hồi file không xóa quyền thư mục.</p></section>}
    {tab==="verify"&&<section className="panel"><h2>Xác minh bản mã</h2><input type="file" onChange={e=>setVerifyFile(e.target.files?.[0])}/><button onClick={verify}>Tính hash và xác minh</button><p>{verifyResult}</p>{verifyLink&&<p><a href={verifyLink} target="_blank" rel="noreferrer">Mở giao dịch trên Mempool Signet</a></p>}</section>}
    {tab==="hd"&&<section className="panel"><h2>Demo ví HD</h2><strong>Không nhập seed thật.</strong><p>Adapter đang chờ module ví HD từ packages/shared hoặc packages/contracts. Chưa có thuật toán seed/BIP-39/BIP-32 trong frontend.</p></section>}
  </main>;
}
createRoot(document.getElementById("root")!).render(<WagmiProvider config={config}><QueryClientProvider client={queryClient}><App/></QueryClientProvider></WagmiProvider>);

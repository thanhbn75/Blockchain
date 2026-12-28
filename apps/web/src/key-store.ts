import { encryptPrivateKeyBackup, restorePrivateKeyBackup } from "@hoso/crypto";

const DB_NAME = "hoso-user-keys";
const STORE = "wallet-keys";
export type Identity = { privateKey: CryptoKey; publicKey: CryptoKey; publicRaw: Uint8Array };
const toB64 = (v: Uint8Array) => btoa(Array.from(v, x => String.fromCharCode(x)).join(""));
const fromB64 = (v: string) => Uint8Array.from(atob(v), x => x.charCodeAt(0));
const toHex = (v: Uint8Array) => `0x${Array.from(v,x=>x.toString(16).padStart(2,"0")).join("")}`;
function dbOpen(): Promise<IDBDatabase> { return new Promise((resolve,reject)=>{const r=indexedDB.open(DB_NAME,1);r.onupgradeneeded=()=>r.result.createObjectStore(STORE);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}); }
async function store(address:string, identity:Identity, backup?:Uint8Array) {
  const db=await dbOpen(); await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).put({privateKey:identity.privateKey,publicKey:identity.publicKey,publicRaw:identity.publicRaw,backup:backup?toB64(backup):undefined},address.toLowerCase());tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});db.close();
}
export async function saveIdentity(address:string,pair:CryptoKeyPair,password:string):Promise<Identity>{
  const privateDer=await crypto.subtle.exportKey("pkcs8",pair.privateKey);
  const privateKey=await crypto.subtle.importKey("pkcs8",privateDer,{name:"X25519"},false,["deriveBits"]);
  const publicRaw=new Uint8Array(await crypto.subtle.exportKey("raw",pair.publicKey));
  // wrapKeyForRecipient exports the public key to derive the HKDF salt.
  // Keep only the user private key non-extractable in IndexedDB.
  const publicKey=await crypto.subtle.importKey("raw",publicRaw,{name:"X25519"},true,[]);
  const identity={privateKey,publicKey,publicRaw};
  const backup=await encryptPrivateKeyBackup(pair.privateKey,password);
  await store(address,identity,backup);
  return identity;
}
export async function loadIdentity(address:string):Promise<Identity|undefined>{
  const db=await dbOpen();const value=await new Promise<any>((resolve,reject)=>{const r=db.transaction(STORE).objectStore(STORE).get(address.toLowerCase());r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});db.close();
  if(!value)return;
  if (!value.publicRaw) throw new Error("IndexedDB key record is missing the stored raw public key; restore the account backup.");
  const publicRaw=new Uint8Array(value.publicRaw);
  const publicKey=await crypto.subtle.importKey("raw",publicRaw,{name:"X25519"},true,[]);
  return {privateKey:value.privateKey,publicKey,publicRaw};
}
export async function exportBackupFile(address:string):Promise<Blob>{
  const db=await dbOpen();const value=await new Promise<any>((resolve,reject)=>{const r=db.transaction(STORE).objectStore(STORE).get(address.toLowerCase());r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});db.close();
  if(!value?.backup)throw new Error("Chưa có backup. Khi tạo khóa lần đầu cần đặt mật khẩu backup.");
  return new Blob([JSON.stringify({format:"HSV-X25519-BACKUP-1",publicKey:toHex(new Uint8Array(value.publicRaw)),encryptedPrivateKey:value.backup,iterations:600000},null,2)],{type:"application/json"});
}
export async function restoreBackupFile(address:string,file:File,password:string):Promise<Identity>{
  const data=JSON.parse(await file.text());if(data.format!=="HSV-X25519-BACKUP-1"||!/^0x[\da-fA-F]{64}$/.test(data.publicKey))throw new Error("File backup không hợp lệ.");
  const privateKey=await restorePrivateKeyBackup(fromB64(data.encryptedPrivateKey),password);
  const publicRaw=Uint8Array.from(data.publicKey.slice(2).match(/../g)!, (x: string) => parseInt(x,16));
  const publicKey=await crypto.subtle.importKey("raw",publicRaw,{name:"X25519"},true,[]);
  const identity={privateKey,publicKey,publicRaw};await store(address,identity,fromB64(data.encryptedPrivateKey));return identity;
}

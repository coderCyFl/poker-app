import type { Card } from "./cards";

export type SealedBlob = {
  wrappedKey: string;
  iv: string;
  data: string;
};

export type DealerBundle = {
  deck: Card[];
  hands: Record<string, Card[]>;
};

const KEY_STORE = "poker-room-keypair";

function bytesToB64(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const b of view) binary += String.fromCharCode(b);
  return btoa(binary);
}

function b64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

type StoredPair = { publicKey: JsonWebKey; privateKey: JsonWebKey };

async function generatePair(): Promise<StoredPair> {
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSA-OAEP",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["encrypt", "decrypt"],
  );
  const publicKey = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const privateKey = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { publicKey, privateKey };
}

export async function loadRoomKeyPair(): Promise<StoredPair> {
  if (typeof localStorage !== "undefined") {
    const raw = localStorage.getItem(KEY_STORE);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as StoredPair;
        if (parsed.publicKey && parsed.privateKey) return parsed;
      } catch {
        // regenerate
      }
    }
  }
  const created = await generatePair();
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(KEY_STORE, JSON.stringify(created));
  }
  return created;
}

async function importPublic(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey("jwk", jwk, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
}

async function importPrivate(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey("jwk", jwk, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
}

export async function sealJson(value: unknown, publicJwk: JsonWebKey): Promise<SealedBlob> {
  const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(value));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, encoded);
  const rawAes = await crypto.subtle.exportKey("raw", aes);
  const pub = await importPublic(publicJwk);
  const wrapped = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pub, rawAes);
  return {
    wrappedKey: bytesToB64(wrapped),
    iv: bytesToB64(iv),
    data: bytesToB64(data),
  };
}

export async function openJson<T>(blob: SealedBlob, privateJwk: JsonWebKey): Promise<T> {
  const priv = await importPrivate(privateJwk);
  const rawAes = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, priv, b64ToBytes(blob.wrappedKey));
  const aes = await crypto.subtle.importKey("raw", rawAes, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(blob.iv) }, aes, b64ToBytes(blob.data));
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

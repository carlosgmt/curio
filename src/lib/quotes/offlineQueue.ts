export interface PendingQuoteItem {
  id: string;
  createdAt: string;
  spokenAt: string;
  mode: "audio" | "text";
  audioBlob?: Blob;
  audioMime?: string;
  audioExt?: string;
  keepAudio?: boolean;
  quoteText?: string;
  context?: string;
  speaker?: string;
  language?: string;
  lat?: number | null;
  lng?: number | null;
  captureChannel: string;
}

const DB_NAME = "curio-msaid-outbox";
const DB_VERSION = 1;
const STORE_NAME = "pending";

export function isLikelyOfflineError(err: unknown, status?: number): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (status === 0 || status === 502 || status === 503 || status === 504) return true;
  if (err instanceof TypeError) return true;
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    if (msg.includes("failed to fetch") || msg.includes("network") || msg.includes("offline")) {
      return true;
    }
  }
  return false;
}

function openOutboxDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB"));
  });
}

export async function enqueuePendingQuote(item: PendingQuoteItem): Promise<void> {
  const db = await openOutboxDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Failed to enqueue quote"));
    });
  } finally {
    db.close();
  }
}

export async function listPendingQuotes(): Promise<PendingQuoteItem[]> {
  if (typeof indexedDB === "undefined") return [];
  const db = await openOutboxDb();
  try {
    return await new Promise<PendingQuoteItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (req.result || []) as PendingQuoteItem[];
        items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        resolve(items);
      };
      req.onerror = () => reject(req.error || new Error("Failed to list pending quotes"));
    });
  } finally {
    db.close();
  }
}

export async function removePendingQuote(id: string): Promise<void> {
  const db = await openOutboxDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Failed to remove pending quote"));
    });
  } finally {
    db.close();
  }
}

export async function flushPendingQuotes(
  fetchFn: (path: string, init?: RequestInit) => Promise<Response>
): Promise<{ synced: number; remaining: number }> {
  const items = await listPendingQuotes();
  if (items.length === 0) return { synced: 0, remaining: 0 };

  let synced = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    try {
      let res: Response;
      if (item.mode === "audio" && item.audioBlob) {
        const form = new FormData();
        const file = new File([item.audioBlob], `quote${item.audioExt || ".webm"}`, {
          type: item.audioMime || "audio/webm",
        });
        form.append("audio", file);
        form.append("mode", "save");
        form.append("keepAudio", item.keepAudio ? "1" : "0");
        form.append("spokenAt", item.spokenAt);
        form.append("captureChannel", item.captureChannel || "voice_pwa");
        if (item.language) form.append("language", item.language);
        if (typeof item.lat === "number" && typeof item.lng === "number") {
          form.append("lat", String(item.lat));
          form.append("lng", String(item.lng));
        }
        res = await fetchFn("/api/v1/capture/quote", { method: "POST", body: form });
      } else {
        res = await fetchFn("/api/v1/capture/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            quoteText: item.quoteText || "",
            context: item.context || "",
            speaker: item.speaker || "Matilda",
            spokenAt: item.spokenAt,
            lat: typeof item.lat === "number" ? item.lat : undefined,
            lng: typeof item.lng === "number" ? item.lng : undefined,
            captureChannel: item.captureChannel || "direct_text",
          }),
        });
      }

      if (res.ok) {
        await removePendingQuote(item.id);
        synced += 1;
        continue;
      }

      if (res.status === 401 || res.status === 502 || res.status === 503 || res.status === 504) {
        break;
      }
      // For unexpected 4xx errors stop as well so user data is never silently dropped
      break;
    } catch {
      break;
    }
  }

  return { synced, remaining: items.length - synced };
}

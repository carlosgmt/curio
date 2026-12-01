import { V2_EMBEDDING_CHUNK_SIZE, V2_EMBEDDING_MODEL } from "@/lib/search/v2-constants";

export function resolveOllamaBaseUrl(): string {
  if (process.env.OLLAMA_EMBED_URL) {
    return process.env.OLLAMA_EMBED_URL.replace(/\/+$/, "");
  }
  if (process.env.OLLAMA_BASE_URL) {
    return process.env.OLLAMA_BASE_URL.replace(/\/v1\/?$/, "").replace(/\/+$/, "");
  }
  return "http://127.0.0.1:11434";
}

export function normalizeVector(vec: Float32Array): Float32Array {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];
  const norm = Math.sqrt(sum) || 1;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) out[i] = vec[i] / norm;
  return out;
}

export interface EmbedOptions {
  model?: string;
  keepAlive?: string | number;
  chunkSize?: number;
}

export interface BlurbInput {
  title: string;
  kind: string;
  subtype?: string | null;
  brandOrCreator?: string | null;
  summary?: string | null;
}

export interface OllamaEmbedClient {
  embedTexts(texts: string[], opts?: EmbedOptions): Promise<Float32Array[]>;
  releaseModel(model?: string): Promise<void>;
  generateConceptBlurb(item: BlurbInput, opts?: { model?: string; keepAlive?: string | number }): Promise<string | null>;
}

const STUB_SUMMARY_RE = /^[^·]{1,40}\s·\s[a-z0-9_]+$/i;
const DESCRIPTIVE_TITLE_RE = /\b(jacket|shirt|pants|book|film|movie|recipe|cafe|restaurant|hotel|mount|bag|pedal|saddle|handlebar|bike|bicycle)\b/i;

/**
 * Identifies sparse or cryptic model-code items (e.g. "FLYER Gotour4/5 RN(keine)",
 * "Tacx Flow Smart", "Mudhugger Gravel", "Garmin Edge 530 - GPS-Fahrradcomputer")
 * that benefit from a 1-sentence index-time concept blurb.
 */
export function needsConceptBlurb(item: BlurbInput): boolean {
  const summary = (item.summary ?? "").trim();
  const hasRealSummary = summary.length >= 25 && !STUB_SUMMARY_RE.test(summary);
  if (hasRealSummary) return false;

  if (item.kind === "product" || item.kind === "software") {
    const title = item.title.trim();
    if (title.length <= 45 && !DESCRIPTIVE_TITLE_RE.test(title)) {
      return true;
    }
    if (/[A-Z]{2,}[-_/]?\d+|\d+[-_/][A-Z]+|GPS-|[A-Z][a-z]+-[A-Z]/.test(title)) {
      return true;
    }
  }
  return false;
}

export function createOllamaClient(opts?: {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): OllamaEmbedClient {
  const baseUrl = (opts?.baseUrl ?? resolveOllamaBaseUrl()).replace(/\/+$/, "");
  const fetchFn = opts?.fetchFn ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? 15000;

  return {
    async embedTexts(texts: string[], embedOpts?: EmbedOptions): Promise<Float32Array[]> {
      if (texts.length === 0) return [];
      const model = embedOpts?.model ?? V2_EMBEDDING_MODEL;
      const keepAlive = embedOpts?.keepAlive ?? "10m";
      const chunkSize = Math.max(1, Math.min(embedOpts?.chunkSize ?? V2_EMBEDDING_CHUNK_SIZE, 32));

      const results: Float32Array[] = [];
      for (let i = 0; i < texts.length; i += chunkSize) {
        const chunk = texts.slice(i, i + chunkSize);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetchFn(`${baseUrl}/api/embed`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              model,
              input: chunk,
              truncate: true,
              keep_alive: keepAlive,
            }),
            signal: controller.signal,
          });
          if (!res.ok) {
            const body = await res.text().catch(() => "");
            throw new Error(`Ollama /api/embed ${res.status}: ${body}`);
          }
          const data = (await res.json()) as { embeddings?: number[][] };
          if (!Array.isArray(data.embeddings) || data.embeddings.length !== chunk.length) {
            throw new Error(`Ollama /api/embed returned unexpected embeddings length`);
          }
          for (const arr of data.embeddings) {
            results.push(normalizeVector(new Float32Array(arr)));
          }
        } finally {
          clearTimeout(timer);
        }
      }
      return results;
    },

    async releaseModel(model = V2_EMBEDDING_MODEL): Promise<void> {
      try {
        await fetchFn(`${baseUrl}/api/embed`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model, input: "", keep_alive: 0 }),
          signal: AbortSignal.timeout(2500),
        });
      } catch {
        // Non-fatal cleanup
      }
    },

    async generateConceptBlurb(
      item: BlurbInput,
      genOpts?: { model?: string; keepAlive?: string | number }
    ): Promise<string | null> {
      const model = genOpts?.model ?? "gemma4:12b-it-qat";
      const keepAlive = genOpts?.keepAlive ?? "2m";
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30000);
      try {
        const prompt = `In one short plain English sentence (max 18 words, no markdown), describe what this item is and its category/use case: "${item.title}"${item.brandOrCreator ? ` by ${item.brandOrCreator}` : ""} (${item.subtype ?? item.kind}).`;
        const res = await fetchFn(`${baseUrl}/api/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            prompt,
            stream: false,
            keep_alive: keepAlive,
          }),
          signal: controller.signal,
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { response?: string };
        const text = (data.response ?? "").trim().replace(/\s+/g, " ");
        return text ? text.slice(0, 220) : null;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

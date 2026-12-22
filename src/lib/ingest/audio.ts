export interface AudioTranscriptionResult {
  text: string;
  language?: string;
  durationSeconds?: number;
  m4aBuffer?: Buffer;
}

export interface TranscribeAudioOptions {
  fetchFn?: typeof fetch;
  filename?: string;
  language?: string;
  transcodeM4a?: boolean;
  timeoutMs?: number;
}

export class AudioTranscriptionUnavailableError extends Error {
  statusCode: number;
  constructor(message = "Speech transcription service is offline. Use browser voice dictation instead.") {
    super(message);
    this.name = "AudioTranscriptionUnavailableError";
    this.statusCode = 503;
  }
}

function defaultFilenameForMime(mimeType: string): string {
  const m = mimeType.toLowerCase();
  if (m.includes("mp4") || m.includes("m4a")) return "recording.m4a";
  if (m.includes("ogg") || m.includes("opus")) return "recording.opus";
  if (m.includes("webm")) return "recording.webm";
  if (m.includes("mpeg") || m.includes("mp3")) return "recording.mp3";
  if (m.includes("aac")) return "recording.aac";
  return "recording.wav";
}

export async function transcribeAudio(
  audioBuffer: Buffer | Uint8Array,
  mimeType: string = "audio/wav",
  options?: TranscribeAudioOptions
): Promise<AudioTranscriptionResult> {
  if (!audioBuffer || audioBuffer.byteLength === 0) {
    throw new Error("Empty audio payload");
  }
  const fetchFn = options?.fetchFn ?? fetch;
  const whisperUrl = process.env.WHISPER_URL || "http://127.0.0.1:8080/inference";
  const timeoutMs = options?.timeoutMs ?? 45000;
  const filename = options?.filename || defaultFilenameForMime(mimeType);

  try {
    const formData = new FormData();
    const blob = new Blob([new Uint8Array(audioBuffer)], { type: mimeType });
    formData.append("file", blob, filename);
    formData.append("temperature", "0.0");
    formData.append("response_format", "json");
    if (options?.language) {
      formData.append("language", options.language);
    }
    if (options?.transcodeM4a) {
      formData.append("transcode_m4a", "1");
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    const res = await fetchFn(whisperUrl, {
      method: "POST",
      body: formData,
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (res.ok) {
      const data = await res.json();
      const text = (data.text || data.transcription || "").trim();
      if (!text) {
        throw new AudioTranscriptionUnavailableError("No speech detected in audio recording.");
      }
      const m4aBuffer =
        typeof data.m4a_base64 === "string" && data.m4a_base64.length > 0
          ? Buffer.from(data.m4a_base64, "base64")
          : undefined;
      return {
        text,
        language: typeof data.language === "string" ? data.language : undefined,
        durationSeconds: typeof data.duration === "number" ? data.duration : undefined,
        ...(m4aBuffer ? { m4aBuffer } : {}),
      };
    }
  } catch (err) {
    if (err instanceof AudioTranscriptionUnavailableError) {
      throw err;
    }
  }

  throw new AudioTranscriptionUnavailableError();
}

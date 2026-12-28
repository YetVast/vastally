import { createWorker, type Worker } from "tesseract.js";
import { HttpError } from "@/lib/errors";

const isServer = typeof window === "undefined";
/** A browser may first have to download the language data over a slow connection. */
const TIMEOUT_MS = isServer ? 50_000 : 180_000;

let startingWorker: Promise<Worker> | null = null;

/** Starting the text recognition takes seconds, so one worker is kept for all pictures. */
function getWorker(): Promise<Worker> {
  startingWorker ??= createWorker("eng", undefined, {
    // Without this, a picture that cannot be read would stop the whole server.
    errorHandler: (error: unknown) => console.error("Text recognition failed:", error),
    // Everything comes from the app itself. Without this a browser would run what a public
    // server on the internet sends it, on pages that show candidates' data.
    ...(isServer
      ? { cachePath: `${process.cwd()}/public/ocr`, cacheMethod: "readOnly" }
      : {
          workerPath: new URL("tesseract.js/dist/worker.min.js", import.meta.url).href,
          workerBlobURL: false,
          corePath: new URL(
            "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
            import.meta.url
          ).href,
          langPath: `${window.location.origin}/ocr`,
          gzip: false,
        }),
  }).catch((error: unknown) => {
    startingWorker = null;
    throw error;
  });
  return startingWorker;
}

/** Reads the text in a picture, and says how sure the recognition is of it (0 to 100). */
export async function readImageText(
  image: Buffer | HTMLCanvasElement
): Promise<{ text: string; confidence: number }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const worker = getWorker();
  try {
    const { data } = await Promise.race([
      worker.then((ready) => ready.recognize(image)),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Text recognition took too long.")), TIMEOUT_MS);
      }),
    ]);
    return { text: data.text.trim(), confidence: Math.round(data.confidence) };
  } catch (error) {
    // A worker that broke down never answers again, so the next picture gets a new one.
    if (startingWorker === worker) startingWorker = null;
    void worker.then((broken) => broken.terminate()).catch(() => {});
    console.error("Could not read the text of a picture:", error);
    throw new HttpError(
      422,
      "The text in this picture could not be read. Please try a clearer picture, or paste the text.",
      "EXTRACTION_FAILED"
    );
  } finally {
    clearTimeout(timer);
  }
}

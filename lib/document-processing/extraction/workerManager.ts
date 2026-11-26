import Tesseract, { createWorker, Worker } from "tesseract.js";

let activeWorker: Worker | null = null;
let initializingPromise: Promise<Worker> | null = null;

/**
 * Retrieves a reusable Tesseract OCR worker, initializing it lazily.
 * Reusing workers avoids thread exhaustion and memory leakage.
 */
export async function getOcrWorker(): Promise<Worker> {
  if (activeWorker) {
    return activeWorker;
  }

  if (initializingPromise) {
    return initializingPromise;
  }

  initializingPromise = (async () => {
    try {
      const worker = await createWorker("eng");
      activeWorker = worker;
      return worker;
    } finally {
      initializingPromise = null;
    }
  })();

  return initializingPromise;
}

/**
 * Safely terminates the cached OCR worker and releases system resources.
 */
export async function terminateOcrWorker(): Promise<void> {
  if (activeWorker) {
    try {
      await activeWorker.terminate();
    } catch (err) {
      console.warn("Error terminating Tesseract worker:", err);
    } finally {
      activeWorker = null;
    }
  }
}

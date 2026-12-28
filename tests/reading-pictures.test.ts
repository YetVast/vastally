import fs from "fs/promises";
import { expect, it, vi } from "vitest";
import { readDocument } from "@/lib/document-processing/extraction/readDocument";

const read = (buffer: Buffer) => readDocument({ buffer, kind: "image", fileName: "biodata.png" });

it("reads the text in a picture without the internet, also after one that is broken", async () => {
  const fetched = vi.spyOn(globalThis, "fetch");
  vi.spyOn(console, "error").mockImplementation(() => {});
  const picture = await fs.readFile("tests/fixtures/biodata.png");
  await expect(read(picture.subarray(0, 60))).rejects.toMatchObject({
    status: 422,
    code: "EXTRACTION_FAILED",
  });
  const { text, method, warnings } = await read(picture);
  expect(text).toContain("Name: Kavya Rao");
  expect(text).toContain("Date of Birth: 14-05-1996");
  expect({ method, warnings }).toEqual({ method: "ocr", warnings: [] });
  expect(fetched).not.toHaveBeenCalled();
}, 30_000);

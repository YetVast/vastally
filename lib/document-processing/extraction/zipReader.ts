import zlib from "zlib";

const MAX_ZIP_ENTRIES = 200;
const MAX_ENTRY_UNCOMPRESSED_BYTES = 10 * 1024 * 1024; // 10 MB per XML entry
const MAX_TOTAL_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MB total

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;

export interface ZipEntryMeta {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

/**
 * Finds the End of Central Directory (EOCD) offset in a ZIP buffer.
 */
function findEocdOffset(buf: Buffer): number {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIGNATURE) {
      return i;
    }
  }
  return -1;
}

/**
 * Minimal, zero-dependency server-side ZIP reader supporting Stored (0) and Deflate (8)
 * entries using Node's built-in `zlib`. Enforces strict entry-count and decompression caps
 * to protect against zip bombs and malformed archives.
 */
export function listAndReadZipEntries(
  input: Uint8Array | Buffer,
  filter?: (entryName: string) => boolean
): Map<string, Buffer> {
  const buf = Buffer.isBuffer(input)
    ? input
    : Buffer.from(input.buffer, input.byteOffset, input.byteLength);

  if (buf.length < 22) {
    throw new Error("Invalid or truncated Office Open XML archive.");
  }

  const eocdOffset = findEocdOffset(buf);
  if (eocdOffset < 0) {
    throw new Error("Invalid ZIP archive: end-of-central-directory record not found.");
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);

  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new Error(
      `Archive contains too many entries (${totalEntries}; maximum allowed is ${MAX_ZIP_ENTRIES}).`
    );
  }
  if (centralDirOffset >= buf.length) {
    throw new Error("Invalid ZIP archive: central directory offset out of bounds.");
  }

  const entries: ZipEntryMeta[] = [];
  let offset = centralDirOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (offset + 46 > buf.length) {
      throw new Error("Invalid ZIP archive: truncated central directory entry.");
    }
    if (buf.readUInt32LE(offset) !== CENTRAL_DIR_SIGNATURE) {
      throw new Error("Invalid ZIP archive: corrupted central directory signature.");
    }
    const compressionMethod = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const uncompressedSize = buf.readUInt32LE(offset + 24);
    const fileNameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localHeaderOffset = buf.readUInt32LE(offset + 42);

    const nameEnd = offset + 46 + fileNameLen;
    if (nameEnd > buf.length) {
      throw new Error("Invalid ZIP archive: truncated entry filename.");
    }
    const name = buf.subarray(offset + 46, nameEnd).toString("utf8");
    offset = nameEnd + extraLen + commentLen;

    if (name.includes("..")) {
      throw new Error("Invalid ZIP archive: unsafe relative entry path detected.");
    }

    if (!filter || filter(name)) {
      entries.push({
        name,
        compressionMethod,
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
      });
    }
  }

  const result = new Map<string, Buffer>();
  let totalDecompressed = 0;

  for (const entry of entries) {
    if (entry.uncompressedSize > MAX_ENTRY_UNCOMPRESSED_BYTES) {
      throw new Error(
        `Archive entry "${entry.name}" exceeds maximum allowed uncompressed size.`
      );
    }

    const lh = entry.localHeaderOffset;
    if (lh + 30 > buf.length || buf.readUInt32LE(lh) !== LOCAL_FILE_SIGNATURE) {
      throw new Error(`Invalid ZIP archive: corrupted local header for "${entry.name}".`);
    }
    const lhNameLen = buf.readUInt16LE(lh + 26);
    const lhExtraLen = buf.readUInt16LE(lh + 28);
    const dataStart = lh + 30 + lhNameLen + lhExtraLen;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > buf.length) {
      throw new Error(`Invalid ZIP archive: truncated payload for "${entry.name}".`);
    }
    const compressedSlice = buf.subarray(dataStart, dataEnd);

    let uncompressed: Buffer;
    if (entry.compressionMethod === 0) {
      uncompressed = Buffer.from(compressedSlice);
    } else if (entry.compressionMethod === 8) {
      uncompressed = zlib.inflateRawSync(compressedSlice, {
        maxOutputLength: MAX_ENTRY_UNCOMPRESSED_BYTES,
      });
    } else {
      throw new Error(
        `Unsupported ZIP compression method (${entry.compressionMethod}) for "${entry.name}".`
      );
    }

    totalDecompressed += uncompressed.length;
    if (totalDecompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error("Archive uncompressed content exceeds maximum allowed size limit.");
    }

    result.set(entry.name, uncompressed);
  }

  return result;
}

/**
 * Decodes standard XML character entities safely (no external DTD/entity expansion).
 */
export function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : "";
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : "";
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

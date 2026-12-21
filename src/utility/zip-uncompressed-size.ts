/**
 * Uncompressed size of the files inside a ZIP, matching upload's
 * Utility.calculateTotalSize: directory entries are skipped, and the sizes
 * come from the central directory rather than the compressed bytes.
 *
 * Only the end of the archive and the central directory are read, so a
 * multi-gigabyte dataset is not downloaded just to learn this total.
 */

const EOCD_SIGNATURE = 0x06054b50;
const ZIP64_EOCD_SIGNATURE = 0x06064b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const ZIP64_EXTRA_ID = 0x0001;
const EOCD_MIN_LENGTH = 22;
const ZIP64_LOCATOR_LENGTH = 20;
const MAX_ZIP_COMMENT = 65535;
const UINT16_MAX = 0xffff;
const UINT32_MAX = 0xffffffff;

export type ZipRangeReader = (offset: number, length: number) => Promise<Buffer>;

export async function uncompressedZipSizeBytes(zipSize: number, readRange: ZipRangeReader): Promise<number> {
    if (zipSize < EOCD_MIN_LENGTH) {
        throw new Error("Not a zip file");
    }

    const tailLength = Math.min(zipSize, EOCD_MIN_LENGTH + MAX_ZIP_COMMENT);
    const tailOffset = zipSize - tailLength;
    const tail = await readRange(tailOffset, tailLength);
    const eocdIndex = findSignatureFromEnd(tail, EOCD_SIGNATURE);
    if (eocdIndex < 0) {
        throw new Error("Zip end of central directory was not found");
    }

    let entryCount = tail.readUInt16LE(eocdIndex + 10);
    let centralDirectorySize = tail.readUInt32LE(eocdIndex + 12);
    let centralDirectoryOffset = tail.readUInt32LE(eocdIndex + 16);

    if (entryCount === UINT16_MAX || centralDirectorySize === UINT32_MAX || centralDirectoryOffset === UINT32_MAX) {
        const zip64 = await readZip64Directory(zipSize, tail, tailOffset, eocdIndex, readRange);
        entryCount = zip64.entryCount;
        centralDirectorySize = zip64.centralDirectorySize;
        centralDirectoryOffset = zip64.centralDirectoryOffset;
    }

    if (centralDirectoryOffset + centralDirectorySize > zipSize) {
        throw new Error("Zip central directory is outside the file");
    }

    const centralDirectory = centralDirectorySize === 0
        ? Buffer.alloc(0)
        : await readRange(centralDirectoryOffset, centralDirectorySize);
    return sumCentralDirectory(centralDirectory, entryCount);
}

async function readZip64Directory(
    zipSize: number,
    tail: Buffer,
    tailOffset: number,
    eocdIndex: number,
    readRange: ZipRangeReader,
): Promise<{ entryCount: number; centralDirectorySize: number; centralDirectoryOffset: number }> {
    const eocdOffset = tailOffset + eocdIndex;
    if (eocdOffset < ZIP64_LOCATOR_LENGTH) {
        throw new Error("Zip64 locator was not found");
    }
    const locatorOffset = eocdOffset - ZIP64_LOCATOR_LENGTH;
    const locator = locatorOffset >= tailOffset
        ? tail.subarray(locatorOffset - tailOffset, locatorOffset - tailOffset + ZIP64_LOCATOR_LENGTH)
        : await readRange(locatorOffset, ZIP64_LOCATOR_LENGTH);
    if (locator.readUInt32LE(0) !== ZIP64_LOCATOR_SIGNATURE) {
        throw new Error("Zip64 locator was not found");
    }

    const zip64Offset = Number(locator.readBigUInt64LE(8));
    if (zip64Offset < 0 || zip64Offset + 56 > zipSize) {
        throw new Error("Zip64 end of central directory is outside the file");
    }
    const zip64 = await readRange(zip64Offset, 56);
    if (zip64.readUInt32LE(0) !== ZIP64_EOCD_SIGNATURE) {
        throw new Error("Zip64 end of central directory was not found");
    }
    return {
        entryCount: Number(zip64.readBigUInt64LE(32)),
        centralDirectorySize: Number(zip64.readBigUInt64LE(40)),
        centralDirectoryOffset: Number(zip64.readBigUInt64LE(48)),
    };
}

function sumCentralDirectory(centralDirectory: Buffer, entryCount: number): number {
    let offset = 0;
    let total = 0;
    for (let index = 0; index < entryCount; index++) {
        if (offset + 46 > centralDirectory.length || centralDirectory.readUInt32LE(offset) !== CENTRAL_DIRECTORY_SIGNATURE) {
            throw new Error("Zip central directory is invalid");
        }
        let uncompressedSize = centralDirectory.readUInt32LE(offset + 24);
        const fileNameLength = centralDirectory.readUInt16LE(offset + 28);
        const extraLength = centralDirectory.readUInt16LE(offset + 30);
        const commentLength = centralDirectory.readUInt16LE(offset + 32);
        const headerLength = 46 + fileNameLength + extraLength + commentLength;
        if (offset + headerLength > centralDirectory.length) {
            throw new Error("Zip central directory is invalid");
        }
        const fileName = centralDirectory.subarray(offset + 46, offset + 46 + fileNameLength).toString("utf8");
        if (uncompressedSize === UINT32_MAX) {
            uncompressedSize = zip64UncompressedSize(
                centralDirectory.subarray(offset + 46 + fileNameLength, offset + 46 + fileNameLength + extraLength)
            );
        }
        if (!fileName.endsWith("/")) {
            total += uncompressedSize;
        }
        offset += headerLength;
    }
    return total;
}

function zip64UncompressedSize(extra: Buffer): number {
    let offset = 0;
    while (offset + 4 <= extra.length) {
        const headerId = extra.readUInt16LE(offset);
        const dataSize = extra.readUInt16LE(offset + 2);
        if (offset + 4 + dataSize > extra.length) {
            break;
        }
        if (headerId === ZIP64_EXTRA_ID && dataSize >= 8) {
            return Number(extra.readBigUInt64LE(offset + 4));
        }
        offset += 4 + dataSize;
    }
    throw new Error("Zip64 uncompressed size was not found");
}

function findSignatureFromEnd(buffer: Buffer, signature: number): number {
    for (let index = buffer.length - 4; index >= 0; index--) {
        if (buffer.readUInt32LE(index) === signature) {
            return index;
        }
    }
    return -1;
}

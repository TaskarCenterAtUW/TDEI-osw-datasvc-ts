import AdmZip from "adm-zip";
import { uncompressedZipSizeBytes } from "../../src/utility/zip-uncompressed-size";
import { Utility } from "../../src/utility/utility";

describe("uncompressed zip size", () => {
    const nodes = Buffer.from("{\"type\":\"FeatureCollection\",\"features\":[{\"id\":1}]}");
    const edges = Buffer.from("{\"type\":\"FeatureCollection\",\"features\":[{\"id\":2},{\"id\":3}]}");

    function zipWithEntries(): Buffer {
        const zip = new AdmZip();
        zip.addFile("osw.nodes.geojson", nodes);
        zip.addFile("nested/", Buffer.alloc(0));
        zip.addFile("nested/osw.edges.geojson", edges);
        return zip.toBuffer();
    }

    function rangeReader(zip: Buffer, reads: Array<{ offset: number; length: number }>) {
        return async (offset: number, length: number) => {
            reads.push({ offset, length });
            return zip.subarray(offset, offset + length);
        };
    }

    test("sums the uncompressed files and skips directories", async () => {
        const zip = zipWithEntries();
        const reads: Array<{ offset: number; length: number }> = [];
        const size = await uncompressedZipSizeBytes(zip.length, rangeReader(zip, reads));
        const expected = Utility.calculateTotalSize([{
            originalname: "dataset.zip",
            mimetype: "application/zip",
            buffer: zip,
            size: zip.length,
        } as Express.Multer.File]);

        expect(size).toBe(nodes.length + edges.length);
        expect(size).toBe(expected);
        expect(reads.every((read) => read.offset + read.length <= zip.length)).toBe(true);
    });
});

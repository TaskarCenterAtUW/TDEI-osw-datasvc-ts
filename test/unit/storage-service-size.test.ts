import AdmZip from "adm-zip";
import { Readable } from "stream";
import storageService from "../../src/service/storage-service";

describe("storage dataset size", () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    test("reads the uncompressed zip total from blob ranges, not the zip length", async () => {
        const nodes = Buffer.from("{\"type\":\"FeatureCollection\",\"features\":[1,2,3,4,5]}");
        const zip = new AdmZip();
        zip.addFile("osw.nodes.geojson", nodes);
        const zipBuffer = zip.toBuffer();
        const download = jest.fn(async (offset = 0, count = zipBuffer.length) => ({
            readableStreamBody: Readable.from(zipBuffer.subarray(offset, offset + count)),
        }));
        const getStream = jest.fn();

        jest.spyOn(storageService, "getStorageClient").mockReturnValue({
            getFileFromUrl: jest.fn().mockResolvedValue({
                mimeType: "application/zip",
                getStream,
                _blobClient: {
                    getProperties: jest.fn().mockResolvedValue({ contentLength: zipBuffer.length }),
                    download,
                },
            }),
        } as any);

        const size = await storageService.getFileSizeBytes("https://blob/dataset.zip");

        expect(size).toBe(nodes.length);
        expect(size).not.toBe(zipBuffer.length);
        expect(getStream).not.toHaveBeenCalled();
        expect(download).toHaveBeenCalled();
        expect(download.mock.calls.every((call) => (call[1] ?? zipBuffer.length) < zipBuffer.length || zipBuffer.length < 22 + 65535)).toBe(true);
    });

    test("uses the uncompressed zip total when range reads are unavailable", async () => {
        const nodes = Buffer.from("{\"type\":\"FeatureCollection\",\"features\":[1,2,3,4,5]}");
        const zip = new AdmZip();
        zip.addFile("osw.nodes.geojson", nodes);
        const zipBuffer = zip.toBuffer();

        jest.spyOn(storageService, "getStorageClient").mockReturnValue({
            getFileFromUrl: jest.fn().mockResolvedValue({
                mimeType: "application/zip",
                getStream: jest.fn().mockResolvedValue(Readable.from(zipBuffer)),
            }),
        } as any);

        const size = await storageService.getFileSizeBytes("https://blob/dataset.zip");

        expect(size).toBe(nodes.length);
        expect(size).not.toBe(zipBuffer.length);
    });
});

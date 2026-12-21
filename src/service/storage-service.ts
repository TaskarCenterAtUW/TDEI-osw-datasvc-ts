/**
 * Generic class to store the files in the system
 */
import { randomUUID } from "crypto";
import { Core } from "nodets-ms-core";
import { FileEntity, StorageClient } from "nodets-ms-core/lib/core/storage";
import path from "path";
import { uncompressedZipSizeBytes } from "../utility/zip-uncompressed-size";
import { Utility } from "../utility/utility";

class StorageService {
    storageClient: StorageClient | null | undefined;
    /**
     * Initializes the storage client
     */
    getStorageClient() {
        if (!this.storageClient)
            this.storageClient = Core.getStorageClient();
        return this.storageClient;
    }

    generateRandomUUID(): string {
        return randomUUID().toString();
    }

    /**
     * Gets the storage file name from the full URL
     * @param fullUrl full URL of the file
     * @returns string with the file name
     */
    getStorageFileNameFromUrl(fullUrl: string): string {
        const url = new URL(fullUrl);
        const pathname = url.pathname;
        const filenameWithExtension = pathname.split("/").pop();
        return filenameWithExtension!;
    }

    /**
     * Generates the folder path for the given record
     * @param projectGroupId ID of the  project group
     * @param recordId ID of the record
     * @returns string with path
     */
    getFolderPath(projectGroupId: string, recordId: string): string {
        const today = new Date();
        const year = today.getFullYear();
        const month = today.getMonth() + 1;

        return year + '/' + month + '/' + projectGroupId + '/' + recordId;
    }

    getFormatJobPath(uid: string): string {
        const today = new Date();
        const year = today.getFullYear();
        const month = today.getMonth() + 1;
        return 'jobs/formatting/' + year + '/' + month + '/' + uid;
    }

    getConfidenceJobPath(uid: string): string {
        const today = new Date();
        const year = today.getFullYear();
        const month = today.getMonth() + 1;
        return 'jobs/confidence/' + year + '/' + month + '/' + uid;
    }

    getQualityMetricJobPath(uid: string): string {
        const today = new Date();
        const year = today.getFullYear();
        const month = today.getMonth() + 1;
        return 'jobs/quality-metric/' + year + '/' + month + '/' + uid;
    }

    getQualityReportJobPath(uid: string): string {
        const today = new Date();
        const year = today.getFullYear();
        const month = today.getMonth() + 1;
        return 'jobs/quality-report/' + year + '/' + month + '/' + uid;
    }

    getValidationJobPath(uid: string): string {
        const today = new Date();
        const year = today.getFullYear();
        const month = today.getMonth() + 1;
        return 'jobs/validation/' + year + '/' + month + '/' + uid;
    }

    getConverterJobPath(uid: string): string {
        const today = new Date();
        const year = today.getFullYear();
        const month = today.getMonth() + 1;
        return 'jobs/converter/' + year + '/' + month + '/' + uid;
    }

    /**
     * Upload the file to storage
     * @param filePath File path of the file
     * @param type mimetype of the file
     * @param body Readable stream of the body
     * @param containerName Name of the container. defaults to gtfs-osw
     */
    async uploadFile(filePath: string, type: string = 'application/zip', body: NodeJS.ReadableStream, containerName = 'osw') {
        const container = await this.getStorageClient()?.getContainer(containerName);
        const file = container?.createFile(filePath, type);
        const uploadedEntity = await file?.upload(body);
        return uploadedEntity!.remoteUrl;
    }

    /**
     * Clones a file from one container to another
     * @param fileUrl file url. 
     * @param destinationContainerName Destination container name
     * @param destinationFilePath Destination file path, full path from container root. ex. /path/to/file.txt
     * @returns a promise of the file entity
     */
    async cloneFile(fileUrl: string, destinationContainerName: string, destinationFilePath: string): Promise<FileEntity | undefined> {
        const clonedFileEntity = this.getStorageClient()?.cloneFile(decodeURIComponent(fileUrl), destinationContainerName, decodeURI(destinationFilePath));
        return clonedFileEntity;
    }

    /**
     * Deletes a file from the storage
     * @param fileUrl file url
     */
    async deleteFile(fileUrl: string) {
        const fileEntity = await this.getStorageClient()?.getFileFromUrl(decodeURIComponent(fileUrl));
        await fileEntity?.deleteFile();
    }

    /**
     * Uncompressed size of a stored dataset, matching upload: for a ZIP this is
     * the total of the files inside it, not the ZIP's own byte length. Azure
     * range reads fetch only the ZIP directory, so a multi-gigabyte archive is
     * not downloaded just to learn that total.
     */
    async getFileSizeBytes(fileUrl: string): Promise<number> {
        const decodedUrl = decodeURIComponent(fileUrl);
        const fileEntity = await this.getStorageClient()?.getFileFromUrl(decodedUrl);
        if (!fileEntity) {
            throw new Error("Output file was not found in storage");
        }
        const blobClient = (fileEntity as {
            _blobClient?: {
                getProperties?: () => Promise<{ contentLength?: number }>;
                download?: (offset?: number, count?: number) => Promise<{ readableStreamBody?: NodeJS.ReadableStream }>;
            };
        })._blobClient;
        const fileName = this.getStorageFileNameFromUrl(decodedUrl);
        const isZip = path.extname(fileName).toLowerCase() === ".zip"
            || (fileEntity.mimeType || "").toLowerCase() === "application/zip";

        if (blobClient?.getProperties && blobClient.download) {
            const properties = await blobClient.getProperties();
            const zipSize = properties.contentLength;
            if (typeof zipSize !== "number") {
                throw new Error("Output file size was not available");
            }
            if (!isZip) {
                return zipSize;
            }
            return await uncompressedZipSizeBytes(zipSize, (offset, length) => downloadBlobRange(blobClient, offset, length));
        }

        const buffer = await readStreamBytes(await fileEntity.getStream());
        return Utility.calculateTotalSize([{
            originalname: fileName,
            mimetype: fileEntity.mimeType || (isZip ? "application/zip" : "application/octet-stream"),
            buffer,
            size: buffer.length,
        } as Express.Multer.File]);
    }
}

async function downloadBlobRange(
    blobClient: { download?: (offset?: number, count?: number) => Promise<{ readableStreamBody?: NodeJS.ReadableStream }> },
    offset: number,
    length: number,
): Promise<Buffer> {
    if (!blobClient.download) {
        throw new Error("Blob range download is not available");
    }
    const response = await blobClient.download(offset, length);
    if (!response.readableStreamBody) {
        throw new Error("Blob range download returned no content");
    }
    return readStreamBytes(response.readableStreamBody);
}

async function readStreamBytes(stream: NodeJS.ReadableStream): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}

const storageService: StorageService = new StorageService();
export default storageService;

import { QueryConfig } from "pg";
import { Readable } from "stream";
import dbClient from "../../database/data-source";
import { QueryCriteria } from "../../database/dynamic-update-query";
import { DatasetEntity } from "../../database/entity/dataset-entity";
import { RecordStatus } from "../../model/dataset-get-query-params";
import { TDEIDataType } from "../../model/jobs-get-query-params";
import storageService from "../../service/storage-service";
import path from "path";

export class OrchestratorFunctions {
    public static async backed_service_response_validation(input: any): Promise<any> {
        try {
            if (input.success && input.file_upload_path.length == 0) {
                //Terminate the workflow as no further processing is required
                const where = new Map<string, string>();
                where.set("job_id", input.job_id);
                const data = {
                    "status": "COMPLETED",
                    "message": input.message
                };

                const query = new QueryCriteria()
                    .setTable("content.job")
                    .setData(data)
                    .setWhere(where);

                await dbClient.query(query.buildUpdateQuery());

                return Promise.resolve({
                    success: true,
                    terminate: true,
                    message: input.message
                });
            }
            else {
                return Promise.resolve({
                    success: true,
                    message: `${input.service} response validated successfully`
                });
            }
        } catch (error) {
            return Promise.resolve({
                success: false,
                message: `Error while validating the ${input.service} response`
            });
        }
    }

    /**
     * Delete the draft dataset
     * @param input 
     * @returns void
     */
    public static async delete_draft_dataset(input: any): Promise<any> {
        try {
            const queryConfig = <QueryConfig>{
                text: `DELETE FROM content.dataset WHERE tdei_dataset_id = $1`,
                values: [input.tdei_dataset_id]
            }
            await dbClient.query(queryConfig);
            return Promise.resolve({
                success: true,
                message: "Draft dataset deleted successfully"
            });

        } catch (error) {
            return Promise.resolve({
                success: false,
                message: "Error while deleting draft dataset"
            });
        }
    }

    /**
     * Update the database table
     * @param input 
     * @returns void
     */
    public static async update_table(input: any): Promise<any> {

        try {
            const where = new Map<string, string>();
            for (const key in input.where) {
                where.set(key, input.where[key]);
            }

            const query = new QueryCriteria()
                .setTable(input.table)
                .setData(input.data)
                .setWhere(where);

            await dbClient.query(query.buildUpdateQuery());

            return Promise.resolve({
                success: true,
                message: "Table updated successfully"
            });
        } catch (e) {
            console.error("Error while updating table", e);
            return Promise.resolve({
                success: false,
                message: "Error while updating table" + e + ", Input : " + input
            });
        }
    }

    /**
     * Get the dataset blob folder path for osw , osm
     * @param blobUrl 
     * @param tdei_dataset_id 
     * @returns folder path
     */
    static async get_osw_osm_dataset_blob_folder_zip_path(input: any): Promise<any> {
        const blobUrl: string = input.blobUrl;
        const tdei_dataset_id: string = input.tdei_dataset_id;
        try {
            const directory = path.dirname(blobUrl);
            const osm_output_path = `${directory}/zip/${tdei_dataset_id}.osm.zip`;
            const osw_output_path = `${directory}/zip/${tdei_dataset_id}.osw.zip`;
            return Promise.resolve({
                success: true,
                message: "Folder path generated successfully",
                osm_output_path: osm_output_path,
                osw_output_path: osw_output_path
            });
        } catch (error) {
            console.error("Error while generating blob folder path", error);
            return Promise.resolve({
                success: false,
                message: "Error while generating blob folder path",
                folder_path: ""
            });
        }
    }

    /**
     * Get the dataset blob folder path  
     * @param blobUrl 
     * @param tdei_dataset_id 
     * @returns folder path
     */
    static async get_blob_folder_path_wo_ext(input: any): Promise<any> {
        const blobUrl: string = input.blobUrl;
        const identifier: string = input.identifier;
        try {
            const directory = path.dirname(blobUrl);
            const output_path = `${directory}/zip/${identifier}`;
            return Promise.resolve({
                success: true,
                message: "Folder path generated successfully",
                folder_path: output_path
            });
        } catch (error) {
            console.error("Error while generating blob folder path", error);
            return Promise.resolve({
                success: false,
                message: "Error while generating blob folder path",
                folder_path: ""
            });
        }
    }

    /**
     * Copy dataset blobs onto the new draft dataset and record the destination URLs.
     * Runs inside the clone workflow so the HTTP request can return a job id first.
     */
    public static async clone_dataset_blobs(input: any): Promise<any> {
        const uploaded_urls: string[] = [];
        console.log(`Clone dataset blobs started. source_tdei_dataset_id: ${input.source_tdei_dataset_id}, new_tdei_dataset_id: ${input.new_tdei_dataset_id}`);
        try {
            const source = await dbClient.query({
                text: `SELECT data_type, latest_dataset_url, changeset_url, latest_osm_url, upload_file_size_bytes
                       FROM content.dataset WHERE tdei_dataset_id = $1`,
                values: [input.source_tdei_dataset_id]
            });
            if (!source.rowCount) {
                console.error(`Clone dataset blobs failed. source_tdei_dataset_id: ${input.source_tdei_dataset_id} not found`);
                return { success: false, message: "Source dataset not found", uploaded_urls };
            }

            const dataset = source.rows[0];
            const containerName = OrchestratorFunctions.containerForDataType(dataset.data_type);
            if (!containerName) {
                console.error(`Clone dataset blobs failed. unsupported data_type: ${dataset.data_type}, new_tdei_dataset_id: ${input.new_tdei_dataset_id}`);
                return { success: false, message: `Unsupported dataset type ${dataset.data_type}`, uploaded_urls };
            }
            if (!input.metadata_content_base64) {
                console.error(`Clone dataset blobs failed. metadata content missing, new_tdei_dataset_id: ${input.new_tdei_dataset_id}`);
                return { success: false, message: "Clone metadata content is missing", uploaded_urls };
            }

            const storageFolderPath = storageService.getFolderPath(input.tdei_project_group_id, input.new_tdei_dataset_id);
            console.log(`Clone dataset blobs copying files. new_tdei_dataset_id: ${input.new_tdei_dataset_id}, data_type: ${dataset.data_type}, container: ${containerName}, upload_file_size_bytes: ${dataset.upload_file_size_bytes}`);

            const datasetFileName = storageService.getStorageFileNameFromUrl(dataset.latest_dataset_url);
            console.log(`Clone dataset file started. new_tdei_dataset_id: ${input.new_tdei_dataset_id}, file: ${datasetFileName}`);
            const datasetUpload = await storageService.cloneFile(
                dataset.latest_dataset_url,
                containerName,
                path.join(storageFolderPath, datasetFileName)
            );
            if (!datasetUpload?.remoteUrl) {
                console.error(`Clone dataset file failed. new_tdei_dataset_id: ${input.new_tdei_dataset_id}, file: ${datasetFileName}`);
                return { success: false, message: "Failed to clone the dataset file", uploaded_urls };
            }
            const dataset_url = decodeURIComponent(datasetUpload.remoteUrl);
            uploaded_urls.push(dataset_url);
            console.log(`Clone dataset file completed. new_tdei_dataset_id: ${input.new_tdei_dataset_id}, file: ${datasetFileName}`);

            console.log(`Clone metadata file started. new_tdei_dataset_id: ${input.new_tdei_dataset_id}`);
            const metadata_url = decodeURIComponent(await storageService.uploadFile(
                path.join(storageFolderPath, "metadata.json"),
                "text/json",
                Readable.from(Buffer.from(input.metadata_content_base64, "base64")),
                containerName
            ));
            uploaded_urls.push(metadata_url);
            console.log(`Clone metadata file completed. new_tdei_dataset_id: ${input.new_tdei_dataset_id}`);

            let changeset_url = "";
            if (dataset.changeset_url) {
                console.log(`Clone changeset file started. new_tdei_dataset_id: ${input.new_tdei_dataset_id}`);
                const changesetUpload = await storageService.cloneFile(
                    dataset.changeset_url,
                    containerName,
                    path.join(storageFolderPath, "changeset.zip")
                );
                if (!changesetUpload?.remoteUrl) {
                    console.error(`Clone changeset file failed. new_tdei_dataset_id: ${input.new_tdei_dataset_id}`);
                    return { success: false, message: "Failed to clone the changeset file", uploaded_urls, dataset_url, metadata_url, changeset_url, dataset_osm_url: "" };
                }
                changeset_url = decodeURIComponent(changesetUpload.remoteUrl);
                uploaded_urls.push(changeset_url);
                console.log(`Clone changeset file completed. new_tdei_dataset_id: ${input.new_tdei_dataset_id}`);
            }

            let dataset_osm_url = "";
            if (dataset.latest_osm_url) {
                const osmFileName = storageService.getStorageFileNameFromUrl(dataset.latest_osm_url);
                console.log(`Clone osm file started. new_tdei_dataset_id: ${input.new_tdei_dataset_id}, file: ${osmFileName}`);
                const osmUpload = await storageService.cloneFile(
                    dataset.latest_osm_url,
                    containerName,
                    path.join(storageFolderPath, osmFileName)
                );
                if (!osmUpload?.remoteUrl) {
                    console.error(`Clone osm file failed. new_tdei_dataset_id: ${input.new_tdei_dataset_id}, file: ${osmFileName}`);
                    return { success: false, message: "Failed to clone the osm file", uploaded_urls, dataset_url, metadata_url, changeset_url, dataset_osm_url };
                }
                dataset_osm_url = decodeURIComponent(osmUpload.remoteUrl);
                uploaded_urls.push(dataset_osm_url);
                console.log(`Clone osm file completed. new_tdei_dataset_id: ${input.new_tdei_dataset_id}, file: ${osmFileName}`);
            }

            const condition = new Map<string, string>();
            condition.set("tdei_dataset_id", input.new_tdei_dataset_id);
            const updateFields = new DatasetEntity({
                dataset_url: dataset_url,
                latest_dataset_url: dataset_url,
                metadata_url: metadata_url,
                changeset_url: changeset_url || undefined,
                osm_url: dataset_osm_url || undefined,
                latest_osm_url: dataset_osm_url || undefined,
                upload_file_size_bytes: dataset.upload_file_size_bytes,
            });
            await dbClient.query(DatasetEntity.getUpdateQuery(condition, updateFields));

            console.log(`Clone dataset blobs completed. new_tdei_dataset_id: ${input.new_tdei_dataset_id}, files_copied: ${uploaded_urls.length}`);
            return {
                success: true,
                message: "Dataset blobs cloned",
                dataset_url,
                metadata_url,
                changeset_url,
                dataset_osm_url,
                uploaded_urls
            };
        } catch (error) {
            console.error(`Clone dataset blobs failed. source_tdei_dataset_id: ${input.source_tdei_dataset_id}, new_tdei_dataset_id: ${input.new_tdei_dataset_id}, files_copied: ${uploaded_urls.length}`, error);
            return {
                success: false,
                message: "Error while cloning dataset blobs",
                uploaded_urls
            };
        }
    }

    /**
     * Copy OSW element rows from the source dataset onto the new dataset.
     */
    public static async clone_osw_dataset_elements(input: any): Promise<any> {
        console.log(`Clone OSW dataset elements started. source_tdei_dataset_id: ${input.source_tdei_dataset_id}, new_tdei_dataset_id: ${input.new_tdei_dataset_id}, user_id: ${input.user_id}`);
        try {
            await dbClient.query({
                text: `SELECT content.tdei_clone_osw_dataset_elements($1, $2, $3)`,
                values: [input.source_tdei_dataset_id, input.new_tdei_dataset_id, input.user_id]
            });
            console.log(`Clone OSW dataset elements completed. source_tdei_dataset_id: ${input.source_tdei_dataset_id}, new_tdei_dataset_id: ${input.new_tdei_dataset_id}`);
            return {
                success: true,
                message: "OSW dataset elements cloned"
            };
        } catch (error) {
            console.error(`Clone OSW dataset elements failed. source_tdei_dataset_id: ${input.source_tdei_dataset_id}, new_tdei_dataset_id: ${input.new_tdei_dataset_id}`, error);
            return {
                success: false,
                message: "Error while cloning OSW dataset elements"
            };
        }
    }

    /**
     * Drop a failed clone while it is still Draft: destination blobs, OSW elements, then the draft row.
     * A dataset already marked Pre-Release is left in place so a later zip failure does not delete a finished clone.
     */
    public static async cleanup_failed_clone(input: any): Promise<any> {
        const newId = input.new_tdei_dataset_id;
        console.log(`Cleanup failed clone started. new_tdei_dataset_id: ${newId}`);
        try {
            const result = await dbClient.query({
                text: `SELECT status, data_type, dataset_url, latest_dataset_url, metadata_url, changeset_url, osm_url, latest_osm_url
                       FROM content.dataset WHERE tdei_dataset_id = $1`,
                values: [newId]
            });
            if (!result.rowCount) {
                console.log(`Cleanup failed clone completed. new_tdei_dataset_id: ${newId} already removed`);
                return { success: true, message: "Clone dataset already removed" };
            }

            const row = result.rows[0];
            if (row.status !== "Draft") {
                console.log(`Cleanup failed clone skipped. new_tdei_dataset_id: ${newId}, status: ${row.status}`);
                return { success: true, message: "Clone dataset is no longer draft; skipping cleanup" };
            }

            const urls = new Set<string>();
            const remember = (fileUrl?: string) => {
                if (fileUrl && OrchestratorFunctions.isCloneDestinationUrl(fileUrl, newId)) {
                    urls.add(fileUrl);
                }
            };
            remember(row.dataset_url);
            remember(row.latest_dataset_url);
            remember(row.metadata_url);
            remember(row.changeset_url);
            remember(row.osm_url);
            remember(row.latest_osm_url);
            for (const fileUrl of OrchestratorFunctions.asUrlList(input.uploaded_urls)) {
                remember(fileUrl);
            }

            for (const fileUrl of urls) {
                try {
                    await storageService.deleteFile(fileUrl);
                } catch (error) {
                    console.error(`Error deleting cloned blob ${fileUrl}`, error);
                }
            }

            if (row.data_type === "osw") {
                await dbClient.query({
                    text: `SELECT content.tdei_delete_osw_dataset_elements($1)`,
                    values: [newId]
                });
            }

            await dbClient.query({
                text: `DELETE FROM content.dataset WHERE tdei_dataset_id = $1 AND status = 'Draft'`,
                values: [newId]
            });

            console.log(`Cleanup failed clone completed. new_tdei_dataset_id: ${newId}, data_type: ${row.data_type}, blobs_deleted: ${urls.size}`);
            return { success: true, message: "Failed clone cleaned up" };
        } catch (error) {
            console.error(`Cleanup failed clone failed. new_tdei_dataset_id: ${newId}`, error);
            return {
                success: false,
                message: "Error while cleaning up failed clone"
            };
        }
    }

    private static containerForDataType(dataType: string): string {
        switch (dataType) {
            case "osw":
                return "osw";
            case "flex":
                return "gtfsflex";
            case "pathways":
                return "gtfspathways";
            default:
                return "";
        }
    }

    /** Destination copies live under a path segment equal to the new dataset id. Source URLs copied onto the draft do not. */
    private static isCloneDestinationUrl(fileUrl: string, datasetId: string): boolean {
        const candidates = [fileUrl];
        try {
            candidates.push(decodeURIComponent(fileUrl));
        } catch {
            // Keep the raw value when it is not percent-encoded.
        }
        try {
            candidates.push(decodeURIComponent(new URL(fileUrl).pathname));
        } catch {
            // Not an absolute URL.
        }
        return candidates.some((value) => value.split("/").includes(datasetId));
    }

    private static asUrlList(value: any): string[] {
        if (Array.isArray(value)) {
            return value.filter((item) => typeof item === "string" && item.length > 0);
        }
        if (typeof value === "string" && value.trim().startsWith("[")) {
            try {
                const parsed = JSON.parse(value);
                return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string" && item.length > 0) : [];
            } catch {
                return [];
            }
        }
        return [];
    }

    /**
     * Refuses a result that did not produce a file. The caller names the field
     * that holds the upload path, so the same check works for any job output.
     * The plain response check marks an empty path completed, which would hide
     * a missing file.
     */
    public static async require_output_file(input: any): Promise<any> {
        const fileUploadVariable = typeof input?.file_upload_variable === "string" && input.file_upload_variable.trim() !== ""
            ? input.file_upload_variable.trim()
            : "file_upload_path";
        const succeeded = input?.success === true || input?.success === "true";
        const rawPath = input?.[fileUploadVariable];
        const filePath = typeof rawPath === "string" ? rawPath : "";
        if (!succeeded || filePath.length === 0) {
            return {
                success: false,
                message: input?.message || "Job did not return an output file",
            };
        }
        try {
            return {
                success: true,
                message: input?.message || "Output file is ready",
                [fileUploadVariable]: decodeURIComponent(filePath),
            };
        } catch (error) {
            return {
                success: false,
                message: `Job returned an unreadable output path: ${error}`,
            };
        }
    }

    /**
     * Uncompressed dataset size in bytes and megabytes, matching upload.
     * Reads the ZIP directory instead of downloading the archive.
     * Validation workers route on this value, so a missing size must fail here
     * rather than publish a request they will never pick up.
     */
    private static async uploadFileSizeFromUrl(fileUrl: string): Promise<{ bytes: number; mb: number }> {
        const bytes = await storageService.getFileSizeBytes(fileUrl);
        return {
            bytes,
            mb: Math.round((bytes / (1024 * 1024)) * 100) / 100,
        };
    }

    /**
     * Inserts the draft dataset row for a spatial result, pointing at the
     * operation's output file and the metadata uploaded when the job started.
     */
    public static async create_registered_dataset(input: any): Promise<any> {
        try {
            const filePath = typeof input?.file_upload_path === "string" ? input.file_upload_path : "";
            if (filePath.length === 0) {
                return { success: false, message: "Spatial operation did not return an output file" };
            }
            let metadata = input.metadata_json;
            if (typeof metadata === "string") {
                metadata = JSON.parse(metadata);
            }
            const datasetUrl = decodeURIComponent(filePath);
            const uploadFileSize = await OrchestratorFunctions.uploadFileSizeFromUrl(datasetUrl);
            const dataset = new DatasetEntity();
            dataset.tdei_dataset_id = input.tdei_dataset_id;
            dataset.data_type = TDEIDataType.osw;
            dataset.status = RecordStatus.Draft;
            dataset.tdei_service_id = input.tdei_service_id;
            dataset.tdei_project_group_id = input.tdei_project_group_id;
            dataset.changeset_url = "";
            dataset.metadata_url = decodeURIComponent(input.metadata_url);
            dataset.dataset_url = datasetUrl;
            dataset.uploaded_by = input.user_id;
            dataset.updated_by = input.user_id;
            dataset.metadata_json = metadata;
            dataset.upload_file_size_bytes = uploadFileSize.bytes;
            await dbClient.query(dataset.getInsertQuery());
            return {
                success: true,
                message: "Registered dataset draft created",
                tdei_dataset_id: input.tdei_dataset_id,
                dataset_url: datasetUrl,
                upload_file_size_mb: uploadFileSize.mb,
            };
        } catch (error) {
            console.error("Error creating the registered dataset", error);
            return {
                success: false,
                message: `Error creating the registered dataset: ${error}`,
            };
        }
    }

    /**
     * Deletes the registered draft when one was created. Download-only jobs
     * leave registered_tdei_dataset_id empty, so this is a no-op for them.
     */
    public static async delete_registered_draft_if_any(input: any): Promise<any> {
        const datasetId = typeof input?.tdei_dataset_id === "string" ? input.tdei_dataset_id.trim() : "";
        if (!datasetId) {
            return Promise.resolve({
                success: true,
                message: "No registered draft dataset to delete"
            });
        }
        return OrchestratorFunctions.delete_draft_dataset({ tdei_dataset_id: datasetId });
    }

    /**
     * Function to invoke the method based on the method name
     * @param methodName
     * @param args
     * @returns response of method
     */
    static async invokeMethod(methodName: string, ...args: any[]): Promise<any> {
        // Check if the method exists on the class instance
        if (typeof (this as any)[methodName] === 'function') {
            return await (this as any)[methodName](...args);
        } else {
            console.log(`Method ${methodName} does not exist on OrchestratorFunctions.`);
            return {
                success: false,
                message: `Method ${methodName} does not exist on OrchestratorFunctions.`
            };
        }
    }
}
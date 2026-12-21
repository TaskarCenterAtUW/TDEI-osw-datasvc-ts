import dbClient from "../../src/database/data-source";
import { OrchestratorFunctions } from "../../src/orchestrator_v2/task/task-functions";
import { InputException } from "../../src/exceptions/http/http-exceptions";
import storageService from "../../src/service/storage-service";
import {
    assertRegisterTarget,
    buildRegisteredDatasetMetadata,
    datasetDetailName,
    parseRegisterDataset,
    REGISTER_DATASET_INVALID_MESSAGE,
    REGISTER_DATASET_TARGET_MESSAGE,
} from "../../src/utility/job-dataset-register";

describe("spatial operation dataset registration", () => {
    const collectedAt = new Date("2026-12-17T12:00:00.000Z");

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test("accepts only yes and no, and treats a missing flag as no", () => {
        expect(parseRegisterDataset(undefined)).toBe("no");
        expect(parseRegisterDataset(null)).toBe("no");
        expect(parseRegisterDataset("yes")).toBe("yes");
        expect(parseRegisterDataset("no")).toBe("no");
        for (const value of ["YES", "true", "1", "", " maybe "]) {
            expect(() => parseRegisterDataset(value)).toThrow(REGISTER_DATASET_INVALID_MESSAGE);
        }
    });

    test("requires both ids when the output will be registered", () => {
        expect(() => assertRegisterTarget("pg", "svc")).not.toThrow();
        expect(() => assertRegisterTarget("", "svc")).toThrow(new InputException(REGISTER_DATASET_TARGET_MESSAGE));
        expect(() => assertRegisterTarget("pg", "  ")).toThrow(REGISTER_DATASET_TARGET_MESSAGE);
        expect(() => assertRegisterTarget(undefined, undefined)).toThrow(REGISTER_DATASET_TARGET_MESSAGE);
    });

    test("builds the metadata fields for a union result", () => {
        const metadata = buildRegisteredDatasetMetadata({
            datasetNameA: "Alpha",
            datasetNameB: "Beta",
            api: "union",
            jobId: "42",
            projectGroupName: "Seattle",
            collectedAt,
        });

        expect(metadata.dataset_detail).toEqual({
            name: "Alpha_union_Beta_42",
            version: "1.0",
            collection_date: "2026-12-17T12:00:00.000Z",
            collected_by: "Seattle",
            collection_method: "generated",
            data_source: "TDEITools",
            schema_version: "v0.3",
        });
        expect(metadata.data_provenance.full_dataset_name).toBe("Alpha_union_Beta_42_1.0");
    });

    test("builds the spatial join name from the target dataset then the source dataset", () => {
        const metadata = buildRegisteredDatasetMetadata({
            datasetNameA: "Target",
            datasetNameB: "Source",
            api: "spatial-join",
            jobId: "7",
            projectGroupName: "Seattle",
            collectedAt,
        });
        expect(metadata.dataset_detail.name).toBe("Target_spatial-join_Source_7");
        expect(metadata.data_provenance.full_dataset_name).toBe("Target_spatial-join_Source_7_1.0");
    });

    test("builds a single-dataset name for bbox and self-merge", () => {
        const bbox = buildRegisteredDatasetMetadata({
            datasetNameA: "Alpha",
            api: "bbox",
            jobId: "42",
            projectGroupName: "Seattle",
            collectedAt,
        });
        const merged = buildRegisteredDatasetMetadata({
            datasetNameA: "Alpha",
            api: "self-merge",
            jobId: "42",
            projectGroupName: "Seattle",
            collectedAt,
        });
        expect(bbox.dataset_detail.name).toBe("Alpha_bbox_42");
        expect(bbox.data_provenance.full_dataset_name).toBe("Alpha_bbox_42_1.0");
        expect(merged.dataset_detail.name).toBe("Alpha_self-merge_42");
        expect(merged.data_provenance.full_dataset_name).toBe("Alpha_self-merge_42_1.0");
    });

    test("reads dataset_detail.name from the column or from stored metadata", () => {
        expect(datasetDetailName({ name: " Alpha ", tdei_dataset_id: "a" })).toBe("Alpha");
        expect(datasetDetailName({ metadata_json: { dataset_detail: { name: "Nested" } }, tdei_dataset_id: "b" })).toBe("Nested");
        expect(datasetDetailName({ metadata_json: { name: "Flat" }, tdei_dataset_id: "c" })).toBe("Flat");
        expect(() => datasetDetailName({ tdei_dataset_id: "d" })).toThrow("missing dataset_detail.name");
    });

    test("require_output_file rejects a result with no file", async () => {
        await expect(OrchestratorFunctions.require_output_file({
            success: true,
            file_upload_variable: "file_upload_path",
            file_upload_path: "",
            message: "empty",
        })).resolves.toEqual({ success: false, message: "empty" });
        await expect(OrchestratorFunctions.require_output_file({
            success: false,
            file_upload_variable: "file_upload_path",
            file_upload_path: "https://blob/out.zip",
            message: "failed",
        })).resolves.toEqual({ success: false, message: "failed" });
    });

    test("require_output_file reads and returns the named upload field", async () => {
        await expect(OrchestratorFunctions.require_output_file({
            success: true,
            file_upload_variable: "dxf_file_upload_path",
            dxf_file_upload_path: "https://blob/out%20file.zip",
            message: "ok",
        })).resolves.toEqual({
            success: true,
            message: "ok",
            dxf_file_upload_path: "https://blob/out file.zip",
        });
    });

    test("create_registered_dataset inserts a draft row for the output file", async () => {
        const query = jest.spyOn(dbClient, "query").mockResolvedValue({ rowCount: 1 } as any);
        const expectedBytes = 3 * 1024 * 1024 * 1024;
        const expectedMb = Math.round((expectedBytes / (1024 * 1024)) * 100) / 100;
        jest.spyOn(storageService, "getFileSizeBytes").mockResolvedValue(expectedBytes);
        const metadata = {
            name: "Alpha_union_Beta_42",
            version: "1.0",
            collected_by: "Seattle",
            collection_method: "generated",
            data_source: "TDEITools",
            schema_version: "v0.3",
            full_dataset_name: "Alpha_union_Beta_42_1.0",
        };

        const result = await OrchestratorFunctions.create_registered_dataset({
            tdei_dataset_id: "new-id",
            tdei_project_group_id: "pg-1",
            tdei_service_id: "svc-1",
            user_id: "user-1",
            file_upload_path: "https://blob/out%20file.zip",
            metadata_url: "https://blob/metadata.json",
            metadata_json: metadata,
        });

        expect(result.success).toBe(true);
        expect(result.dataset_url).toBe("https://blob/out file.zip");
        expect(result.upload_file_size_mb).toBe(expectedMb);
        expect(storageService.getFileSizeBytes).toHaveBeenCalledWith("https://blob/out file.zip");
        expect(query).toHaveBeenCalledWith(expect.objectContaining({
            text: expect.stringContaining("INSERT INTO content.dataset"),
            values: expect.arrayContaining(["new-id", "svc-1", "pg-1", "osw", "https://blob/out file.zip", expectedBytes]),
        }));
    });

    test("create_registered_dataset fails when the output file size cannot be read", async () => {
        jest.spyOn(storageService, "getFileSizeBytes").mockRejectedValue(new Error("BlobNotFound"));

        const result = await OrchestratorFunctions.create_registered_dataset({
            tdei_dataset_id: "new-id",
            tdei_project_group_id: "pg-1",
            tdei_service_id: "svc-1",
            user_id: "user-1",
            file_upload_path: "https://blob/missing.zip",
            metadata_url: "https://blob/metadata.json",
            metadata_json: { name: "missing" },
        });

        expect(result.success).toBe(false);
        expect(result.message).toContain("Error creating the registered dataset");
    });
});

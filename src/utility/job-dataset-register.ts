import Ajv from "ajv";
import metaschema from "../../schema/metadata.schema.json";
import { InputException } from "../exceptions/http/http-exceptions";

/**
 * Optional flag on the spatial operations that can register their output:
 * union, spatial join, bbox, and self-merge. Omitted keeps the current
 * behaviour: the job finishes with a download link only.
 */
export const REGISTER_DATASET_INVALID_MESSAGE = "register_dataset must be yes or no";
export const REGISTER_DATASET_TARGET_MESSAGE = "project_group_id and service_id needed to register the dataset";
export const REGISTER_DATASET_FORBIDDEN_MESSAGE = "user does not have permissions to write OSW dataset to project_group_id";
export const REGISTER_DATASET_BBOX_OSW_MESSAGE = "register_dataset is only supported for an OSW bbox result";

/** Roles that may write an OSW dataset. poc and tdei_admin already can, so they satisfy "at least osw_data_generator". */
export const OSW_DATASET_WRITE_ROLES = ["tdei_admin", "poc", "osw_data_generator"];

const metadataValidator = new Ajv({ allErrors: true }).compile(metaschema);

export type RegisterDatasetChoice = "yes" | "no";
export type JobDatasetRegister = "union" | "spatial-join" | "bbox" | "self-merge";

/**
 * Accepts only the exact strings yes and no. A missing value means the caller
 * did not ask to register, which is the existing API.
 */
export function parseRegisterDataset(value: unknown): RegisterDatasetChoice {
    if (value === undefined || value === null) {
        return "no";
    }
    if (value === "yes" || value === "no") {
        return value;
    }
    throw new InputException(REGISTER_DATASET_INVALID_MESSAGE);
}

export function assertRegisterTarget(projectGroupId?: string, serviceId?: string): void {
    if (!projectGroupId || projectGroupId.trim() === "" || !serviceId || serviceId.trim() === "") {
        throw new InputException(REGISTER_DATASET_TARGET_MESSAGE);
    }
}

/**
 * dataset_detail.name from a dataset row. The column is filled from metadata;
 * older rows may only have it inside metadata_json.
 */
export function datasetDetailName(dataset: { name?: string; metadata_json?: unknown; tdei_dataset_id?: string }): string {
    if (typeof dataset.name === "string" && dataset.name.trim() !== "") {
        return dataset.name.trim();
    }
    let meta: any = dataset.metadata_json;
    if (typeof meta === "string") {
        try {
            meta = JSON.parse(meta);
        } catch {
            meta = undefined;
        }
    }
    const nested = meta?.dataset_detail?.name ?? meta?.name;
    if (typeof nested === "string" && nested.trim() !== "") {
        return nested.trim();
    }
    throw new InputException(`Dataset ${dataset.tdei_dataset_id ?? ""} is missing dataset_detail.name`);
}

export interface RegisteredDatasetMetadata {
    data_provenance: { full_dataset_name: string };
    dataset_detail: {
        name: string;
        version: string;
        collection_date: string;
        collected_by: string;
        collection_method: string;
        data_source: string;
        schema_version: string;
    };
}

/**
 * Builds the metadata file for a spatial-operation result.
 *
 * Name order: union uses dataset one then dataset two; spatial join uses the
 * target dataset then the source dataset. Bbox and self-merge have one dataset,
 * so the name is <dataset>_<api>_<job id>. The job id keeps name+version unique.
 *
 * data_source and schema_version are not in the registration table, but the
 * metadata schema requires them. Generated output is TDEITools / OSW v0.4.
 */
export function buildRegisteredDatasetMetadata(input: {
    datasetNameA: string;
    datasetNameB?: string;
    api: JobDatasetRegister;
    jobId: string;
    projectGroupName: string;
    collectedAt?: Date;
}): RegisteredDatasetMetadata {
    const version = "1.0";
    const name = input.datasetNameB
        ? `${input.datasetNameA}_${input.api}_${input.datasetNameB}_${input.jobId}`
        : `${input.datasetNameA}_${input.api}_${input.jobId}`;
    const metadata: RegisteredDatasetMetadata = {
        data_provenance: {
            full_dataset_name: `${name}_${version}`,
        },
        dataset_detail: {
            name,
            version,
            collection_date: (input.collectedAt ?? new Date()).toISOString(),
            collected_by: input.projectGroupName,
            collection_method: "generated",
            data_source: "TDEITools",
            schema_version: "v0.4",
        },
    };
    assertRegisteredMetadataSchema(metadata);
    return metadata;
}

export function assertRegisteredMetadataSchema(metadata: object): void {
    if (metadataValidator(metadata)) {
        return;
    }
    const details = (metadataValidator.errors ?? [])
        .map((error) => `${error.instancePath || "/"} ${error.message}`)
        .join("; ");
    throw new InputException(`Generated metadata is invalid: ${details}`);
}

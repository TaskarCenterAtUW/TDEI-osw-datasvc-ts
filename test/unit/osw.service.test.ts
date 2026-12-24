import { QueryResult } from "pg";
import dbClient from "../../src/database/data-source";
import { FileEntity } from "nodets-ms-core/lib/core/storage";
import { mockAppContext, mockCore } from "../common/mock-utils";
import { ForbiddenRequest, InputException, ServiceNotFoundException } from "../../src/exceptions/http/http-exceptions";
import HttpException from "../../src/exceptions/http/http-base-exception";
import { Core } from "nodets-ms-core";
import storageService from "../../src/service/storage-service";
import appContext from "../../src/app-context";
import { IUploadRequest } from "../../src/service/interface/upload-request-interface";
import { QueueMessage } from "nodets-ms-core/lib/core/queue";
import tdeiCoreService from "../../src/service/tdei-core-service";
import jobService from "../../src/service/job-service";
import oswService from "../../src/service/osw-service";
import { DatasetEntity } from "../../src/database/entity/dataset-entity";
import { ServiceEntity } from "../../src/database/entity/service-entity";
import { BboxServiceRequest } from "../../src/model/backend-request-interface";
import { RecordStatus } from "../../src/model/dataset-get-query-params";
import { CreateJobDTO } from "../../src/model/job-dto";
import { TDEIDataType, JobType, JobStatus } from "../../src/model/jobs-get-query-params";
import { WorkflowName } from "../../src/constants/app-constants";
import { SpatialJoinRequest, UnionRequest, SelfMergeRequest, QualityReportRequest } from "../../src/model/request-interfaces";
import { Utility } from "../../src/utility/utility";
import { feedbackRequestParams } from "../../src/model/feedback-request-params";
import { FeedbackDownloadRequestParams } from "../../src/model/feedback-download-request-params";

// group test using describe
describe("OSW Service Test", () => {

    describe("calculateTagQualityMetric", () => {
        test("When called with valid inputs, Expect to return tag quality metrics", async () => {
            // Arrange
            const tdei_dataset_id = "mock-dataset-id";
            const tagFile = {
                buffer: JSON.stringify([
                    {
                        entity_type: "Sidewalk",
                        tags: ["surface", "width"],
                    },
                    {
                        entity_type: "Footway",
                        tags: ["surface", "width"],
                    },
                    {
                        entity_type: "PrimaryStreet",
                        tags: ["ext:maxspeed"],
                    }
                ]),
            };
            const user_id = "mock-user-id";
            const expectedMetrics = [
                {
                    entity_type: "Sidewalk",
                    overall_quality_metric: 50,
                    metric_details: {
                        surface_percentage: 25,
                        width_percentage: 25,
                    },
                    total_entity_count: 10,
                },
                {
                    entity_type: "Footway",
                    overall_quality_metric: 75,
                    metric_details: {
                        surface_percentage: 25,
                        width_percentage: 25,
                    },
                    total_entity_count: 20,
                },
            ];

            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{
                    data_type: 'osw',
                    dataset_url: 'dataset_url',
                    metadata_url: 'metadata_url',
                    changeset_url: 'changeset_url',
                }));

            jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{ rows: expectedMetrics });

            // Act
            const result = await oswService.calculateTagQualityMetric(
                tdei_dataset_id,
                tagFile,
                user_id
            );

            // Assert
            expect(result).toEqual(expectedMetrics);
            expect(dbClient.query).toHaveBeenCalledTimes(1);
        });

        test("When called with invalid entity type, Expect to input exception", async () => {
            // Arrange
            const tdei_dataset_id = "mock-dataset-id";
            const tagFile = {
                buffer: JSON.stringify([
                    {
                        entity_type: "SidewalkInvalid",
                        tags: ["surface", "width"],
                    },
                    {
                        entity_type: "FootwayInvalid",
                        tags: ["surface", "width"],
                    },
                ]),
            };
            const user_id = "mock-user-id";
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{
                    data_type: 'osw',
                    dataset_url: 'dataset_url',
                    metadata_url: 'metadata_url',
                    changeset_url: 'changeset_url',
                }));
            const dbSpy = jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{ rows: [] });

            // Assert
            await expect(
                oswService.calculateTagQualityMetric(tdei_dataset_id, tagFile, user_id)
            ).rejects.toThrow(InputException);
            expect(dbSpy).not.toHaveBeenCalled();
        });

        test("When called with invalid tag, Expect to input exception", async () => {
            // Arrange
            const tdei_dataset_id = "mock-dataset-id";
            const tagFile = {
                buffer: JSON.stringify([
                    {
                        entity_type: "Sidewalk",
                        tags: ["surface_Invalid", "width"],
                    },
                    {
                        entity_type: "Footway",
                        tags: ["surface_Invalid", "width"],
                    },
                ]),
            };
            const user_id = "mock-user-id";
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{
                    data_type: 'osw',
                    dataset_url: 'dataset_url',
                    metadata_url: 'metadata_url',
                    changeset_url: 'changeset_url',
                }));
            const dbSpy = jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{ rows: [] });

            // Assert
            await expect(
                oswService.calculateTagQualityMetric(tdei_dataset_id, tagFile, user_id)
            ).rejects.toThrow(InputException);
            expect(dbSpy).not.toHaveBeenCalled();
        });

        test("When called with an OSW 0.3 tree, Expect to score leaf tags on extension points", async () => {
            const tdei_dataset_id = "mock-dataset-id";
            const tagFile = {
                buffer: JSON.stringify([
                    {
                        entity_type: "Tree",
                        tags: ["leaf_cycle", "leaf_type"],
                    },
                ]),
            };
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{ data_type: 'osw' }));
            const dbSpy = jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{
                    rows: [{
                        entity_type: "Tree",
                        overall_quality_metric: 0,
                        metric_details: { leaf_cycle_percentage: 0, leaf_type_percentage: 0 },
                        total_entity_count: 0,
                    }],
                });

            dbSpy.mockClear();
            await oswService.calculateTagQualityMetric(tdei_dataset_id, tagFile, "mock-user-id");

            const sql = dbSpy.mock.calls[0][0] as string;
            expect(sql).toContain("content.extension_point");
            expect(sql).toContain("feature->'properties'->>'natural' = 'tree'");
            expect(sql).toContain("feature->'properties'->>'leaf_cycle'");
            expect(sql).toContain("feature->'properties'->>'leaf_type'");
        });

        test("When called with an OSW 0.4 cycle path, Expect to score edge tags", async () => {
            const tagFile = {
                buffer: JSON.stringify([
                    {
                        entity_type: "CyclePath",
                        tags: ["surface", "width"],
                    },
                ]),
            };
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{ data_type: 'osw' }));
            const dbSpy = jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{
                    rows: [{
                        entity_type: "CyclePath",
                        overall_quality_metric: 0,
                        metric_details: { surface_percentage: 0, width_percentage: 0 },
                        total_entity_count: 0,
                    }],
                });

            dbSpy.mockClear();
            await oswService.calculateTagQualityMetric("mock-dataset-id", tagFile, "mock-user-id");

            const sql = dbSpy.mock.calls[0][0] as string;
            expect(sql).toContain("content.edge");
            expect(sql).toContain("feature->'properties'->>'highway' = 'cycleway'");
            expect(sql).toContain("feature->'properties'->>'surface'");
            expect(sql).toContain("feature->'properties'->>'width'");
        });

        test("When called with an OSW 0.4 track, Expect to score edge tags", async () => {
            const tagFile = {
                buffer: JSON.stringify([
                    {
                        entity_type: "Track",
                        tags: ["surface", "width", "incline", "length"],
                    },
                ]),
            };
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{ data_type: 'osw' }));
            const dbSpy = jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{
                    rows: [{
                        entity_type: "Track",
                        overall_quality_metric: 0,
                        metric_details: { surface_percentage: 0, width_percentage: 0, incline_percentage: 0, length_percentage: 0 },
                        total_entity_count: 0,
                    }],
                });

            dbSpy.mockClear();
            await oswService.calculateTagQualityMetric("mock-dataset-id", tagFile, "mock-user-id");

            const sql = dbSpy.mock.calls[0][0] as string;
            expect(sql).toContain("content.edge");
            expect(sql).toContain("feature->'properties'->>'highway' = 'track'");
            expect(sql).toContain("feature->'properties'->>'surface'");
            expect(sql).toContain("feature->'properties'->>'width'");
            expect(sql).toContain("feature->'properties'->>'incline'");
            expect(sql).toContain("feature->'properties'->>'length'");
        });

        test("When called with an OSW 0.4 public transport shelter point, Expect to identify public_transport=shelter", async () => {
            const tagFile = {
                buffer: JSON.stringify([
                    {
                        entity_type: "PublicTransportShelterPoint",
                        tags: ["public_transport"],
                    },
                ]),
            };
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{ data_type: 'osw' }));
            const dbSpy = jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{
                    rows: [{
                        entity_type: "PublicTransportShelterPoint",
                        overall_quality_metric: 0,
                        metric_details: { public_transport_percentage: 0 },
                        total_entity_count: 0,
                    }],
                });

            dbSpy.mockClear();
            await oswService.calculateTagQualityMetric("mock-dataset-id", tagFile, "mock-user-id");

            const sql = dbSpy.mock.calls[0][0] as string;
            expect(sql).toContain("content.extension_point");
            expect(sql).toContain("feature->'properties'->>'public_transport' = 'shelter'");
            expect(sql).not.toContain("shelter_type");
            expect(sql).not.toContain("'amenity' = 'shelter'");
        });

        test("When called with an OSW 0.4 public transport shelter polygon, Expect to identify public_transport=shelter", async () => {
            const tagFile = {
                buffer: JSON.stringify([
                    {
                        entity_type: "PublicTransportShelterPolygon",
                        tags: ["public_transport"],
                    },
                ]),
            };
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{ data_type: 'osw' }));
            const dbSpy = jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{
                    rows: [{
                        entity_type: "PublicTransportShelterPolygon",
                        overall_quality_metric: 0,
                        metric_details: { public_transport_percentage: 0 },
                        total_entity_count: 0,
                    }],
                });

            dbSpy.mockClear();
            await oswService.calculateTagQualityMetric("mock-dataset-id", tagFile, "mock-user-id");

            const sql = dbSpy.mock.calls[0][0] as string;
            expect(sql).toContain("content.extension_polygon");
            expect(sql).toContain("feature->'properties'->>'public_transport' = 'shelter'");
            expect(sql).not.toContain("shelter_type");
        });

        test("When called with OSW 0.4 adjacent point entities, Expect to use the official identifying tags", async () => {
            const tagFile = {
                buffer: JSON.stringify([
                    { entity_type: "BicycleParking", tags: ["amenity"] },
                    { entity_type: "StreetCabinet", tags: ["man_made"] },
                    { entity_type: "PublicTransportPlatformPoint", tags: ["public_transport"] },
                ]),
            };
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{ data_type: 'osw' }));
            const dbSpy = jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{
                    rows: [
                        { entity_type: "BicycleParking", overall_quality_metric: 0, metric_details: { amenity_percentage: 0 }, total_entity_count: 0 },
                        { entity_type: "StreetCabinet", overall_quality_metric: 0, metric_details: { man_made_percentage: 0 }, total_entity_count: 0 },
                        { entity_type: "PublicTransportPlatformPoint", overall_quality_metric: 0, metric_details: { public_transport_percentage: 0 }, total_entity_count: 0 },
                    ],
                });

            dbSpy.mockClear();
            await oswService.calculateTagQualityMetric("mock-dataset-id", tagFile, "mock-user-id");

            const sql = dbSpy.mock.calls[0][0] as string;
            expect(sql).toContain("feature->'properties'->>'amenity' = 'bicycle_parking'");
            expect(sql).toContain("feature->'properties'->>'man_made' = 'street_cabinet'");
            expect(sql).toContain("feature->'properties'->>'public_transport' = 'platform'");
        });

        test("When called with OSW 0.4 roadside separation tags, Expect to score nested colon fields", async () => {
            const tagFile = {
                buffer: JSON.stringify([
                    {
                        entity_type: "ResidentialStreet",
                        tags: ["sidewalk:left", "roadside:left", "bike_lane:left:separation"],
                    },
                ]),
            };
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{ data_type: 'osw' }));
            const dbSpy = jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{
                    rows: [{
                        entity_type: "ResidentialStreet",
                        overall_quality_metric: 0,
                        metric_details: {
                            "sidewalk:left_percentage": 0,
                            "roadside:left_percentage": 0,
                            "bike_lane:left:separation_percentage": 0,
                        },
                        total_entity_count: 0,
                    }],
                });

            dbSpy.mockClear();
            await oswService.calculateTagQualityMetric("mock-dataset-id", tagFile, "mock-user-id");

            const sql = dbSpy.mock.calls[0][0] as string;
            expect(sql).toContain("content.edge");
            expect(sql).toContain("feature->'properties'->>'highway' = 'residential'");
            expect(sql).toContain("feature->'properties'->>'sidewalk:left'");
            expect(sql).toContain("feature->'properties'->>'roadside:left'");
            expect(sql).toContain("feature->'properties'->>'bike_lane:left:separation'");
            expect(sql).toContain("has_bike_lane_left_separation");
            expect(sql).not.toContain("has_bike_lane_left:separation");
        });

        test("When called with a custom entity that has no identifying fields, Expect to throw an InputException", async () => {
            const tagFile = {
                buffer: JSON.stringify([
                    {
                        entity_type: "CustomPoint",
                        tags: ["ext:marker"],
                    },
                ]),
            };
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{ data_type: 'osw' }));
            const dbSpy = jest.spyOn(dbClient, "query").mockResolvedValue(<any>{ rows: [] });

            await expect(
                oswService.calculateTagQualityMetric("mock-dataset-id", tagFile, "mock-user-id")
            ).rejects.toThrow(/no identifying fields/);
            expect(dbSpy).not.toHaveBeenCalled();
        });

        test("When called with empty tag list, Expect to throw an InputException", async () => {
            // Arrange
            const tdei_dataset_id = "mock-dataset-id";
            const tagFile = {
                buffer: JSON.stringify([]),
            };
            const user_id = "mock-user-id";
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{
                    data_type: 'osw',
                    dataset_url: 'dataset_url',
                    metadata_url: 'metadata_url',
                    changeset_url: 'changeset_url',
                }));
            const dbSpy = jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{ rows: [] });
            // Act & Assert
            await expect(
                oswService.calculateTagQualityMetric(tdei_dataset_id, tagFile, user_id)
            ).rejects.toThrow(InputException);
            expect(dbSpy).not.toHaveBeenCalled();
        });

        test("When called with pathways dataset id, Expect to throw an InputException", async () => {
            // Arrange
            const tdei_dataset_id = "mock-dataset-id";
            const tagFile = {
                buffer: JSON.stringify([
                    {
                        entity_type: "Sidewalk",
                        tags: ["surface_Invalid", "width"],
                    },
                    {
                        entity_type: "Footway",
                        tags: ["surface_Invalid", "width"],
                    },
                ]),
            };
            const user_id = "mock-user-id";
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{
                    data_type: 'pathways',
                    dataset_url: 'dataset_url',
                    metadata_url: 'metadata_url',
                    changeset_url: 'changeset_url',
                }));
            const dbSpy = jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{ rows: [] });
            // Act & Assert
            await expect(
                oswService.calculateTagQualityMetric(tdei_dataset_id, tagFile, user_id)
            ).rejects.toThrow(InputException);
            expect(dbSpy).not.toHaveBeenCalled();
        });
    });

    describe("processSpatialQueryRequest", () => {
        test("When source dataset is not a osw dataset, Expect to throw InputException", async () => {
            mockAppContext();
            // Arrange
            const user_id = "mock-user-id";
            const requestService = SpatialJoinRequest.from({
                source_dataset_id: "mock-source-dataset-id",
                target_dataset_id: "mock-target-dataset-id",
                source_dimension: "edge",
                target_dimension: "point",
                join_condition: "ST_Contains(geometry_target, geometry_source)",
                transform_target: "ST_Buffer(geometry_target, 5)",
                transform_source: "",
                filter_target: "highway='footway' AND footway='sidewalk'",
                filter_source: "highway='street_lamp'",
                aggregate: ["array_agg(highway)"],
                attributes: ["highway"]
            });
            const job_id = 303;
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue({
                data_type: TDEIDataType.flex
            } as any);
            jest.spyOn(jobService, "createJob").mockResolvedValue(job_id);

            // Act & Assert
            await expect(oswService.processSpatialQueryRequest(user_id, requestService)).rejects.toThrow(InputException);
        });

        test("When target dataset is not a osw dataset, Expect to throw InputException", async () => {
            // Arrange
            mockAppContext();
            const user_id = "mock-user-id";
            const requestService = SpatialJoinRequest.from({
                source_dataset_id: "mock-source-dataset-id",
                target_dataset_id: "mock-target-dataset-id",
                source_dimension: "edge",
                target_dimension: "point",
                join_condition: "ST_Contains(geometry_target, geometry_source)",
                transform_target: "ST_Buffer(geometry_target, 5)",
                transform_source: "",
                filter_target: "highway='footway' AND footway='sidewalk'",
                filter_source: "highway='street_lamp'",
                aggregate: ["array_agg(highway)"],
                attributes: ["highway"]
            });

            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValueOnce({
                data_type: TDEIDataType.osw
            } as any).mockResolvedValueOnce({
                data_type: TDEIDataType.pathways
            } as any);

            // Act & Assert
            await expect(oswService.processSpatialQueryRequest(user_id, requestService)).rejects.toThrow(InputException);
        });

        test("When all conditions are met, Expect to create job, start workflow, and return job_id", async () => {
            // Arrange
            mockAppContext();
            const user_id = "mock-user-id";
            const requestService = SpatialJoinRequest.from({
                source_dataset_id: "mock-source-dataset-id",
                target_dataset_id: "mock-target-dataset-id",
                source_dimension: "edge",
                target_dimension: "point",
                join_condition: "ST_Contains(geometry_target, geometry_source)",
                transform_target: "ST_Buffer(geometry_target, 5)",
                transform_source: "",
                filter_target: "highway='footway' AND footway='sidewalk'",
                filter_source: "highway='street_lamp'",
                aggregate: ["array_agg(highway)"],
                attributes: ["highway"]
            });

            const sourceDataset = {
                data_type: TDEIDataType.osw
            };
            const targetDataset = {
                data_type: TDEIDataType.osw
            };

            const job_id = 303;
            const createJobDTO = CreateJobDTO.from({
                data_type: TDEIDataType.osw,
                job_type: JobType["Dataset-Spatial-Join"],
                status: JobStatus["IN-PROGRESS"],
                message: 'Job started',
                request_input: requestService,
                tdei_project_group_id: '',
                user_id: user_id,
            });

            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById")
                .mockResolvedValueOnce(sourceDataset as any)
                .mockResolvedValueOnce(targetDataset as any);
            jest.spyOn(jobService, "createJob").mockResolvedValueOnce(job_id);
            jest.spyOn(appContext.orchestratorService_v2_Instance!, "startWorkflow").mockResolvedValueOnce();

            // Act
            const result = await oswService.processSpatialQueryRequest(user_id, requestService);

            // Assert
            expect(result).toBe(job_id.toString());
            expect(oswService.jobServiceInstance.createJob).toHaveBeenCalledWith(createJobDTO);
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                job_id.toString(),
                WorkflowName.osw_spatial_join,
                expect.objectContaining({
                    job_id: job_id.toString(),
                    service: "spatial_join",
                    parameters: requestService,
                    user_id: user_id,
                }),
                user_id
            );
        });

        test("When all conditions are met with exclusive assignment method, Expect to create job, start workflow, and return job_id", async () => {
            // Arrange
            mockAppContext();
            const user_id = "mock-user-id";
            const requestService = SpatialJoinRequest.from({
                source_dataset_id: "mock-source-dataset-id",
                target_dataset_id: "mock-target-dataset-id",
                source_dimension: "edge",
                target_dimension: "point",
                join_condition: "ST_Contains(geometry_target, geometry_source)",
                transform_target: "ST_Buffer(geometry_target, 5)",
                transform_source: "",
                filter_target: "highway='footway' AND footway='sidewalk'",
                filter_source: "highway='street_lamp'",
                aggregate: ["array_agg(highway)"],
                attributes: ["highway"],
                assignment_method: "exclusive"
            });

            const sourceDataset = {
                data_type: TDEIDataType.osw
            };
            const targetDataset = {
                data_type: TDEIDataType.osw
            };

            const job_id = 303;
            const createJobDTO = CreateJobDTO.from({
                data_type: TDEIDataType.osw,
                job_type: JobType["Dataset-Spatial-Join"],
                status: JobStatus["IN-PROGRESS"],
                message: 'Job started',
                request_input: requestService,
                tdei_project_group_id: '',
                user_id: user_id,
            });

            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById")
                .mockResolvedValueOnce(sourceDataset as any)
                .mockResolvedValueOnce(targetDataset as any);
            jest.spyOn(jobService, "createJob").mockResolvedValueOnce(job_id);
            jest.spyOn(appContext.orchestratorService_v2_Instance!, "startWorkflow").mockResolvedValueOnce();

            // Act
            const result = await oswService.processSpatialQueryRequest(user_id, requestService);

            // Assert
            expect(result).toBe(job_id.toString());
            expect(oswService.jobServiceInstance.createJob).toHaveBeenCalledWith(createJobDTO);
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                job_id.toString(),
                WorkflowName.osw_spatial_join,
                expect.objectContaining({
                    job_id: job_id.toString(),
                    service: "spatial_join",
                    parameters: requestService,
                    user_id: user_id,
                }),
                user_id
            );
        });

        test("When all conditions are met with shared assignment method, Expect to create job, start workflow, and return job_id", async () => {
            // Arrange
            mockAppContext();
            const user_id = "mock-user-id";
            const requestService = SpatialJoinRequest.from({
                source_dataset_id: "mock-source-dataset-id",
                target_dataset_id: "mock-target-dataset-id",
                source_dimension: "edge",
                target_dimension: "point",
                join_condition: "ST_Contains(geometry_target, geometry_source)",
                transform_target: "ST_Buffer(geometry_target, 5)",
                transform_source: "",
                filter_target: "highway='footway' AND footway='sidewalk'",
                filter_source: "highway='street_lamp'",
                aggregate: ["array_agg(highway)"],
                attributes: ["highway"],
                assignment_method: "shared"
            });

            const sourceDataset = {
                data_type: TDEIDataType.osw
            };
            const targetDataset = {
                data_type: TDEIDataType.osw
            };

            const job_id = 303;
            const createJobDTO = CreateJobDTO.from({
                data_type: TDEIDataType.osw,
                job_type: JobType["Dataset-Spatial-Join"],
                status: JobStatus["IN-PROGRESS"],
                message: 'Job started',
                request_input: requestService,
                tdei_project_group_id: '',
                user_id: user_id,
            });

            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById")
                .mockResolvedValueOnce(sourceDataset as any)
                .mockResolvedValueOnce(targetDataset as any);
            jest.spyOn(jobService, "createJob").mockResolvedValueOnce(job_id);
            jest.spyOn(appContext.orchestratorService_v2_Instance!, "startWorkflow").mockResolvedValueOnce();

            // Act
            const result = await oswService.processSpatialQueryRequest(user_id, requestService);

            // Assert
            expect(result).toBe(job_id.toString());
            expect(oswService.jobServiceInstance.createJob).toHaveBeenCalledWith(createJobDTO);
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                job_id.toString(),
                WorkflowName.osw_spatial_join,
                expect.objectContaining({
                    job_id: job_id.toString(),
                    service: "spatial_join",
                    parameters: requestService,
                    user_id: user_id,
                }),
                user_id
            );
        });
    });

    describe("Get OSW file by Id", () => {
        describe("Functional", () => {
            test("When requested for get OSW file by tdei_dataset_id, Expect to return FileEntity object", async () => {
                //Arrange
                jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                    .mockResolvedValue(Promise.resolve(<any>{
                        data_type: 'osw',
                        dataset_url: 'download-osw-url',
                        osm_url: "test-url",
                        metadata_url: 'metadata_url',
                        changeset_url: 'changeset_url',
                    }));
                mockCore();

                //Act
                const result = await oswService.getOswStreamById("tdei_dataset_id", "osw", "");
                //Assert
                expect(result instanceof FileEntity);
            });

            test("When requested for get OSW file by tdei_dataset_id and osm format, Expect to return FileEntity object", async () => {
                //Arrange
                jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                    .mockResolvedValue(Promise.resolve(<any>{
                        data_type: 'osw',
                        dataset_url: 'download-osw-url',
                        osm_url: "test-url",
                        metadata_url: 'metadata_url',
                        changeset_url: 'changeset_url',
                    }));
                mockCore();
                //Act
                const result = await oswService.getOswStreamById("tdei_dataset_id", "osw", "");
                //Assert
                expect(result instanceof FileEntity);
            });

            test("When requested for get OSW file by tdei_dataset_id and osw format, Expect to return FileEntity object", async () => {
                //Arrange
                jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                    .mockResolvedValue(Promise.resolve(<any>{
                        data_type: 'osw',
                        dataset_url: 'download-osw-url',
                        osm_url: "test-url",
                        metadata_url: 'metadata_url',
                        changeset_url: 'changeset_url',
                    }));

                mockCore();
                //Act
                const result = await oswService.getOswStreamById("tdei_dataset_id", "osw", "");
                //Assert
                expect(result instanceof FileEntity);
            });

            test("When requested for get OSW file where conversion for osm for tdei_dataset_id not available, Expect to throw HttpException", async () => {
                //Arrange
                jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                    .mockResolvedValue(Promise.resolve(<any>{
                        data_type: 'osw',
                        dataset_url: 'download-osw-url',
                        osm_url: "",
                        metadata_url: 'metadata_url',
                        changeset_url: 'changeset_url',
                    }));

                mockCore();
                //Act
                //Assert
                expect(oswService.getOswStreamById("tdei_dataset_id", "osm", "")).rejects.toThrow(HttpException);
            });

            test("When requested for get OSW file with invalid tdei_dataset_id, Expect to throw HttpException", async () => {
                //Arrange
                jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                    .mockRejectedValueOnce(new HttpException(404, "Not Found"));
                mockCore();

                //Act
                //Assert
                expect(oswService.getOswStreamById("tdei_dataset_id", "osw", "")).rejects.toThrow(HttpException);
            });

            test("When Core failed obtaing storage client, Expect to throw error", async () => {
                //Arrange
                jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                    .mockResolvedValue(Promise.resolve(<any>{
                        data_type: 'osw',
                        dataset_url: 'download-osw-url',
                        osm_url: "",
                        metadata_url: 'metadata_url',
                        changeset_url: 'changeset_url',
                    }));

                mockCore();
                //Overrride getStorageClient mock
                jest.spyOn(Core, "getStorageClient").mockImplementation(() => { return null; }
                );

                //Act
                //Assert
                expect(oswService.getOswStreamById("tdei_dataset_id", "", "")).rejects.toThrow();
            });
        });
    });

    describe('process format request', () => {

        it('should process the format request and return jobId', async () => {
            // Mock data
            const mockSource = 'mockSource';
            const mockTarget = 'mockTarget';
            const mockUploadedFile = <any>{
                originalname: 'mockFile.xml',
                buffer: Buffer.from('mockFileContent'),
            };
            const mockUserId = 'mockUserId';
            const mockUid = 'mockUid';
            const mockFolderPath = 'mockFolderPath';
            const mockRemoteUrl = Promise.resolve("mockRemoteUrl");

            // Mock storage service functions
            jest.spyOn(storageService, "generateRandomUUID").mockReturnValueOnce(mockUid);
            jest.spyOn(storageService, "getFormatJobPath").mockReturnValueOnce(mockFolderPath);
            jest.spyOn(storageService, "uploadFile").mockReturnValueOnce(mockRemoteUrl);

            mockAppContext();

            // Mock createOSWFormatJob function
            const mockJobId = 101;
            jest.spyOn(jobService, "createJob")
                .mockResolvedValue(mockJobId);

            // Mock OswFormatJobRequest.from function
            const mockOswFormatRequest = {
                jobId: mockJobId,
                source: mockSource,
                target: mockTarget,
                sourceUrl: "mockRemoteUrl",
            };

            // Mock QueueMessage.from function
            const mockQueueMessage = {
                messageId: mockJobId,
                messageType: WorkflowName.osw_formatting_on_demand,
                data: mockOswFormatRequest,
            };

            // Execute the function
            const result = await oswService.processFormatRequest(mockSource, mockTarget, mockUploadedFile, mockUserId);

            // Assertions
            expect(storageService.generateRandomUUID).toHaveBeenCalled();
            expect(storageService.getFormatJobPath).toHaveBeenCalledWith(mockUid);
            expect(result).toBe(mockJobId.toString());
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                mockJobId.toString(),
                WorkflowName.osw_formatting_on_demand,
                expect.anything(),
                mockUserId
            );
        });
    });

    describe('calculate confidence metric', () => {
        const tdeiRecordId = 'tdei-dataset-id';
        const userId = 'user-id';


        it('should calculate confidence successfully', async () => {
            // Mock the behavior of getOSWRecordById
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{
                    data_type: 'osw',
                    download_osw_url: 'download-osw-url',
                    download_metadata_url: 'download-metadata-url',
                }));

            // Mock createOSWFormatJob function
            const mockJobId = 101;
            jest.spyOn(jobService, "createJob")
                .mockResolvedValue(mockJobId);

            // Mock the behavior of triggerWorkflow
            mockAppContext();

            // Call the function
            const result = await oswService.calculateConfidence(tdeiRecordId, undefined, userId);

            // Assertions
            expect(result).toBe(mockJobId.toString()); // Adjust based on your expected result
            expect(tdeiCoreService.getDatasetDetailsById).toHaveBeenCalledWith(tdeiRecordId);
            expect(jobService.createJob).toHaveBeenCalledWith(expect.anything()); // You may want to provide more specific expectations
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                mockJobId.toString(),
                WorkflowName.osw_confidence_on_demand,
                expect.anything(),
                userId
            );
        });

        it('should throw error for confidence request is not for osw dataset', async () => {
            // Mock the behavior of getOSWRecordById
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{
                    data_type: 'pathways',
                    download_osw_url: 'download-osw-url',
                    download_metadata_url: 'download-metadata-url',
                }));

            // Mock createOSWFormatJob function
            const mockJobId = 101;
            jest.spyOn(jobService, "createJob")
                .mockResolvedValue(mockJobId);

            // Mock the behavior of triggerWorkflow
            mockAppContext();

            // Call the function
            const resultAsync = oswService.calculateConfidence(tdeiRecordId, undefined, userId);

            // Assertions
            expect(tdeiCoreService.getDatasetDetailsById).toHaveBeenCalledWith(tdeiRecordId);
            expect(resultAsync).rejects.toThrow(InputException);

        });
    });

    describe('createQualityReportJob', () => {
        const tdei_dataset_id = 'tdei-dataset-id';
        const user_id = 'user-id';
        const mockJobId = 101;

        it('should create quality report job successfully when tdei_auth_token provided', async () => {
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{
                    data_type: 'osw',
                    latest_dataset_url: 'https://example.com/dataset.zip',
                }));

            jest.spyOn(jobService, "createJob").mockResolvedValue(mockJobId);
            mockAppContext();

            //mock auth host getUserDetails
            jest.spyOn(tdeiCoreService, "getUserDetails")
                .mockResolvedValue(Promise.resolve({ apiKey: 'fetched-api-key' }));

            const result = await oswService.createQualityReportJob(
                tdei_dataset_id,
                user_id,
                "username",
                'Bearer mock-token'
            );

            expect(result).toBe(mockJobId.toString());
            expect(tdeiCoreService.getDatasetDetailsById).toHaveBeenCalledWith(tdei_dataset_id);
            expect(jobService.createJob).toHaveBeenCalledWith(expect.objectContaining({
                job_type: 'Quality-Report',
                data_type: TDEIDataType.osw,
                request_input: { tdei_dataset_id },
            }));
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                mockJobId.toString(),
                WorkflowName.osw_quality_report,
                expect.objectContaining({
                    jobId: mockJobId.toString(),
                    tdei_dataset_ids: tdei_dataset_id,
                    tdei_api_key: 'fetched-api-key',
                    tdei_auth_token: 'Bearer mock-token',
                }),
                user_id
            );
            const workflowInput = (appContext.orchestratorService_v2_Instance!.startWorkflow as jest.Mock).mock.calls[0][2];
            expect(workflowInput.tdei_api_key).toBeTruthy();
            expect(workflowInput.tdei_auth_token).toBeTruthy();
            // No POI options chosen: the workflow still gets the key, empty (the report's default)
            expect(workflowInput.poi_types).toBe("");
            // No state is sent: the report works it out from the dataset's area
            expect(workflowInput).not.toHaveProperty("poi_state");
        });

        it('should record the POI options on the job and send them to the workflow', async () => {
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{ data_type: 'osw' }));
            jest.spyOn(jobService, "createJob").mockResolvedValue(mockJobId);
            mockAppContext();
            jest.spyOn(tdeiCoreService, "getUserDetails")
                .mockResolvedValue(Promise.resolve({ apiKey: 'fetched-api-key' }));

            const options = QualityReportRequest.from({ poi_types: ['civic', 'leisure'] });
            await oswService.createQualityReportJob(tdei_dataset_id, user_id, "username", 'Bearer mock-token', options);

            expect(jobService.createJob).toHaveBeenCalledWith(expect.objectContaining({
                request_input: { tdei_dataset_id, poi_types: ['civic', 'leisure'] },
            }));
            const workflowInput = (appContext.orchestratorService_v2_Instance!.startWorkflow as jest.Mock).mock.calls[0][2];
            expect(workflowInput.poi_types).toBe("civic,leisure");
            expect(workflowInput.pois_file_url).toBe("");
        });

        it('should store an uploaded pois_file, record its name on the job and send the report a read-only link', async () => {
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{ data_type: 'osw' }));
            jest.spyOn(jobService, "createJob").mockResolvedValue(mockJobId);
            mockAppContext();
            jest.spyOn(tdeiCoreService, "getUserDetails")
                .mockResolvedValue(Promise.resolve({ apiKey: 'fetched-api-key' }));
            const stored = 'https://store.blob.core.windows.net/osw/jobs/quality-report/2026/11/u1/pois.csv';
            const upload = jest.spyOn(storageService, "uploadFile").mockResolvedValueOnce(stored);
            const link = 'https://store.blob.core.windows.net/osw/jobs/quality-report/2026/11/u1/pois.csv?sp=r&sig=s';
            const getSASUrl = jest.fn().mockResolvedValue(link);
            jest.spyOn(Core, "getStorageClient").mockReturnValue(<any>{ getSASUrl });

            const pois_file = <any>{ originalname: 'my-pois.csv', buffer: Buffer.from('lat,lon,category,source,snapped\n') };
            await oswService.createQualityReportJob(tdei_dataset_id, user_id, "username", 'Bearer mock-token', new QualityReportRequest(), pois_file);

            expect(upload).toHaveBeenCalledWith(expect.stringMatching(/^jobs\/quality-report\/\d+\/\d+\/[^/]+\/pois\.csv$/), 'text/csv', expect.anything());
            expect(getSASUrl).toHaveBeenCalledWith('osw', 'jobs/quality-report/2026/11/u1/pois.csv', 72);
            // The job shows the file's name, never the link, which grants read access to it
            expect(jobService.createJob).toHaveBeenCalledWith(expect.objectContaining({
                request_input: { tdei_dataset_id, pois_file: 'my-pois.csv' },
            }));
            const workflowInput = (appContext.orchestratorService_v2_Instance!.startWorkflow as jest.Mock).mock.calls[0][2];
            expect(workflowInput.pois_file_url).toBe(link);
            expect(workflowInput.poi_types).toBe("");
        });

        it('should not create a job when the pois_file cannot be stored', async () => {
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{ data_type: 'osw' }));
            const create = jest.spyOn(jobService, "createJob").mockResolvedValue(mockJobId);
            jest.spyOn(Core, "getStorageClient").mockReturnValue(<any>{ getSASUrl: jest.fn() });
            jest.spyOn(storageService, "uploadFile").mockRejectedValueOnce(new Error("storage unavailable"));

            const pois_file = <any>{ originalname: 'my-pois.csv', buffer: Buffer.from('lat,lon,category,source,snapped\n') };
            await expect(oswService.createQualityReportJob(tdei_dataset_id, user_id, undefined, 'Bearer mock-token', new QualityReportRequest(), pois_file))
                .rejects.toThrow("storage unavailable");
            expect(create).not.toHaveBeenCalled();
        });

        it('should throw InputException when tdei_auth_token is missing', async () => {
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{ data_type: 'osw' }));

            await expect(oswService.createQualityReportJob(
                tdei_dataset_id,
                user_id,
                undefined
            )).rejects.toThrow(InputException);

            expect(tdeiCoreService.getDatasetDetailsById).not.toHaveBeenCalled();
        });

        it('should throw InputException when api key cannot be resolved (no tdei_api_key and no username)', async () => {
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{
                    data_type: 'osw',
                    latest_dataset_url: 'https://example.com/dataset.zip',
                }));

            await expect(oswService.createQualityReportJob(
                tdei_dataset_id,
                user_id,
                "username",
                'Bearer mock-token'
            )).rejects.toThrow(InputException);
        });

        it('should throw InputException when dataset is not osw', async () => {
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{ data_type: 'pathways' }));

            await expect(oswService.createQualityReportJob(tdei_dataset_id, user_id, undefined, 'Bearer mock-token'))
                .rejects.toThrow(InputException);
            expect(tdeiCoreService.getDatasetDetailsById).toHaveBeenCalledWith(tdei_dataset_id);
        });

        it('should throw InputException when username provided but API key not found from AUTH_HOST', async () => {
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById")
                .mockResolvedValue(Promise.resolve(<any>{
                    data_type: 'osw',
                    latest_dataset_url: 'https://example.com/dataset.zip',
                }));
            jest.spyOn(tdeiCoreService, "getUserDetails")
                .mockResolvedValue(Promise.resolve({}));

            await expect(oswService.createQualityReportJob(
                tdei_dataset_id,
                user_id,
                "username",
                'Bearer mock-token'
            )).rejects.toThrow(InputException);
        });
    });

    describe('process validation only request', () => {
        const userId = 'user-id';
        const datasetFile = {
            originalname: 'original-name.zip',
            buffer: Buffer.from('file-content'),
        };

        it('should process validation request successfully', async () => {
            // Mock the behavior of storageService
            jest.spyOn(storageService, "generateRandomUUID")
                .mockReturnValue('uuid');
            jest.spyOn(storageService, "getValidationJobPath")
                .mockReturnValue('validation-job-path');
            jest.spyOn(storageService, "uploadFile")
                .mockResolvedValue('dataset-upload-url');

            // Mock the behavior of dbClient
            const mockJobId = 101;
            jest.spyOn(jobService, "createJob")
                .mockResolvedValue(mockJobId);

            // Mock the behavior of triggerWorkflow
            mockAppContext();
            // Call the function
            const result = await oswService.processValidationOnlyRequest(userId, datasetFile);

            // Assertions
            expect(result).toBe(mockJobId.toString()); // Adjust based on your expected result
            expect(storageService.generateRandomUUID).toHaveBeenCalled();
            expect(storageService.getValidationJobPath).toHaveBeenCalledWith('uuid');
            expect(storageService.uploadFile).toHaveBeenCalledWith('validation-job-path/original-name.zip', 'application/zip', expect.anything());
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                mockJobId.toString(),
                WorkflowName.osw_validation_only,
                expect.anything(),
                userId
            );
        });
    });

    describe('create dataset sanitization job', () => {
        const userId = 'user-id';
        const datasetFile = {
            originalname: 'original-name.zip',
            buffer: Buffer.from('file-content'),
        };

        it('should create sanitization job successfully', async () => {
            jest.spyOn(storageService, "generateRandomUUID")
                .mockReturnValue('uuid');
            jest.spyOn(storageService, "getValidationJobPath")
                .mockReturnValue('validation-job-path');
            jest.spyOn(storageService, "uploadFile")
                .mockResolvedValue('dataset-upload-url');

            const mockJobId = 202;
            jest.spyOn(jobService, "createJob")
                .mockResolvedValue(mockJobId);

            mockAppContext();

            const result = await oswService.createDataSanitizationJob(userId, datasetFile as any);

            expect(result).toBe(mockJobId.toString());
            expect(storageService.generateRandomUUID).toHaveBeenCalled();
            expect(storageService.getValidationJobPath).toHaveBeenCalledWith('uuid');
            expect(storageService.uploadFile).toHaveBeenCalledWith(
                'validation-job-path/original-name.zip',
                'application/zip',
                expect.anything()
            );
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                mockJobId.toString(),
                WorkflowName.osw_dataset_sanitization,
                expect.objectContaining({
                    job_id: mockJobId.toString(),
                    user_id: userId,
                    file_upload_path: 'dataset-upload-url',
                    file_upload_name: 'original-name.zip'
                }),
                userId
            );
        });
    });

    describe('process publish request', () => {
        const userId = 'user-id';
        const tdeiRecordId = 'tdei-dataset-id';

        it('should process publish request successfully', async () => {
            // Mock the behavior of dbClient
            jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{ rowCount: 0 });// Assume no overlap

            // Mock the behavior of getOSWRecordById and getOSWMetadataById
            const oswRecordMock = { valid_from: '2023-12-01', valid_to: '2023-12-12', data_type: 'osw', status: 'Pre-Release', tdei_project_group_id: 'project-group-id', download_osw_url: 'download-url', getOverlapQuery: jest.fn() };
            const getOSWRecordByIdSpy = jest.spyOn(tdeiCoreService, 'getDatasetDetailsById').mockResolvedValue(<any>oswRecordMock);
            const validateDatasetDatesSpy = jest.spyOn(tdeiCoreService, 'validateDatasetDates').mockReturnValue(true);

            const mockJobId = 101;
            jest.spyOn(jobService, "createJob")
                .mockResolvedValue(mockJobId);

            // Mock the behavior of triggerWorkflow and obseleteAnyExistingWorkflowHistory
            mockAppContext();
            // jest.spyOn(workflowDatabaseService, 'obseleteAnyExistingWorkflowHistory').mockResolvedValue(true);

            // Call the function
            const result = await oswService.processPublishRequest(userId, tdeiRecordId);

            // Assertions
            expect(result).toBe(mockJobId.toString()); // Adjust based on your expected result
            expect(getOSWRecordByIdSpy).toHaveBeenCalledWith(tdeiRecordId);
            // expect(dbClient.query).toHaveBeenCalled();
            expect(validateDatasetDatesSpy).toHaveBeenCalled();
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                mockJobId.toString(),
                WorkflowName.osw_publish,
                expect.anything(),
                userId
            );
            // expect(workflowDatabaseService.obseleteAnyExistingWorkflowHistory).toHaveBeenCalledWith(mockJobId.toString(), undefined);
        });
    });

    describe('process upload request', () => {
        const uploadRequestObject: IUploadRequest = {
            tdei_service_id: 'service-id',
            tdei_project_group_id: 'project-group-id',
            user_id: 'user-id',
            derived_from_dataset_id: "",
            datasetFile: [
                {
                    originalname: 'dataset.zip',
                    buffer: Buffer.from('mocked-dataset-content'),
                },
            ],
            metadataFile: [
                {
                    originalname: 'metadata.json',
                    buffer: Buffer.from(`{"dataset_detail": {
                        "name": "test-flex",
                        "description": "test2",
                        "version": "1.0",
                        "custom_metadata": null,
                        "collected_by": "mahesh",
                        "collection_date": "2023-01-01T00:00:00",
                        "valid_from": "2024-02-28T17:09:39.767191",
                        "valid_to": null,
                        "collection_method": "manual",
                        "data_source": "3rdParty",
                        "dataset_area": {
                            "type": "FeatureCollection",
                            "features": [
                                {
                                    "type": "Feature",
                                    "properties": {},
                                    "geometry": {
                                        "coordinates": [
                                            [
                                                [
                                                    77.5880749566162,
                                                    12.974950278991258
                                                ],
                                                [
                                                    77.58823422871711,
                                                    12.970666567100878
                                                ],
                                                [
                                                    77.59399987874258,
                                                    12.97240489386435
                                                ],
                                                [
                                                    77.59374504338194,
                                                    12.97526069002987
                                                ],
                                                [
                                                    77.5880749566162,
                                                    12.974950278991258
                                                ]
                                            ]
                                        ],
                                        "type": "Polygon"
                                    }
                                }
                            ]
                        },
                        "schema_version": "v0.2"
                    }
                }`),
                },
            ],
            changesetFile: undefined,
        };

        it('should process upload request successfully', async () => {
            // Mock the behavior of getServiceById
            jest.spyOn(tdeiCoreService, "getServiceById")
                .mockResolvedValue({
                    owner_project_group: "project-group-id"
                } as ServiceEntity);

            mockCore();
            mockAppContext();
            jest.spyOn(dbClient, "query")
                .mockResolvedValue(<any>{ tdei_project_group_id: 'project-group-id' });
            const mockJobId = 101;
            jest.spyOn(jobService, "createJob")
                .mockResolvedValue(mockJobId);
            // Mock the behavior of validateMetadata
            const validateMetadataSpy = jest.spyOn(tdeiCoreService, 'validateMetadata').mockResolvedValue(true);
            const uploadSpy = jest.spyOn(storageService, 'uploadFile').mockResolvedValue("file-path");
            jest.spyOn(storageService, "generateRandomUUID").mockReturnValueOnce('mocked-uuid');
            Utility.calculateTotalSize = jest.fn().mockReturnValue(1000);

            // Mock the behavior of checkMetaNameAndVersionUnique
            // jest.spyOn(tdeiCoreService, 'checkMetaNameAndVersionUnique').mockResolvedValue(false);

            // Call the function
            const result = await oswService.processUploadRequest(uploadRequestObject);

            // Assertions
            expect(dbClient.query).toHaveBeenCalled();
            expect(validateMetadataSpy).toHaveBeenCalled(); // You may want to improve this assertion
            expect(uploadSpy).toHaveBeenCalledTimes(2); // Two files: dataset and metadata
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                mockJobId.toString(),
                WorkflowName.osw_upload,
                expect.any(Object),
                uploadRequestObject.user_id
            );
            expect(result).toEqual(mockJobId.toString()); // Adjust the expected value based on your implementation
        });

        it('should throw ServiceNotFoundException if service id not found', async () => {
            // Mock the behavior of getServiceById
            jest.spyOn(tdeiCoreService, "getServiceById")
                .mockResolvedValue(undefined);
            jest.spyOn(dbClient, "query").mockResolvedValue({ rowCount: 0 } as any);
            // Call the function
            expect(oswService.processUploadRequest(uploadRequestObject)).rejects.toThrow(expect.any(ServiceNotFoundException)); // Adjust the expected value based on your implementation
        });

        it('should throw InputException if metadata name and version not unique', async () => {
            // Mock the behavior of getServiceById
            jest.spyOn(tdeiCoreService, "getServiceById")
                .mockResolvedValue(
                    {
                        owner_project_group: "project-group-id"
                    } as ServiceEntity);

            jest.spyOn(dbClient, "query").mockResolvedValue({
                rowCount: 1, rows: [{
                    owner_project_group: "project-group-id"
                }]
            } as any);
            // Mock the behavior of validateMetadata
            const validateMetadataSpy = jest.spyOn(tdeiCoreService, 'validateMetadata').mockRejectedValueOnce(new InputException("Duplicate name"));

            // Mock the behavior of checkMetaNameAndVersionUnique
            // jest.spyOn(tdeiCoreService, 'checkMetaNameAndVersionUnique').mockResolvedValue(true);

            // Call the function
            expect(oswService.processUploadRequest(uploadRequestObject)).rejects.toThrow(expect.any(InputException)); // Adjust the expected value based on your implementation
        });

    });

    // describe("Process Dataset Flattening Request", () => {
    //     test("When override is false and there is an existing record, expect to throw InputException", async () => {
    //         // Arrange
    //         const tdei_dataset_id = "test_id";
    //         const override = false;
    //         const queryResult = <QueryResult<any>>{
    //             rowCount: 1
    //         };
    //         jest.spyOn(tdeiCoreService, "getDatasetDetailsById").mockResolvedValueOnce(new DatasetEntity({ data_type: "osw" }));
    //         jest.spyOn(dbClient, "query").mockResolvedValueOnce(queryResult);

    //         // Act & Assert
    //         await expect(oswService.processDatasetFlatteningRequest("user_id", tdei_dataset_id, override)).rejects.toThrow(InputException);
    //         expect(dbClient.query).toHaveBeenCalledTimes(1);
    //     });

    //     test("When override is true, expect to create a new job and trigger the workflow", async () => {
    //         // Arrange
    //         const tdei_dataset_id = "test_id";
    //         const override = true;
    //         const job_id = "job_id";
    //         jest.spyOn(tdeiCoreService, "getDatasetDetailsById").mockResolvedValueOnce(new DatasetEntity({ data_type: "osw" }));
    //         jest.spyOn(dbClient, "query").mockResolvedValue({ rows: [{ job_id }] } as any);
    //         // Mock the behavior of triggerWorkflow
    //         mockAppContext();
    //         // Act
    //         const result = await oswService.processDatasetFlatteningRequest("user_id", tdei_dataset_id, override);

    //         // Assert
    //         expect(dbClient.query).toHaveBeenCalledTimes(2);
    //         expect(appContext.orchestratorServiceInstance!.triggerWorkflow).toHaveBeenCalledWith(
    //             "ON_DEMAND_DATASET_FLATTENING_REQUEST_WORKFLOW",
    //             expect.any(QueueMessage)
    //         );
    //         expect(result).toBe(job_id);
    //     });
    // });

    describe("processBboxRequest", () => {
        test("Should create a backend job and trigger the workflow", async () => {
            // Arrange
            const backendRequest: BboxServiceRequest = {
                user_id: "user_id",
                service: "service",
                parameters: {
                    tdei_dataset_id: "string",
                    bbox: "string"
                }
            };
            jest.spyOn(tdeiCoreService, 'getDatasetDetailsById').mockResolvedValueOnce(new DatasetEntity({ data_type: "osw", tdei_project_group_id: 'project-group-id' }));

            const mockJobId = "job_id";
            const mockWorkflowIdentifier = "osm_dataset_bbox";

            const queryResult = <QueryResult<any>>{
                rowCount: 1,
                rows: [{ job_id: mockJobId }],
            };
            jest.spyOn(dbClient, "query").mockResolvedValueOnce(queryResult);

            mockAppContext();
            // Act
            const result = await oswService.processBboxRequest(backendRequest, "osm");

            // Assert
            expect(dbClient.query).toHaveBeenCalledTimes(1);
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                mockJobId.toString(),
                mockWorkflowIdentifier,
                expect.any(Object),
                backendRequest.user_id
            );
            expect(result).toBe(mockJobId);
        });

        test("Should throw an error if an exception occurs", async () => {
            // Arrange
            const backendRequest: BboxServiceRequest = {
                user_id: "user_id",
                service: "service",
                parameters: {
                    tdei_dataset_id: "string",
                    bbox: "string"
                }
            };

            const mockError = new Error("Some error message");

            jest.spyOn(dbClient, "query").mockRejectedValueOnce(mockError);

            // Act & Assert
            await expect(oswService.processBboxRequest(backendRequest, "osm")).rejects.toThrow(mockError);
        });
    });

    describe("processDatasetTagRoadRequest", () => {
        test("When dataset is not in Pre-Release state, Expect to throw InputException", async () => {
            // Arrange
            const backendRequest = {
                parameters: {
                    source_dataset_id: "mock-source-dataset-id",
                    target_dataset_id: "mock-source-dataset-id",
                },
                service: "mock-service",
                user_id: "mock-user-id",
            };
            const dataset = {
                status: RecordStatus["Publish"],
                data_type: TDEIDataType.osw,
            } as any;
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset);

            // Act & Assert
            await expect(oswService.processDatasetTagRoadRequest(backendRequest)).rejects.toThrow(
                new InputException(
                    `Dataset ${backendRequest.parameters.source_dataset_id} is not in Pre-Release state. Dataset road tagging request allowed in Pre-Release state only.`
                )
            );
        });

        test("When requested with pathways dataset , Expect to throw InputException", async () => {
            // Arrange
            const backendRequest = {
                parameters: {
                    source_dataset_id: "mock-source-dataset-id",
                    target_dataset_id: "mock-source-dataset-id",
                },
                service: "mock-service",
                user_id: "mock-user-id",
            };
            const dataset = {
                status: RecordStatus["Pre-Release"],
                data_type: TDEIDataType.pathways,
            } as any;
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset);

            // Act & Assert
            await expect(oswService.processDatasetTagRoadRequest(backendRequest)).rejects.toThrow(
                new InputException(
                    `Dataset ${backendRequest.parameters.source_dataset_id} is not an osw dataset.`
                )
            );
        });

        test("When dataset is in Pre-Release state, Expect to create job and trigger workflow", async () => {
            // Arrange
            const backendRequest = {
                parameters: {
                    source_dataset_id: "mock-source-dataset-id",
                    target_dataset_id: "mock-source-dataset-id",
                },
                service: "mock-service",
                user_id: "mock-user-id",
            };
            const dataset = {
                status: RecordStatus["Pre-Release"],
                data_type: TDEIDataType.osw,
            } as any;
            const job = CreateJobDTO.from({
                data_type: TDEIDataType.osw,
                job_type: JobType["Dataset-Road-Tag"],
                status: JobStatus["IN-PROGRESS"],
                message: "Job started",
                request_input: {
                    service: backendRequest.service,
                    user_id: backendRequest.user_id,
                    parameters: backendRequest.parameters,
                },
                tdei_project_group_id: "",
                user_id: backendRequest.user_id,
            });
            const job_id = 111;
            const queueMessage = QueueMessage.from({
                messageId: job_id.toString(),
                messageType: "osw_dataset_road_tag",
                data: {
                    service: backendRequest.service,
                    user_id: backendRequest.user_id,
                    parameters: backendRequest.parameters,
                },
                publishedDate: "2024-04-02T10:04:58.734Z"
            });
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset);
            jest.spyOn(oswService.jobServiceInstance, "createJob").mockResolvedValueOnce(job_id);
            mockAppContext();

            // Act
            const result = await oswService.processDatasetTagRoadRequest(backendRequest);

            // Assert
            expect(result).toBe(job_id.toString());
            expect(oswService.jobServiceInstance.createJob).toHaveBeenCalledWith(job);
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                job_id.toString(),
                "osw_dataset_road_tag",
                expect.any(Object),
                backendRequest.user_id
            );
        });
    });

    describe("processUnionRequest", () => {
        const config = {
            snap: { mode: "default", proximity: 1 },
            connect: {
                mode: "custom",
                rules: [{ name: "kerbed-crossing", from: "crossing", to: "sidewalk", operation: "geometry", proximity: 1, node_tags: { barrier: "kerb" } }]
            },
            extensions: { mode: "default", points: { proximity: 1 }, lines: { proximity: 2.5 } }
        };

        const mockOswDatasets = () => jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById")
            .mockResolvedValueOnce({ data_type: TDEIDataType.osw } as any)
            .mockResolvedValueOnce({ data_type: TDEIDataType.osw } as any);

        test("When tdei_dataset_id_one dataset is not a osw dataset, Expect to throw InputException", async () => {
            mockAppContext();
            // Arrange
            const user_id = "mock-user-id";
            const requestService = UnionRequest.from({
                tdei_dataset_id_one: "mock-source-dataset-id",
                tdei_dataset_id_two: "mock-target-dataset-id"
            });
            const job_id = 303;
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue({
                data_type: TDEIDataType.flex
            } as any);
            jest.spyOn(jobService, "createJob").mockResolvedValue(job_id);

            // Act & Assert
            await expect(oswService.processUnionRequest(user_id, requestService)).rejects.toThrow(InputException);
        });

        test("When tdei_dataset_id_two dataset is not a osw dataset, Expect to throw InputException", async () => {
            // Arrange
            mockAppContext();
            const user_id = "mock-user-id";
            const requestService = UnionRequest.from({
                tdei_dataset_id_one: "mock-source-dataset-id",
                tdei_dataset_id_two: "mock-target-dataset-id"
            });

            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValueOnce({
                data_type: TDEIDataType.osw
            } as any).mockResolvedValueOnce({
                data_type: TDEIDataType.pathways
            } as any);

            // Act & Assert
            await expect(oswService.processUnionRequest(user_id, requestService)).rejects.toThrow(InputException);
        });

        test("When all conditions are met, Expect to create job, start workflow, and return job_id", async () => {
            // Arrange
            mockAppContext();
            const user_id = "mock-user-id";
            const requestService = UnionRequest.from({
                tdei_dataset_id_one: "mock-source-dataset-id",
                tdei_dataset_id_two: "mock-target-dataset-id",
                config
            });
            const parameters = {
                tdei_dataset_id_one: "mock-source-dataset-id",
                tdei_dataset_id_two: "mock-target-dataset-id",
                config
            };

            const job_id = 303;
            const createJobDTO = CreateJobDTO.from({
                data_type: TDEIDataType.osw,
                job_type: JobType["Dataset-Union"],
                status: JobStatus["IN-PROGRESS"],
                message: 'Job started',
                request_input: parameters,
                tdei_project_group_id: '',
                user_id: user_id,
            });

            mockOswDatasets();
            const dbSpy = jest.spyOn(dbClient, "query").mockResolvedValueOnce({ rows: [{}] } as any);
            jest.spyOn(jobService, "createJob").mockResolvedValueOnce(job_id);
            jest.spyOn(appContext.orchestratorService_v2_Instance!, "startWorkflow").mockResolvedValueOnce();

            // Act
            const result = await oswService.processUnionRequest(user_id, requestService);

            // Assert
            expect(result).toBe(job_id.toString());
            expect(dbSpy).toHaveBeenCalledWith({
                text: 'SELECT content.union5_validate_config($1::jsonb)',
                values: [JSON.stringify(config)],
            });
            expect(oswService.jobServiceInstance.createJob).toHaveBeenCalledWith(createJobDTO);
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                job_id.toString(),
                WorkflowName.osw_union_dataset,
                {
                    job_id: job_id.toString(),
                    service: "union_dataset",
                    parameters: parameters,
                    user_id: user_id,
                    tdei_dataset_id_one: "mock-source-dataset-id",
                    tdei_dataset_id_two: "mock-target-dataset-id",
                    register_dataset: "no",
                    registered_tdei_dataset_id: "",
                },
                user_id
            );
        });

        test("When config is omitted, Expect an empty config to be checked, recorded and sent", async () => {
            // Arrange
            mockAppContext();
            const user_id = "mock-user-id";
            const requestService = UnionRequest.from({
                tdei_dataset_id_one: "mock-source-dataset-id",
                tdei_dataset_id_two: "mock-target-dataset-id"
            });

            mockOswDatasets();
            const dbSpy = jest.spyOn(dbClient, "query").mockResolvedValueOnce({ rows: [{}] } as any);
            jest.spyOn(jobService, "createJob").mockResolvedValueOnce(505);
            jest.spyOn(appContext.orchestratorService_v2_Instance!, "startWorkflow").mockResolvedValueOnce();

            // Act
            await oswService.processUnionRequest(user_id, requestService);

            // Assert
            expect(dbSpy).toHaveBeenCalledWith(expect.objectContaining({ values: ["{}"] }));
            const createdJob = (jobService.createJob as jest.Mock).mock.calls[0][0];
            expect(createdJob.request_input).toEqual({
                tdei_dataset_id_one: "mock-source-dataset-id",
                tdei_dataset_id_two: "mock-target-dataset-id",
                config: {}
            });
            const workflowInput = (appContext.orchestratorService_v2_Instance!.startWorkflow as jest.Mock).mock.calls[0][2];
            expect(workflowInput.parameters.config).toEqual({});
        });

        test("When config is a JSON string, Expect it to be sent to the workflow as an object", async () => {
            // Arrange
            mockAppContext();
            const user_id = "mock-user-id";
            const requestService = UnionRequest.from({
                tdei_dataset_id_one: "mock-source-dataset-id",
                tdei_dataset_id_two: "mock-target-dataset-id",
                config: JSON.stringify(config)
            });

            mockOswDatasets();
            jest.spyOn(dbClient, "query").mockResolvedValueOnce({ rows: [{}] } as any);
            jest.spyOn(jobService, "createJob").mockResolvedValueOnce(606);
            jest.spyOn(appContext.orchestratorService_v2_Instance!, "startWorkflow").mockResolvedValueOnce();

            // Act
            await oswService.processUnionRequest(user_id, requestService);

            // Assert
            const workflowInput = (appContext.orchestratorService_v2_Instance!.startWorkflow as jest.Mock).mock.calls[0][2];
            expect(workflowInput.parameters.config).toEqual(config);
        });

        test("When the database rejects the config, Expect InputException with its message and no job", async () => {
            // Arrange
            mockAppContext();
            const user_id = "mock-user-id";
            const requestService = UnionRequest.from({
                tdei_dataset_id_one: "mock-source-dataset-id",
                tdei_dataset_id_two: "mock-target-dataset-id",
                config: { snap: { mode: "default", proximity: 9 } }
            });
            const dbError: any = new Error("config.snap.proximity: must be at least 0 and at most 5 (got 9)");
            dbError.code = "22023";

            mockOswDatasets();
            jest.spyOn(dbClient, "query").mockRejectedValueOnce(dbError);
            const createJobSpy = jest.spyOn(jobService, "createJob");
            const workflowSpy = jest.spyOn(appContext.orchestratorService_v2_Instance!, "startWorkflow");

            // Act & Assert
            await expect(oswService.processUnionRequest(user_id, requestService)).rejects.toThrow(
                new InputException("config.snap.proximity: must be at least 0 and at most 5 (got 9)")
            );
            expect(createJobSpy).not.toHaveBeenCalled();
            expect(workflowSpy).not.toHaveBeenCalled();
        });

        test("When checking the config fails for another reason, Expect the error to propagate", async () => {
            // Arrange
            mockAppContext();
            const user_id = "mock-user-id";
            const requestService = UnionRequest.from({
                tdei_dataset_id_one: "mock-source-dataset-id",
                tdei_dataset_id_two: "mock-target-dataset-id"
            });
            const dbError: any = new Error("function content.union5_validate_config(jsonb) does not exist");
            dbError.code = "42883";

            mockOswDatasets();
            jest.spyOn(dbClient, "query").mockRejectedValueOnce(dbError);
            const createJobSpy = jest.spyOn(jobService, "createJob");

            // Act & Assert
            await expect(oswService.processUnionRequest(user_id, requestService)).rejects.toBe(dbError);
            expect(createJobSpy).not.toHaveBeenCalled();
        });

        test("When register_dataset is yes, Expect the existing union workflow to start with registration fields", async () => {
            mockAppContext();
            const user_id = "mock-user-id";
            const requestService = UnionRequest.from({
                tdei_dataset_id_one: "mock-source-dataset-id",
                tdei_dataset_id_two: "mock-target-dataset-id",
                register_dataset: "yes",
                project_group_id: "pg-1",
                service_id: "svc-1",
            });

            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById")
                .mockResolvedValueOnce({ data_type: TDEIDataType.osw, name: "Alpha" } as any)
                .mockResolvedValueOnce({ data_type: TDEIDataType.osw, name: "Beta" } as any);
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getProjectGroupById")
                .mockResolvedValueOnce({ project_group_id: "pg-1", name: "Seattle" });
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getServiceById")
                .mockResolvedValueOnce({ service_type: TDEIDataType.osw, owner_project_group: "pg-1" } as any);
            jest.spyOn(Utility, "authorizeRoles").mockResolvedValueOnce(true);
            jest.spyOn(oswService.tdeiCoreServiceInstance, "validateMetadata").mockResolvedValueOnce(true);
            jest.spyOn(storageService, "generateRandomUUID").mockReturnValueOnce("registered-id");
            jest.spyOn(storageService, "getFolderPath").mockReturnValueOnce("pg-1/registered-id");
            jest.spyOn(storageService, "uploadFile").mockResolvedValueOnce("https://blob/metadata.json");
            jest.spyOn(dbClient, "query").mockResolvedValueOnce({ rows: [{}] } as any);
            jest.spyOn(jobService, "createJob").mockResolvedValueOnce(707);
            jest.spyOn(appContext.orchestratorService_v2_Instance!, "startWorkflow").mockResolvedValueOnce();

            const result = await oswService.processUnionRequest(user_id, requestService);

            expect(result).toBe("707");
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                "707",
                WorkflowName.osw_union_dataset,
                expect.objectContaining({
                    register_dataset: "yes",
                    registered_tdei_dataset_id: "registered-id",
                    tdei_project_group_id: "pg-1",
                    tdei_service_id: "svc-1",
                    metadata_url: "https://blob/metadata.json",
                }),
                user_id
            );
        });
    });

    describe("processSelfMergeRequest", () => {
        test("When tdei_dataset_id dataset is not a osw dataset, Expect to throw InputException", async () => {
            mockAppContext();
            const user_id = "mock-user-id";
            const requestService = SelfMergeRequest.from({
                tdei_dataset_id: "mock-source-dataset-id"
            });

            const job_id = 303;
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue({
                data_type: TDEIDataType.flex
            } as any);
            jest.spyOn(jobService, "createJob").mockResolvedValue(job_id);

            await expect(oswService.processSelfMergeRequest(user_id, requestService)).rejects.toThrow(InputException);
        });

        test("When all conditions are met, Expect to create job, start workflow, and return job_id", async () => {
            mockAppContext();
            const user_id = "mock-user-id";
            const requestService = SelfMergeRequest.from({
                tdei_dataset_id: "mock-dataset-id"
            });

            const dataset = {
                data_type: TDEIDataType.osw
            };

            const job_id = 304;
            const createJobDTO = CreateJobDTO.from({
                data_type: TDEIDataType.osw,
                job_type: JobType["Dataset-Self-Merge"],
                status: JobStatus["IN-PROGRESS"],
                message: 'Job started',
                request_input: {
                    tdei_dataset_id: requestService.tdei_dataset_id,
                    proximity: requestService.proximity,
                },
                tdei_project_group_id: '',
                user_id: user_id,
            });

            const workflowParameters = {
                tdei_dataset_id: requestService.tdei_dataset_id,
                proximity: requestService.proximity,
            };

            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById")
                .mockResolvedValueOnce(dataset as any);
            jest.spyOn(jobService, "createJob").mockResolvedValueOnce(job_id);
            jest.spyOn(appContext.orchestratorService_v2_Instance!, "startWorkflow").mockResolvedValueOnce();

            // Act
            const result = await oswService.processSelfMergeRequest(user_id, requestService);

            // Assert
            expect(result).toBe(job_id.toString());
            expect(oswService.jobServiceInstance.createJob).toHaveBeenCalledWith(createJobDTO);
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                job_id.toString(),
                WorkflowName.osw_self_merge_dataset,
                expect.objectContaining({
                    job_id: job_id.toString(),
                    service: "self_merge_dataset",
                    parameters: workflowParameters,
                    tdei_dataset_id: requestService.tdei_dataset_id,
                    user_id: user_id,
                }),
                user_id
            );
        });
    });

    describe("OSW Service - calculateInclination", () => {
        test("When dataset is not in Pre-Release state, Expect to throw InputException", async () => {
            // Arrange
            const backendRequest = {
                parameters: {
                    dataset_id: "mock-dataset-id"
                },
                service: "mock-service",
                user_id: "mock-user-id",
            };
            const dataset = {
                status: RecordStatus["Publish"],
            } as any;
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset);

            // Act & Assert
            await expect(oswService.calculateInclination(backendRequest)).rejects.toThrow(
                new InputException(
                    `Dataset ${backendRequest.parameters.dataset_id} is not in Pre-Release state. Dataset incline tagging request allowed in Pre-Release state only.`
                )
            );
        });

        test("When dataset is non-OSW, Expect to throw InputException", async () => {
            // Arrange
            const backendRequest = {
                parameters: {
                    dataset_id: "mock-dataset-id"
                },
                service: "mock-service",
                user_id: "mock-user-id",
            };
            const dataset = {
                status: RecordStatus["Pre-Release"],
                data_type: TDEIDataType['pathways']
            } as any;
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset);

            // Act & Assert
            await expect(oswService.calculateInclination(backendRequest)).rejects.toThrow(
                new InputException(
                    `Dataset ${backendRequest.parameters.dataset_id} is not an osw dataset.`
                )
            );
        });

        test("When dataset is in Pre-Release state, Expect to create job and trigger workflow", async () => {
            // Arrange
            const backendRequest = {
                parameters: {
                    dataset_id: "mock-dataset-id"
                },
                service: "mock-service",
                user_id: "mock-user-id",
            };
            const dataset = {
                status: RecordStatus["Pre-Release"],
            } as any;

            // Correctly construct the job object
            const job = CreateJobDTO.from({
                data_type: TDEIDataType.osw,
                job_type: JobType["Dataset-Incline-Tag"],
                status: JobStatus["IN-PROGRESS"],
                message: "Job started",
                request_input: {
                    dataset_id: backendRequest.parameters.dataset_id, // Flattened structure as expected
                    user_id: backendRequest.user_id,
                },
                tdei_project_group_id: "",
                user_id: backendRequest.user_id, // Ensure user_id is included at the top level
            });

            const job_id = 111;

            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset);
            jest.spyOn(oswService.jobServiceInstance, "createJob").mockResolvedValueOnce(job_id);
            mockAppContext();

            // Act
            const result = await oswService.calculateInclination(backendRequest);

            // Assert
            expect(result).toBe(job_id.toString());
            expect(oswService.jobServiceInstance.createJob).toHaveBeenCalledWith(job); // Check correct job object
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                job_id.toString(),
                "osw_dataset_incline_tag",
                expect.any(Object), // Ensure the correct object is passed to the workflow
                backendRequest.user_id
            );
        });
    });

    describe("downloadFeedbacks", () => {
        afterEach(() => {
            jest.restoreAllMocks();
        });
        test.each(['csv', 'CSV'])("should return csv stream of feedbacks without limit for format %s", async (fmt) => {
            const rows = [{
                id: 1,
                tdei_project_group_id: 'pg1',
                project_group_name: 'PG',
                tdei_dataset_id: 'ds1',
                dataset_name: 'Dataset',
                dataset_element_id: 'way/1',
                feedback_text: 'test',
                customer_email: 'user@example.com',
                location_latitude: 1,
                location_longitude: 2,
                created_at: new Date('2025-01-01T00:00:00Z'),
                updated_at: new Date('2025-01-01T00:00:00Z'),
                status: 'open',
                due_date: new Date('2025-01-02T00:00:00Z')
            }];
            jest.spyOn(dbClient, 'query').mockResolvedValueOnce(<any>{ rows });
            const params = new FeedbackDownloadRequestParams({ tdei_project_group_id: 'pg1', format: fmt });

            const stream = await oswService.downloadFeedbacks(params);
            const chunks: Buffer[] = [];
            for await (const chunk of stream) {
                chunks.push(Buffer.from(chunk));
            }
            const csv = Buffer.concat(chunks as any).toString();
            const expected = 'id,project_group_id,project_group_name,dataset_id,dataset_name,dataset_element_id,feedback_text,reporter_email,location_latitude,location_longitude,created_at,updated_at,status,due_date\n' +
                '1,pg1,PG,ds1,Dataset,way/1,test,user@example.com,1,2,2025-01-01T00:00:00.000Z,2025-01-01T00:00:00.000Z,open,2025-01-02T00:00:00.000Z\n';

            expect(csv).toBe(expected);
            const query = (dbClient.query as jest.Mock).mock.calls[0][0];
            expect(query.text).not.toContain('LIMIT');
        });

        test.each(['geojson', 'geoJSON', 'GeoJSON', 'GEOJSON'])("should return geojson stream of feedbacks for format %s", async (fmt) => {
            const rows = [{
                id: 1,
                tdei_project_group_id: 'pg1',
                project_group_name: 'PG',
                tdei_dataset_id: 'ds1',
                dataset_name: 'Dataset',
                dataset_element_id: 'way/1',
                feedback_text: 'test',
                customer_email: 'user@example.com',
                location_latitude: 1,
                location_longitude: 2,
                created_at: new Date('2025-01-01T00:00:00Z'),
                updated_at: new Date('2025-01-01T00:00:00Z'),
                status: 'open',
                due_date: new Date('2025-01-02T00:00:00Z')
            }];
            jest.spyOn(dbClient, 'query').mockResolvedValueOnce(<any>{ rows });
            const params = new FeedbackDownloadRequestParams({ tdei_project_group_id: 'pg1', format: fmt });

            const stream = await oswService.downloadFeedbacks(params);
            const chunks: Buffer[] = [];
            for await (const chunk of stream) {
                chunks.push(Buffer.from(chunk));
            }
            const geojson = Buffer.concat(chunks as any).toString();
            const expected = JSON.stringify({
                type: 'FeatureCollection',
                features: [
                    {
                        type: 'Feature',
                        geometry: { type: 'Point', coordinates: [2, 1] },
                        properties: {
                            id: 1,
                            project_group_name: 'PG',
                            tdei_project_group_id: 'pg1',
                            dataset_name: 'Dataset',
                            tdei_dataset_id: 'ds1',
                            dataset_element_id: 'way/1',
                            feedback_text: 'test',
                            reporter_email: 'user@example.com',
                            created_at: '2025-01-01T00:00:00.000Z',
                            updated_at: '2025-01-01T00:00:00.000Z',
                            status: 'open',
                            due_date: '2025-01-02T00:00:00.000Z'
                        }
                    }
                ]
            });

            expect(geojson).toBe(expected);
        });

        test("should include limit when pagination provided", async () => {
            const rows: any[] = [];
            jest.spyOn(dbClient, 'query').mockResolvedValueOnce(<any>{ rows });
            const params = new FeedbackDownloadRequestParams({ tdei_project_group_id: 'pg1', page_size: 5, page_no: 2 });

            await oswService.downloadFeedbacks(params);
            const query = (dbClient.query as jest.Mock).mock.calls[0][0];
            expect(query.text).toContain('LIMIT 5');
            expect(query.text).toContain('OFFSET 5');
        });

        test("should map due_date alias to sort_by", async () => {
            const rows: any[] = [];
            jest.spyOn(dbClient, 'query').mockResolvedValueOnce(<any>{ rows });
            const params = new FeedbackDownloadRequestParams({ tdei_project_group_id: 'pg1', due_date: 'created_at' });

            await oswService.downloadFeedbacks(params);
            const query = (dbClient.query as jest.Mock).mock.calls[0][0];
            expect(query.text).toContain('ORDER BY fd.created_at');
        });

        test("should throw error when db query fails", async () => {
            const error = new Error('db error');
            jest.spyOn(dbClient, 'query').mockRejectedValueOnce(error);
            const params = new FeedbackDownloadRequestParams({ tdei_project_group_id: 'pg1' });

            await expect(oswService.downloadFeedbacks(params)).rejects.toThrow(error);
        });

        test("should throw error for unsupported format", async () => {
            const params = new FeedbackDownloadRequestParams({ tdei_project_group_id: 'pg1', format: 'json' });
            await expect(oswService.downloadFeedbacks(params)).rejects.toThrow(InputException);
        });
    });
    describe("OSW Service - generatePMTiles", () => {
        test("When dataset is valid and published, Expect to create job, start workflow, and return job_id", async () => {
            // Arrange
            const user_id = "mock-user-id";
            const tdei_dataset_id = "mock-dataset-id";
            const dataset = {
                data_type: "osw",
                status: "Publish",
                latest_dataset_url: "mock-url"
            };
            const job_id = 123;
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset as any);
            jest.spyOn(oswService.jobServiceInstance, "createJob").mockResolvedValueOnce(job_id);
            jest.spyOn(appContext.orchestratorService_v2_Instance!, "startWorkflow").mockResolvedValueOnce();

            // Act
            const result = await oswService.generatePMTiles(user_id, tdei_dataset_id);

            // Assert
            expect(oswService.tdeiCoreServiceInstance.getDatasetDetailsById).toHaveBeenCalledWith(tdei_dataset_id);
            expect(oswService.jobServiceInstance.createJob).toHaveBeenCalledWith(expect.objectContaining({
                data_type: "osw",
                job_type: "Dataset-PMTiles",
                status: "IN-PROGRESS",
                user_id: user_id,
                request_input: { tdei_dataset_id }
            }));
            expect(appContext.orchestratorService_v2_Instance!.startWorkflow).toHaveBeenCalledWith(
                job_id.toString(),
                WorkflowName.osw_generate_pmtiles,
                expect.objectContaining({
                    tdei_dataset_id,
                    job_id: job_id.toString(),
                    dataset_url: dataset.latest_dataset_url,
                    user_id
                }),
                user_id
            );
            expect(result).toBe(job_id.toString());
        });

        test("When dataset is not OSW, Expect to throw InputException", async () => {
            // Arrange
            const user_id = "mock-user-id";
            const tdei_dataset_id = "mock-dataset-id";
            const dataset = {
                data_type: "pathways",
                status: "Publish"
            };
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset as any);

            // Act & Assert
            await expect(oswService.generatePMTiles(user_id, tdei_dataset_id)).rejects.toThrow(InputException);
        });

        test("When dataset is not published, Expect to throw ForbiddenRequest", async () => {
            // Arrange
            const user_id = "mock-user-id";
            const tdei_dataset_id = "mock-dataset-id";
            const dataset = {
                data_type: "osw",
                status: "Draft"
            };
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset as any);

            // Act & Assert
            await expect(oswService.generatePMTiles(user_id, tdei_dataset_id)).rejects.toThrow(ForbiddenRequest);
        });

        test("When service throws error, Expect to propagate error", async () => {
            // Arrange
            const user_id = "mock-user-id";
            const tdei_dataset_id = "mock-dataset-id";
            const error = new Error("Unexpected error");
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockRejectedValue(error);

            // Act & Assert
            await expect(oswService.generatePMTiles(user_id, tdei_dataset_id)).rejects.toThrow(error);
        });
    });

    describe("OSW Service - updateDatasetVisibility", () => {
        test("When dataset is valid, published, and project group allows viewer, Expect to update visibility and return true", async () => {
            // Arrange
            const tdei_dataset_id = "mock-dataset-id";
            const allow_viewer_access = true;
            const dataset = {
                data_type: "osw",
                status: "Publish",
                tdei_project_group_id: "mock-project-group-id"
            };
            const pg_data_viewer_config = { dataset_viewer_allowed: true };
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset as any);
            jest.spyOn(oswService, "getProjectGroupDataviewerConfig").mockResolvedValue(pg_data_viewer_config as any);
            const dbSpy = jest.spyOn(dbClient, "query").mockResolvedValue(<any>{ rowCount: 1 });

            // Act
            const result = await oswService.updateDatasetVisibility(tdei_dataset_id, allow_viewer_access);

            // Assert
            expect(oswService.tdeiCoreServiceInstance.getDatasetDetailsById).toHaveBeenCalledWith(tdei_dataset_id);
            expect(oswService.getProjectGroupDataviewerConfig).toHaveBeenCalledWith(dataset.tdei_project_group_id);
            expect(dbSpy).toHaveBeenCalledWith(expect.objectContaining({
                text: expect.stringContaining("UPDATE content.dataset SET data_viewer_allowed = $1 WHERE tdei_dataset_id = $2"),
                values: [allow_viewer_access, tdei_dataset_id]
            }));
            expect(result).toBe(true);
        });

        test("When dataset is not OSW, Expect to throw InputException", async () => {
            // Arrange
            const tdei_dataset_id = "mock-dataset-id";
            const allow_viewer_access = true;
            const dataset = {
                data_type: "pathways",
                status: "Publish",
                tdei_project_group_id: "mock-project-group-id"
            };
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset as any);

            // Act & Assert
            await expect(oswService.updateDatasetVisibility(tdei_dataset_id, allow_viewer_access)).rejects.toThrow(InputException);
        });

        test("When dataset is not published, Expect to throw ForbiddenRequest", async () => {
            // Arrange
            const tdei_dataset_id = "mock-dataset-id";
            const allow_viewer_access = true;
            const dataset = {
                data_type: "osw",
                status: "Draft",
                tdei_project_group_id: "mock-project-group-id"
            };
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset as any);

            // Act & Assert
            await expect(oswService.updateDatasetVisibility(tdei_dataset_id, allow_viewer_access)).rejects.toThrow(ForbiddenRequest);
        });

        test("When project group config does not allow viewer, Expect to throw ForbiddenRequest", async () => {
            // Arrange
            const tdei_dataset_id = "mock-dataset-id";
            const allow_viewer_access = true;
            const dataset = {
                data_type: "osw",
                status: "Publish",
                tdei_project_group_id: "mock-project-group-id"
            };
            const pg_data_viewer_config = { dataset_viewer_allowed: false };
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset as any);
            jest.spyOn(oswService, "getProjectGroupDataviewerConfig").mockResolvedValue(pg_data_viewer_config as any);

            // Act & Assert
            await expect(oswService.updateDatasetVisibility(tdei_dataset_id, allow_viewer_access)).rejects.toThrow(ForbiddenRequest);
        });

        test("When dbClient.query throws error, Expect to propagate error", async () => {
            // Arrange
            const tdei_dataset_id = "mock-dataset-id";
            const allow_viewer_access = true;
            const dataset = {
                data_type: "osw",
                status: "Publish",
                tdei_project_group_id: "mock-project-group-id"
            };
            const pg_data_viewer_config = { dataset_viewer_allowed: true };
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(dataset as any);
            jest.spyOn(oswService, "getProjectGroupDataviewerConfig").mockResolvedValue(pg_data_viewer_config as any);
            const dbError = new Error("DB error");
            jest.spyOn(dbClient, "query").mockRejectedValue(dbError);

            // Act & Assert
            await expect(oswService.updateDatasetVisibility(tdei_dataset_id, allow_viewer_access)).rejects.toThrow(dbError);
        });
    });

    describe("OSW Service - getFeedbacks", () => {
        test("When query returns feedback rows, Expect to map and return FeedbackResponseDTO array", async () => {
            // Arrange
            const user_id = "mock-user-id";
            const params = {
                getQuery: jest.fn().mockReturnValue({
                    text: "SELECT ...",
                    values: ["val1"]
                })
            } as any;
            const dbRows = [
                {
                    tdei_project_group_id: "pgid1",
                    project_group_name: "Project Group 1",
                    tdei_dataset_id: "dsid1",
                    dataset_name: "Dataset 1",
                    feedback_text: "Feedback 1"
                },
                {
                    tdei_project_group_id: "pgid2",
                    project_group_name: "Project Group 2",
                    tdei_dataset_id: "dsid2",
                    dataset_name: "Dataset 2",
                    feedback_text: "Feedback 2"
                }
            ];
            jest.spyOn(dbClient, "query").mockResolvedValue(<any>{ rows: dbRows });

            // Act
            const result = await oswService.getFeedbacks(user_id, params);

            // Assert
            expect(params.getQuery).toHaveBeenCalledWith(user_id);
            expect(dbClient.query).toHaveBeenCalledWith({
                text: "SELECT ...",
                values: ["val1"]
            });
            expect(result).toHaveLength(2);
            expect(result[0].project_group).toEqual({
                tdei_project_group_id: "pgid1",
                name: "Project Group 1"
            });
            expect(result[0].dataset).toEqual({
                tdei_dataset_id: "dsid1",
                name: "Dataset 1"
            });
            expect(result[0].feedback_text).toBe("Feedback 1");
        });

        test("When dbClient.query throws error, Expect to propagate error", async () => {
            // Arrange
            const user_id = "mock-user-id";
            const params = {
                getQuery: jest.fn().mockReturnValue({
                    text: "SELECT ...",
                    values: ["val1"]
                })
            } as any;
            const dbError = new Error("DB error");
            jest.spyOn(dbClient, "query").mockRejectedValue(dbError);

            // Act & Assert
            await expect(oswService.getFeedbacks(user_id, params)).rejects.toThrow(dbError);
        });
    });

    describe("OSW Service - getFeedbacksMetadata", () => {
        test("When query returns metadata row, Expect to map and return FeedbackMetadataDTO", async () => {
            // Arrange
            const user_id = "mock-user-id";
            const tdei_project_group_id = "mock-project-group-id";
            const dbRows = [
                {
                    total_count: "5",
                    total_overdues: "2",
                    total_open: "3"
                }
            ];
            jest.spyOn(dbClient, "query").mockResolvedValue(<any>{ rows: dbRows });

            // Act
            const result = await oswService.getFeedbacksMetadata(user_id, tdei_project_group_id);

            // Assert
            expect(dbClient.query).toHaveBeenCalledWith(expect.objectContaining({
                text: expect.stringContaining("SELECT COUNT(fd.id) as total_count"),
                values: [tdei_project_group_id]
            }));
            expect(result).toEqual({
                total_count: 5,
                total_overdues: 2,
                total_open: 3
            });
        });

        test("When query returns no rows, Expect to return zeroed FeedbackMetadataDTO", async () => {
            // Arrange
            const user_id = "mock-user-id";
            const tdei_project_group_id = "mock-project-group-id";
            jest.spyOn(dbClient, "query").mockResolvedValue(<any>{ rows: [] });

            // Act
            const result = await oswService.getFeedbacksMetadata(user_id, tdei_project_group_id);

            // Assert
            expect(result).toEqual({
                total_count: 0,
                total_overdues: 0,
                total_open: 0
            });
        });

        test("When dbClient.query throws error, Expect to propagate error", async () => {
            // Arrange
            const user_id = "mock-user-id";
            const tdei_project_group_id = "mock-project-group-id";
            const dbError = new Error("DB error");
            jest.spyOn(dbClient, "query").mockRejectedValue(dbError);

            // Act & Assert
            await expect(oswService.getFeedbacksMetadata(user_id, tdei_project_group_id)).rejects.toThrow(dbError);
        });
    });

    describe("OSW Service - addFeedbackRequest", () => {
        test("When feedback is valid, Expect to insert feedback and return new feedback id", async () => {
            // Arrange
            const feedback = {
                tdei_project_id: "pgid1",
                tdei_dataset_id: "dsid1",
                feedback_text: "Test feedback",
                customer_email: "test@example.com",
                location_latitude: 12.34,
                location_longitude: 56.78,
                dataset_element_id: "elem1"
            } as any;
            const feedbackDataset = {
                data_type: "osw",
                tdei_project_group_id: "pgid1",
                data_viewer_allowed: true
            };
            const pg_data_viewer_config = { dataset_viewer_allowed: true, feedback_turnaround_time: { number: 2, units: "days" } };
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(feedbackDataset as any);
            jest.spyOn(oswService, "getProjectGroupDataviewerConfig").mockResolvedValue(pg_data_viewer_config as any);
            jest.spyOn(dbClient, "query").mockResolvedValue(<any>{ rows: [{ id: "new-feedback-id" }] });

            // Act
            const result = await oswService.addFeedbackRequest(feedback);

            // Assert
            expect(oswService.tdeiCoreServiceInstance.getDatasetDetailsById).toHaveBeenCalledWith(feedback.tdei_dataset_id);
            expect(oswService.getProjectGroupDataviewerConfig).toHaveBeenCalledWith(feedback.tdei_project_id);
            expect(dbClient.query).toHaveBeenCalled();
            expect(result).toBe("new-feedback-id");
        });

        test("When dataset is not OSW, Expect to throw InputException", async () => {
            // Arrange
            const feedback = {
                tdei_project_id: "pgid1",
                tdei_dataset_id: "dsid1"
            } as any;
            const feedbackDataset = {
                data_type: "pathways",
                tdei_project_group_id: "pgid1"
            };
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(feedbackDataset as any);

            // Act & Assert
            await expect(oswService.addFeedbackRequest(feedback)).rejects.toThrow(InputException);
        });

        test("When dataset does not belong to project group, Expect to throw InputException", async () => {
            // Arrange
            const feedback = {
                tdei_project_id: "pgid1",
                tdei_dataset_id: "dsid1"
            } as any;
            const feedbackDataset = {
                data_type: "osw",
                tdei_project_group_id: "pgid2"
            };
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(feedbackDataset as any);

            // Act & Assert
            await expect(oswService.addFeedbackRequest(feedback)).rejects.toThrow(InputException);
        });

        test("When dataset viewer not allowed, Expect to throw InputException", async () => {
            // Arrange
            const feedback = {
                tdei_project_id: "pgid1",
                tdei_dataset_id: "dsid1"
            } as any;
            const feedbackDataset = {
                data_type: "osw",
                tdei_project_group_id: "pgid1",
                data_viewer_allowed: false
            };
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(feedbackDataset as any);

            // Act & Assert
            await expect(oswService.addFeedbackRequest(feedback)).rejects.toThrow(InputException);
        });

        test("When project group config does not allow viewer, Expect to throw InputException", async () => {
            // Arrange
            const feedback = {
                tdei_project_id: "pgid1",
                tdei_dataset_id: "dsid1"
            } as any;
            const feedbackDataset = {
                data_type: "osw",
                tdei_project_group_id: "pgid1",
                data_viewer_allowed: true
            };
            const pg_data_viewer_config = { dataset_viewer_allowed: false };
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(feedbackDataset as any);
            jest.spyOn(oswService, "getProjectGroupDataviewerConfig").mockResolvedValue(pg_data_viewer_config as any);

            // Act & Assert
            await expect(oswService.addFeedbackRequest(feedback)).rejects.toThrow(InputException);
        });

        test("When dbClient.query throws error, Expect to propagate error", async () => {
            // Arrange
            const feedback = {
                tdei_project_id: "pgid1",
                tdei_dataset_id: "dsid1",
                feedback_text: "Test feedback",
                customer_email: "test@example.com",
                location_latitude: 12.34,
                location_longitude: 56.78,
                dataset_element_id: "elem1"
            } as any;
            const feedbackDataset = {
                data_type: "osw",
                tdei_project_group_id: "pgid1",
                data_viewer_allowed: true
            };
            const pg_data_viewer_config = { dataset_viewer_allowed: true, feedback_turnaround_time: { number: 2, units: "days" } };
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue(feedbackDataset as any);
            jest.spyOn(oswService, "getProjectGroupDataviewerConfig").mockResolvedValue(pg_data_viewer_config as any);
            const dbError = new Error("DB error");
            jest.spyOn(dbClient, "query").mockRejectedValue(dbError);

            // Act & Assert
            await expect(oswService.addFeedbackRequest(feedback)).rejects.toThrow(dbError);
        });
    });

    describe("OSW Service - updateFeedbackStatus", () => {
        afterEach(() => {
            jest.restoreAllMocks();
        });

        test("should return success report when updates applied", async () => {
            // Arrange
            const tdei_project_group_id = "pg1";
            const tdei_dataset_id = "ds1";
            const user_id = "user-1";
            const updates = [
                { id: 10, status: "resolved", resolution_status: "ok", resolution_description: "done" }
            ];

            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValueOnce({ data_type: TDEIDataType.osw } as any);
            jest.spyOn(oswService.tdeiCoreServiceInstance, "checkProjectGroupExistsById").mockResolvedValueOnce(true);

            // First dbClient.query -> check SELECT returns rowCount 1
            // Second dbClient.query -> UPDATE returns rowCount 1
            jest.spyOn(dbClient, "query")
                .mockResolvedValueOnce(<any>{ rowCount: 1 }) // check SELECT
                .mockResolvedValueOnce(<any>{ rowCount: 1 }); // update

            // Act
            const report = await oswService.updateFeedbackStatus(tdei_project_group_id, tdei_dataset_id, user_id, updates as any);

            // Assert
            expect(report).toHaveLength(1);
            expect(report[0].id).toBe(updates[0].id);
            expect(report[0].status).toBe("Success");
            expect(report[0].message).toMatch(/updated/i);
        });

        test("should return mixed report when some records not found and some updated", async () => {
            // Arrange
            const tdei_project_group_id = "pg1";
            const tdei_dataset_id = "ds1";
            const user_id = "user-1";
            const updates = [
                { id: 11, status: "resolved" }, // not found
                { id: 12, status: "open" }      // found & updated
            ];

            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue({ data_type: TDEIDataType.osw } as any);
            jest.spyOn(oswService.tdeiCoreServiceInstance, "checkProjectGroupExistsById").mockResolvedValue(true);

            // Sequence:
            // 1) check for id 11 -> rowCount 0 (not found)
            // 2) check for id 12 -> rowCount 1 (found)
            // 3) update id 12 -> rowCount 1 (updated)
            const mockQuery = jest.spyOn(dbClient, "query")
                .mockResolvedValueOnce(<any>{ rowCount: 0 }) // check id 11
                .mockResolvedValueOnce(<any>{ rowCount: 1 }) // check id 12
                .mockResolvedValueOnce(<any>{ rowCount: 1 }); // update id 12

            // Act
            const report = await oswService.updateFeedbackStatus(tdei_project_group_id, tdei_dataset_id, user_id, updates as any);

            // Assert
            expect(report).toHaveLength(2);
            const notFound = report.find(r => r.id === 11);
            const updated = report.find(r => r.id === 12);
            expect(notFound?.status).toBe("Failed");
            expect(notFound?.message).toMatch(/not found/i);
            expect(updated?.status).toBe("Success");
            expect(mockQuery).toHaveBeenCalledTimes(3);
        });

        test("should mark failed when update query affects no rows", async () => {
            // Arrange
            const tdei_project_group_id = "pg1";
            const tdei_dataset_id = "ds1";
            const user_id = "user-1";
            const updates = [
                { id: 20, status: "resolved" }
            ];

            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue({ data_type: TDEIDataType.osw } as any);
            jest.spyOn(oswService.tdeiCoreServiceInstance, "checkProjectGroupExistsById").mockResolvedValue(true);

            // check SELECT -> found, update -> rowCount 0 (failed)
            jest.spyOn(dbClient, "query")
                .mockResolvedValueOnce(<any>{ rowCount: 1 }) // check
                .mockResolvedValueOnce(<any>{ rowCount: 0 }); // update affected none

            // Act
            const report = await oswService.updateFeedbackStatus(tdei_project_group_id, tdei_dataset_id, user_id, updates as any);

            // Assert
            expect(report).toHaveLength(1);
            expect(report[0].status).toBe("Failed");
            expect(report[0].message).toMatch(/failed to update/i);
        });

        test("should throw when dataset is not OSW", async () => {
            // Arrange
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue({ data_type: "pathways" } as any);

            // Act & Assert
            await expect(oswService.updateFeedbackStatus("pg", "ds", "u", [{ id: 1 } as any])).rejects.toThrow(Error);
        });

        test("should throw when project group does not exist", async () => {
            // Arrange
            jest.spyOn(oswService.tdeiCoreServiceInstance, "getDatasetDetailsById").mockResolvedValue({ data_type: TDEIDataType.osw } as any);
            jest.spyOn(oswService.tdeiCoreServiceInstance, "checkProjectGroupExistsById").mockResolvedValue(false);

            // Act & Assert
            await expect(oswService.updateFeedbackStatus("pg", "ds", "u", [{ id: 1 } as any])).rejects.toThrow(Error);
        });
    });
});

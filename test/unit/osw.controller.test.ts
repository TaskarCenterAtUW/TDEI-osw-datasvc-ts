import oswController from "../../src/controller/osw-controller";
import oswService from "../../src/service/osw-service";
import { getMockReq, getMockRes } from "@jest-mock/express";
import HttpException from "../../src/exceptions/http/http-base-exception";
import { ForbiddenAccess, InputException, UnAuthenticated } from "../../src/exceptions/http/http-exceptions";
import tdeiCoreService from "../../src/service/tdei-core-service";
import { Utility } from "../../src/utility/utility";
import { DataType, JOBS_API_PATH } from "../../src/constants/app-constants";
import { getDatasetUploadLimitBytes, getDatasetUploadLimitErrorMessage } from "../../src/constants/system-capabilities";
import { PassThrough } from "stream";
import { FeedbackStatusRequestDto } from "../../src/model/feedback-status-dto";
import { QualityReportRequest } from "../../src/model/request-interfaces";

// group test using describe
describe("OSW Controller Test", () => {
    describe("tagQualityMetric", () => {
        test("When requested with valid parameters, Expect to return HTTP status 200 and the result", async () => {
            // Arrange
            const req = getMockReq({
                params: {
                    tdei_dataset_id: "mock-dataset-id"
                },
                file: "mock-tag-file",
                body: {
                    user_id: "mock-user-id"
                }
            });
            const { res, next } = getMockRes();
            const expectedResult = "mock-result";
            jest.spyOn(oswService, "calculateTagQualityMetric").mockResolvedValueOnce(expectedResult);

            // Act
            await oswController.tagQualityMetric(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.send).toHaveBeenCalledWith(expectedResult);
            expect(next).not.toHaveBeenCalled();
        });

        test("When an error occurs while calculating the quality metric, Expect to return HTTP status 500 and an error message", async () => {
            // Arrange
            const req = getMockReq({
                params: {
                    tdei_dataset_id: "mock-dataset-id"
                },
                file: "mock-tag-file",
                body: {
                    user_id: "mock-user-id"
                }
            });
            const { res, next } = getMockRes();
            const error = new Error("Error calculating the quality metric");
            jest.spyOn(oswService, "calculateTagQualityMetric").mockRejectedValueOnce(error);

            // Act
            await oswController.tagQualityMetric(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith("Error calculating the quality metric for a given osw entity tags");
            expect(next).toHaveBeenCalledWith(new HttpException(500, "Error calculating the quality metric for a given osw entity tags"));
        });

        test("When an HttpException occurs, Expect to return the corresponding HTTP status and error message", async () => {
            // Arrange
            const req = getMockReq({
                params: {
                    tdei_dataset_id: "mock-dataset-id"
                },
                file: "mock-tag-file",
                body: {
                    user_id: "mock-user-id"
                }
            });
            const { res, next } = getMockRes();
            const error = new HttpException(400, "Bad request");
            jest.spyOn(oswService, "calculateTagQualityMetric").mockRejectedValueOnce(error);

            // Act
            await oswController.tagQualityMetric(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(error.status);
            expect(res.send).toHaveBeenCalledWith(error.message);
            expect(next).toHaveBeenCalledWith(error);
        });
    });

    describe("processSpatialQueryRequest", () => {
        test("When request body is empty, Expect to call next with InputException", async () => {
            // Arrange
            const req = getMockReq();
            const { res, next } = getMockRes();

            // Act
            await oswController.processSpatialQueryRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(expect.any(InputException));
        });

        test("When request body is valid, Expect to process the request and return 202 status code", async () => {
            // Arrange
            const req = getMockReq({
                body: {
                    user_id: "mock-user-id",
                    "target_dataset_id": "fa8e12ea-6b0c-4d3e-8b38-5b87b268e76b",
                    "target_dimension": "edge",
                    "source_dataset_id": "0d661b69495d47fb838862edf699fe09",
                    "source_dimension": "point",
                    "join_condition": "ST_Contains(geometry_target, geometry_source)",
                    "transform_target": "ST_Buffer(geometry_target, 5)",
                    "transform_source": null,
                    "filter_target": "highway='footway' AND footway='sidewalk'",
                    "filter_source": "highway='street_lamp'",
                    "aggregate": [
                        "array_agg(highway)"
                    ],
                    "attributes": ["highway"]
                }
            });
            const job_id = "mock-job-id";
            const { res, next } = getMockRes();

            jest.spyOn(oswService, "processSpatialQueryRequest").mockResolvedValueOnce(job_id);
            // Act
            await oswController.processSpatialQueryRequest(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(202);
            expect(res.send).toHaveBeenCalledWith(job_id);
            expect(res.setHeader).toHaveBeenCalledWith("Location", expect.any(String));
        });

        test("When an error occurs, Expect to call next with HttpException and return 500 status code", async () => {
            // Arrange
            const req = getMockReq({
                body: {
                    user_id: 'mock-user-id',
                    "target_dataset_id": "fa8e12ea-6b0c-4d3e-8b38-5b87b268e76b",
                    "target_dimension": "edge",
                    "source_dataset_id": "0d661b69495d47fb838862edf699fe09",
                    "source_dimension": "point",
                    "join_condition": "ST_Contains(geometry_target, geometry_source)",
                    "transform_target": "ST_Buffer(geometry_target, 5)",
                    "transform_source": null,
                    "filter_target": "highway='footway' AND footway='sidewalk'",
                    "filter_source": "highway='street_lamp'",
                    "aggregate": [
                        "array_agg(highway)"
                    ],
                    "attributes": ["highway"]
                }
            });
            const { res, next } = getMockRes();
            const error = new Error("Some error message");

            // Mock the oswService.processSpatialQueryRequest method to throw an error
            jest.spyOn(oswService, "processSpatialQueryRequest").mockRejectedValue(error);

            // Act
            await oswController.processSpatialQueryRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(expect.any(HttpException));
            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith("Error while processing the spatial join request");
        });
    });

    describe("Process Dataset Tag Road Request", () => {
        test("When request body is empty, Expect to return HTTP status 400", async () => {
            // Arrange
            const req = getMockReq({ params: {}, query: {} });
            const { res, next } = getMockRes();
            const inputException = new InputException("required input is empty", res);
            jest.spyOn(oswService, "processDatasetTagRoadRequest").mockRejectedValueOnce(inputException);

            // Act
            await oswController.processDatasetTagRoadRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(inputException);
        });

        test("When required input is empty, Expect to return HTTP status 400", async () => {
            // Arrange
            const req = getMockReq({
                query: {
                    source_dataset_id: undefined,
                    target_dataset_id: undefined
                },
                body: {
                    user_id: "mock-user-id"
                }
            });
            const { res, next } = getMockRes();
            const inputException = new InputException("required input is empty", res);
            jest.spyOn(oswService, "processDatasetTagRoadRequest").mockRejectedValueOnce(inputException);

            // Act
            await oswController.processDatasetTagRoadRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(inputException);
        });

        test("When user is not authorized, Expect to return HTTP status 403", async () => {
            // Arrange
            const req = getMockReq({
                query: {
                    source_dataset_id: "mock-source-dataset-id",
                    target_dataset_id: "mock-target-dataset-id"
                },
                body: {
                    user_id: "mock-user-id"
                }
            });
            const { res, next } = getMockRes();
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById").mockResolvedValueOnce({ tdei_project_group_id: "mock-project-group-id" } as any);
            jest.spyOn(Utility, "authorizeRoles").mockResolvedValueOnce(false);
            const unauthenticatedException = new ForbiddenAccess();
            jest.spyOn(oswService, "processDatasetTagRoadRequest").mockRejectedValueOnce(unauthenticatedException);

            // Act
            await oswController.processDatasetTagRoadRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(unauthenticatedException);
        });

        test("When request is valid, Expect to return HTTP status 202 with job_id", async () => {
            // Arrange
            const req = getMockReq({
                query: {
                    source_dataset_id: "mock-source-dataset-id",
                    target_dataset_id: "mock-target-dataset-id"
                },
                body: {
                    user_id: "mock-user-id"
                }
            });
            const { res, next } = getMockRes();
            const job_id = "mock-job-id";
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById").mockResolvedValueOnce({ tdei_project_group_id: "mock-project-group-id" } as any);
            jest.spyOn(Utility, "authorizeRoles").mockResolvedValueOnce(true);
            jest.spyOn(oswService, "processDatasetTagRoadRequest").mockResolvedValueOnce(job_id);

            // Act
            await oswController.processDatasetTagRoadRequest(req, res, next);

            // Assert
            expect(res.setHeader).toHaveBeenCalledWith("Location", `${JOBS_API_PATH}?job_id=${job_id}`);
            expect(res.status).toHaveBeenCalledWith(202);
            expect(res.send).toHaveBeenCalledWith(job_id);
        });

        test("When an error occurs while processing the request, Expect to return HTTP status 500", async () => {
            // Arrange
            const req = getMockReq({
                query: {
                    source_dataset_id: "mock-source-dataset-id",
                    target_dataset_id: "mock-target-dataset-id"
                },
                body: {
                    user_id: "mock-user-id"
                }
            });
            const { res, next } = getMockRes();
            const error = new Error("Internal Server Error");
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById").mockResolvedValueOnce({ tdei_project_group_id: "mock-project-group-id" } as any);
            jest.spyOn(Utility, "authorizeRoles").mockResolvedValueOnce(true);
            jest.spyOn(oswService, "processDatasetTagRoadRequest").mockRejectedValueOnce(error);

            // Act
            await oswController.processDatasetTagRoadRequest(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith("Error while processing the dataset bbox request");
            expect(next).toHaveBeenCalledWith(new HttpException(500, "Error while processing the dataset bbox request"));
        });
    });

    describe("Process Dataset Bbox Request", () => {
        test("When request body is empty, Expect to return HTTP status 400", async () => {
            // Arrange
            const req = getMockReq({ query: {} });
            const { res, next } = getMockRes();
            const inputException = new InputException("required input is empty", res);
            jest.spyOn(oswService, "processBboxRequest").mockRejectedValueOnce(inputException);

            // Act
            await oswController.processDatasetBboxRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(inputException);
        });

        test("When request is valid, Expect to return HTTP status 202 with job_id", async () => {
            // Arrange
            const req = getMockReq({
                query: {
                    tdei_dataset_id: "mock-tdei_dataset_id",
                    bbox: ['0', '0', '0', '0']
                },
                body: {
                    user_id: "mock-user-id"
                }
            });
            const { res, next } = getMockRes();
            const job_id = "mock-job-id";
            jest.spyOn(oswService, "processBboxRequest").mockResolvedValueOnce(job_id);

            // Act
            await oswController.processDatasetBboxRequest(req, res, next);

            // Assert
            expect(res.setHeader).toHaveBeenCalledWith("Location", `${JOBS_API_PATH}?job_id=${job_id}`);
            expect(res.status).toHaveBeenCalledWith(202);
            expect(res.send).toHaveBeenCalledWith(job_id);
        });

        test("When an error occurs while processing the request, Expect to return HTTP status 500", async () => {
            // Arrange
            const req = getMockReq({
                query: {
                    tdei_dataset_id: "mock-tdei_dataset_id",
                    bbox: ['0', '0', '0', '0']
                },
                body: {
                    user_id: "mock-user-id"
                }
            });
            const { res, next } = getMockRes();
            const error = new Error("Internal Server Error");
            jest.spyOn(oswService, "processBboxRequest").mockRejectedValueOnce(error);

            // Act
            await oswController.processDatasetBboxRequest(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith("Error while processing the dataset bbox request");
            expect(next).toHaveBeenCalledWith(new HttpException(500, "Error while processing the dataset bbox request"));
        });
    });

    describe("Get OSW file by Id", () => {

        describe("Functional", () => {
            // test("When requested for valid tdei_dataset_id, Expect to return downloadable file stream", async () => {
            //     //Arrange
            //     const req = getMockReq({ query: { format: "osm", version: "latest" }, params: { id: "mock-tdei_dataset_id" } });
            //     const { res, next } = getMockRes();
            //     // jest.mock('fs');
            //     let mockWriteStream = new EventEmitter();
            //     jest.spyOn(fs, 'createWriteStream').mockReturnValue(mockWriteStream as any);

            //     // const zipFileBuffer = Buffer.from("mock-zip-file");
            //     const getOswByIdSpy = jest
            //         .spyOn(oswService, "getOswStreamById")
            //         .mockResolvedValueOnce([getMockFileEntity()]);
            //     AdmZip.prototype.addLocalFile = jest.fn();
            //     AdmZip.prototype.toBuffer = jest.fn();
            //     // jest.spyOn(AdmZip.prototype, "addLocalFile").mockImplementationOnce(() => { });
            //     // jest.spyOn(AdmZip.prototype, "toBuffer").mockReturnValueOnce();
            //     //Act
            //     // mockWriteStream.emit('finish');

            //     await oswController.getOswById(req, res, next);
            //     //Assert
            //     expect(getOswByIdSpy).toHaveBeenCalledTimes(1);
            // }, 20000);

            test("When requested for invalid tdei_dataset_id, Expect to return HTTP status 404", async () => {
                //Arrange
                const req = getMockReq();
                const { res, next } = getMockRes();

                jest
                    .spyOn(oswService, "getDownloadableOSWUrl")
                    .mockRejectedValueOnce(new HttpException(404, "Record not found"));
                //Act
                await oswController.getOswById(req, res, next);
                //Assert
                expect(res.status).toBeCalledWith(404);
                expect(next).toHaveBeenCalled();
            });

            test("When unexpected error occured while processing request, Expect to return HTTP status 500", async () => {
                //Arrange
                const req = getMockReq();
                const { res, next } = getMockRes();

                jest
                    .spyOn(oswService, "getDownloadableOSWUrl")
                    .mockRejectedValueOnce(new Error("Unexpected error"));
                //Act
                await oswController.getOswById(req, res, next);
                //Assert
                expect(res.status).toBeCalledWith(500);
                expect(next).toHaveBeenCalled();
            });
        });
    });

    describe("Get Version list", () => {
        describe("Functional", () => {

            test("When requested version info, Expect to return HTTP status 200", async () => {
                //Arrange
                const req = getMockReq();
                const { res, next } = getMockRes();
                //Act
                await oswController.getVersions(req, res, next);
                //Assert
                expect(res.status).toHaveBeenCalledWith(200);
                const body = (res.send as jest.Mock).mock.calls[0][0];
                expect(body.versions.map((version: { version: string }) => version.version)).toEqual(["0.3", "0.4"]);
            });
        });
    });

    describe('process upload request', () => {
        let mockRequest: any;
        let mockResponse: any;
        let mockNext: jest.Mock;

        beforeEach(() => {
            mockRequest = {
                body: {
                    user_id: 'mock-user-id',
                },
                params: {
                    tdei_project_group_id: 'mock-project-group-id',
                    tdei_service_id: 'mock-service-id',
                },
                files: {
                    dataset: {
                        // Mock dataset file
                    },
                    metadata: {
                        // Mock metadata file
                    },
                    // Mock changeset file if needed
                },
            };

            mockResponse = {
                status: jest.fn().mockReturnThis(),
                send: jest.fn(),
                setHeader: jest.fn(),
                set: jest.fn().mockReturnThis(),
            };

            mockNext = jest.fn();
        });

        it('should process the upload request and return tdei_dataset_id', async () => {
            const { res, next } = getMockRes();
            const mockTdeiRecordId = 'mock-tdei_dataset_id';
            jest.spyOn(Utility, "calculateTotalSize").mockReturnValue(101);

            // Mock the processUploadRequest function to return a mock tdei_dataset_id
            jest.spyOn(oswService, "processUploadRequest").mockResolvedValueOnce(mockTdeiRecordId);

            await oswController.processUploadRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(202);
            expect(mockResponse.send).toHaveBeenCalledWith(mockTdeiRecordId);
            expect(mockResponse.setHeader).toHaveBeenCalledWith('Location', `${JOBS_API_PATH}?job_id=${mockTdeiRecordId}`);
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should handle missing dataset file', async () => {
            const { res, next } = getMockRes();
            // Simulate missing dataset file
            mockRequest.files.dataset = undefined;

            await oswController.processUploadRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith('dataset file input upload missing');
            expect(mockNext).toHaveBeenCalledWith(expect.any(InputException));
        });

        it('should handle missing metadata file', async () => {
            const { res, next } = getMockRes();
            // Simulate missing metadata file
            mockRequest.files.metadata = undefined;
            jest.spyOn(Utility, "calculateTotalSize").mockReturnValue(101);

            await oswController.processUploadRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith('metadata file input upload missing');
            expect(mockNext).toHaveBeenCalledWith(expect.any(InputException));
        });

        it('should handle internal server error', async () => {
            const req = getMockReq();
            const { res, next } = getMockRes();
            // Simulate an internal server error in the oswService
            const mockError = new Error('Internal Server Error');
            jest.spyOn(oswService, "processUploadRequest").mockRejectedValueOnce(mockError);

            await oswController.processUploadRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(500);
            expect(mockResponse.send).toHaveBeenCalledWith('Error while processing the upload request');
            expect(mockNext).toHaveBeenCalledWith(expect.any(HttpException));
        });

        it('should handle file size restriction error', async () => {
            const req = getMockReq();
            const { res, next } = getMockRes();
            jest.spyOn(Utility, "calculateTotalSize").mockReturnValue(getDatasetUploadLimitBytes(DataType.osw) + 1);

            await oswController.processUploadRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith(getDatasetUploadLimitErrorMessage(DataType.osw));
            expect(mockNext).toHaveBeenCalledWith(expect.any(HttpException));
        });
    });

    describe('process publish request', () => {
        let mockRequest: any;
        let mockResponse: any;
        let mockNext: jest.Mock;

        beforeEach(() => {
            mockRequest = {
                params: {
                    tdei_dataset_id: 'mock-tdei_dataset_id',
                },
                body: {
                    user_id: 'mock-user-id',
                },
            };

            mockResponse = {
                status: jest.fn().mockReturnThis(),
                send: jest.fn(),
                setHeader: jest.fn(),
                set: jest.fn().mockReturnThis(),
            };

            mockNext = jest.fn();
        });

        it('should process the publish request and return tdei_dataset_id', async () => {
            const mockTdeiRecordId = 'mock-tdei_dataset_id';

            // Mock the processPublishRequest function to return a mock tdei_dataset_id
            jest.spyOn(oswService, "processPublishRequest").mockResolvedValueOnce(mockTdeiRecordId);

            await oswController.processPublishRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(202);
            expect(mockResponse.send).toHaveBeenCalledWith(mockTdeiRecordId);
            expect(mockResponse.setHeader).toHaveBeenCalledWith('Location', `${JOBS_API_PATH}?job_id=${mockTdeiRecordId}`);
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should handle internal server error', async () => {
            // Simulate an internal server error in the oswService
            const mockError = new Error('Internal Server Error');
            jest.spyOn(oswService, "processPublishRequest").mockRejectedValueOnce(mockError);

            await oswController.processPublishRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(500);
            expect(mockResponse.send).toHaveBeenCalledWith('Error while processing the publish request');
            expect(mockNext).toHaveBeenCalledWith(expect.any(HttpException));
        });
    });

    describe('process validation only request', () => {
        let mockRequest: any;
        let mockResponse: any;
        let mockNext: jest.Mock;

        beforeEach(() => {
            mockRequest = {
                body: {
                    user_id: 'mock-user-id',
                },
                file: {
                    originalname: 'mock-dataset-file.zip',
                    buffer: Buffer.from('mock-dataset-file-content'),
                },
            };

            mockResponse = {
                status: jest.fn().mockReturnThis(),
                send: jest.fn(),
                setHeader: jest.fn(),
                set: jest.fn().mockReturnThis(),
            };

            mockNext = jest.fn();
        });

        it('should process the validation request and return job_id', async () => {
            const mockJobId = 'mock-job-id';
            jest.spyOn(Utility, "calculateTotalSize").mockReturnValue(101);

            // Mock the processValidationOnlyRequest function to return a mock job_id
            jest.spyOn(oswService, "processValidationOnlyRequest").mockResolvedValueOnce(mockJobId);

            await oswController.processValidationOnlyRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(202);
            expect(mockResponse.send).toHaveBeenCalledWith(mockJobId);
            expect(mockResponse.setHeader).toHaveBeenCalledWith('Location', `${JOBS_API_PATH}?job_id=${mockJobId}`);
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should handle validation request with missing dataset file', async () => {
            // Simulate a validation request with missing dataset file
            mockRequest.file = undefined;

            await oswController.processValidationOnlyRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith('dataset file input missing');
            expect(mockNext).toHaveBeenCalledWith(expect.any(InputException));
        });

        it('should handle internal server error', async () => {
            // Simulate an internal server error in the oswService
            const mockError = new Error('Internal Server Error');
            jest.spyOn(oswService, "processValidationOnlyRequest").mockRejectedValueOnce(mockError);

            await oswController.processValidationOnlyRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(500);
            expect(mockResponse.send).toHaveBeenCalledWith('Error while processing the validation request');
            expect(mockNext).toHaveBeenCalledWith(expect.any(HttpException));
        });

        it('should handle file size restriction error', async () => {
            const req = getMockReq();
            const { res, next } = getMockRes();
            jest.spyOn(Utility, "calculateTotalSize").mockReturnValue(getDatasetUploadLimitBytes(DataType.osw) + 1);

            await oswController.processValidationOnlyRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith(getDatasetUploadLimitErrorMessage(DataType.osw));
            expect(mockNext).toHaveBeenCalledWith(expect.any(HttpException));
        });
    });

    describe('create dataset sanitization job', () => {
        let mockRequest: any;
        let mockResponse: any;
        let mockNext: jest.Mock;

        beforeEach(() => {
            mockRequest = {
                body: {
                    user_id: 'mock-user-id',
                },
                file: {
                    originalname: 'mock-dataset-file.zip',
                    buffer: Buffer.from('mock-dataset-file-content'),
                },
            };

            mockResponse = {
                status: jest.fn().mockReturnThis(),
                send: jest.fn(),
                setHeader: jest.fn(),
                set: jest.fn().mockReturnThis(),
            };

            mockNext = jest.fn();
        });

        it('should create the sanitization job and return job_id', async () => {
            const mockJobId = 'mock-job-id';
            jest.spyOn(Utility, "calculateTotalSize").mockReturnValue(101);
            jest.spyOn(oswService, "createDataSanitizationJob").mockResolvedValueOnce(mockJobId);

            await oswController.createDataSanitizationJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(202);
            expect(mockResponse.send).toHaveBeenCalledWith(mockJobId);
            expect(mockResponse.setHeader).toHaveBeenCalledWith('Location', `${JOBS_API_PATH}?job_id=${mockJobId}`);
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should handle sanitization request with missing dataset file', async () => {
            mockRequest.file = undefined;

            await oswController.createDataSanitizationJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith('Missing dataset file input');
            expect(mockNext).toHaveBeenCalledWith(expect.any(InputException));
        });

        it('should handle sanitization request with missing user_id', async () => {
            jest.spyOn(Utility, "calculateTotalSize").mockReturnValue(101);
            mockRequest.body.user_id = '';

            await oswController.createDataSanitizationJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith('user_id is required');
            expect(mockNext).toHaveBeenCalledWith(expect.any(InputException));
        });

        it('should handle file size restriction error', async () => {
            jest.spyOn(Utility, "calculateTotalSize").mockReturnValue(getDatasetUploadLimitBytes(DataType.osw) + 1);

            await oswController.createDataSanitizationJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith(getDatasetUploadLimitErrorMessage(DataType.osw));
            expect(mockNext).toHaveBeenCalledWith(expect.any(HttpException));
        });

        it('should handle internal server error', async () => {
            const mockError = new Error('Internal Server Error');
            jest.spyOn(Utility, "calculateTotalSize").mockReturnValue(101);
            jest.spyOn(oswService, "createDataSanitizationJob").mockRejectedValueOnce(mockError);

            await oswController.createDataSanitizationJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(500);
            expect(mockResponse.send).toHaveBeenCalledWith('Error while processing dataset sanitization job');
            expect(mockNext).toHaveBeenCalledWith(expect.any(HttpException));
        });
    });

    describe('calculate confidence metric', () => {
        let mockRequest: any;
        let mockResponse: any;
        let mockNext: jest.Mock;

        beforeEach(() => {
            mockRequest = {
                params: {
                    tdei_dataset_id: 'mock-tdei_dataset_id',
                },
                body: {
                    user_id: 'mock-user-id'
                },
            };

            mockResponse = {
                status: jest.fn().mockReturnThis(),
                send: jest.fn(),
                setHeader: jest.fn(),
                set: jest.fn().mockReturnThis(),
            };

            mockNext = jest.fn();
        });

        it('should calculate confidence and return job_id', async () => {
            const mockJobId = 'mock-job-id';

            // Mock the calculateConfidence function to return a mock job_id
            jest.spyOn(oswService, "calculateConfidence").mockResolvedValueOnce(mockJobId);

            await oswController.calculateConfidence(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(202);
            expect(mockResponse.send).toHaveBeenCalledWith(mockJobId);
            expect(mockResponse.setHeader).toHaveBeenCalledWith('Location', `${JOBS_API_PATH}?job_id=${mockJobId}`);
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should handle calculate confidence request with missing tdei_dataset_id', async () => {
            // Simulate a calculate confidence request with missing tdei_dataset_id
            mockRequest.params.tdei_dataset_id = undefined;

            await oswController.calculateConfidence(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith('Please add tdei_dataset_id in payload');
            expect(mockNext).toHaveBeenCalledWith();
        });

        it('should handle internal server error', async () => {
            // Simulate an internal server error in the oswService
            const mockError = new Error('Internal Server Error');
            jest.spyOn(oswService, "calculateConfidence").mockRejectedValueOnce(mockError);

            await oswController.calculateConfidence(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(500);
            expect(mockResponse.send).toHaveBeenCalledWith('Error while processing the calculate Confidence request');
            expect(mockNext).toHaveBeenCalledWith(expect.any(HttpException));
        });
    });

    describe('create format request', () => {
        let mockRequest: any;
        let mockResponse: any;
        let mockNext: jest.Mock;

        beforeEach(() => {
            mockRequest = getMockReq({
                body: {
                    user_id: 'mock-user-id',
                    source_format: 'osw',
                    target_format: 'osm',
                },
                file: {
                    originalname: 'mock-file.txt',
                    buffer: Buffer.from('Mock file content'),
                }
            });

            mockResponse = {
                status: jest.fn().mockReturnThis(),
                send: jest.fn(),
                setHeader: jest.fn(),
                set: jest.fn().mockReturnThis(),
            };

            mockNext = jest.fn();
        });

        it('should create format request and return job_id', async () => {
            const mockJobId = 'mock-job-id';
            jest.spyOn(Utility, "calculateTotalSize").mockReturnValue(101);

            // Mock the processFormatRequest function to return mock job_id
            jest.spyOn(oswService, "processFormatRequest").mockResolvedValueOnce(mockJobId);

            await oswController.createFormatRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.setHeader).toHaveBeenCalledWith('Location', `${JOBS_API_PATH}?job_id=mock-job-id`);
            expect(mockResponse.status).toHaveBeenCalledWith(202);
            expect(mockResponse.send).toHaveBeenCalledWith(mockJobId);
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should handle missing upload file input', async () => {
            // Simulate missing upload file input
            mockRequest.file = undefined;

            await oswController.createFormatRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith('Missing upload file input');
            expect(mockNext).toHaveBeenCalledWith(expect.any(Error)); // InputException should be thrown
        });

        it('should handle error during format request processing', async () => {
            // Simulate an error during format request processing
            const mockError = new Error('Error while processing the format request');
            jest.spyOn(oswService, "processFormatRequest").mockRejectedValueOnce(mockError);

            await oswController.createFormatRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(500);
            expect(mockResponse.send).toHaveBeenCalledWith('Error while processing the format request');
            expect(mockNext).toHaveBeenCalledWith(mockError);
        });

        it('should handle file size restriction error', async () => {
            const req = getMockReq();
            const { res, next } = getMockRes();
            jest.spyOn(Utility, "calculateTotalSize").mockReturnValue(getDatasetUploadLimitBytes(DataType.osw) + 1);

            await oswController.createFormatRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith(getDatasetUploadLimitErrorMessage(DataType.osw));
            expect(mockNext).toHaveBeenCalledWith(expect.any(HttpException));
        });
    });

    describe('calculate quality metric', () => {
        let mockRequest: any;
        let mockResponse: any;
        let mockNext: jest.Mock;

        beforeEach(() => {
            mockRequest = getMockReq({
                body: {
                    user_id: 'mock-user-id',

                    algorithm: 'mock-algorithm',
                },
                params: {
                    tdei_dataset_id: 'mock-tdei_dataset_id'
                }
            });

            mockResponse = {
                status: jest.fn().mockReturnThis(),
                send: jest.fn(),
                setHeader: jest.fn(),
                set: jest.fn().mockReturnThis(),
            };

            mockNext = jest.fn();
        });

        it('should calculate quality metric and return job_id', async () => {
            const mockJobId = 'mock-job-id';

            // Mock the calculateQualityMetric function to return mock job_id
            jest.spyOn(oswService, "calculateQualityMetric").mockResolvedValueOnce(mockJobId);

            await oswController.createIXNQualityOnDemandRequest(mockRequest, mockResponse, mockNext);

            // expect(mockResponse.setHeader).toHaveBeenCalledWith('Location', '${JOBS_API_PATH}?job_id=mock-job-id');
            expect(mockResponse.status).toHaveBeenCalledWith(202);
            expect(mockResponse.send).toHaveBeenCalledWith(mockJobId);
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should handle missing tdei_dataset_id input', async () => {
            // Simulate missing tdei_dataset_id input
            mockRequest.params.tdei_dataset_id = undefined;

            await oswController.createIXNQualityOnDemandRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith('Missing tdei_dataset_id input');
            expect(mockNext).toHaveBeenCalledWith(expect.any(Error)); // InputException should be thrown
        });

        it('should handle error during quality metric calculation', async () => {
            // Simulate an error during quality metric calculation
            const mockError = new Error('Error while processing the quality metric');
            jest.spyOn(oswService, "calculateQualityMetric").mockRejectedValueOnce(mockError);

            await oswController.createIXNQualityOnDemandRequest(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(500);
            expect(mockResponse.send).toHaveBeenCalledWith('Error while processing the quality metric');
            expect(mockNext).toHaveBeenCalledWith(mockError);
        });
    });

    describe('createQualityReportJob', () => {
        let mockRequest: any;
        let mockResponse: any;
        let mockNext: jest.Mock;

        beforeEach(() => {
            mockRequest = getMockReq({
                body: {
                    user_id: 'mock-user-id',
                    username: 'test_user',
                },
                params: {
                    tdei_dataset_id: 'mock-tdei_dataset_id',
                },
                headers: {
                    'x-api-key': 'mock-api-key',
                    'authorization': 'mock-token',
                },
            });

            mockResponse = {
                status: jest.fn().mockReturnThis(),
                send: jest.fn(),
                setHeader: jest.fn(),
                set: jest.fn().mockReturnThis(),
            };

            mockNext = jest.fn();
        });

        it('should create quality report job and return job_id (both api key and tdei_auth_token mandatory)', async () => {
            const mockJobId = 'mock-job-id';
            jest.spyOn(oswService, "createQualityReportJob").mockResolvedValueOnce(mockJobId);

            await oswController.createQualityReportJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(202);
            expect(mockResponse.send).toHaveBeenCalledWith(mockJobId);
            expect(mockResponse.setHeader).toHaveBeenCalledWith('Location', `${JOBS_API_PATH}?job_id=${mockJobId}`);
            expect(oswService.createQualityReportJob).toHaveBeenCalledWith(
                'mock-tdei_dataset_id',
                'mock-user-id',
                'test_user',
                mockRequest.headers['authorization'],
                expect.any(QualityReportRequest),
                undefined
            );
            const options = (oswService.createQualityReportJob as jest.Mock).mock.calls[0][4];
            expect(options.toWorkflowInput()).toEqual({ poi_types: "" });
            expect(mockNext).not.toHaveBeenCalled();
        });

        it('should pass the POI options in the body to the service', async () => {
            mockRequest.body.poi_types = ['civic', 'leisure'];
            jest.spyOn(oswService, "createQualityReportJob").mockResolvedValueOnce('mock-job-id');

            await oswController.createQualityReportJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(202);
            const options = (oswService.createQualityReportJob as jest.Mock).mock.calls[0][4];
            expect(options.toWorkflowInput()).toEqual({ poi_types: "civic,leisure" });
        });

        it('should ignore a poi_state left in the body, as the report works out the state itself', async () => {
            mockRequest.body.poi_types = ['civic'];
            mockRequest.body.poi_state = 'OR';
            jest.spyOn(oswService, "createQualityReportJob").mockResolvedValueOnce('mock-job-id');

            await oswController.createQualityReportJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(202);
            const options = (oswService.createQualityReportJob as jest.Mock).mock.calls[0][4];
            expect(options).not.toHaveProperty('poi_state');
            expect(options.toWorkflowInput()).toEqual({ poi_types: "civic" });
        });

        it.each([
            ['an empty type list', { poi_types: [] }, 'poi_types must name at least one POI type'],
            ['a type list given as text', { poi_types: 'civic' }, 'poi_types must be an array of POI type names'],
            ['a type name that is not a plain lower-case name', { poi_types: ["civic'; drop"] }, 'poi_types must be lowercase names'],
        ])('should reject %s with 400 without creating a job', async (_label, body, message) => {
            Object.assign(mockRequest.body, body);
            const create = jest.spyOn(oswService, "createQualityReportJob");

            await oswController.createQualityReportJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith(expect.stringContaining(message));
            expect(mockNext).toHaveBeenCalledWith(expect.any(InputException));
            expect(create).not.toHaveBeenCalled();
        });

        const poisCsv = (text: string) => ({ originalname: 'my-pois.csv', mimetype: 'text/csv', buffer: Buffer.from(text) });

        it.each([
            ['a plain header', 'name,lat,lon,category,source,snapped\nA,47.6,-122.3,food,osm,true\n'],
            ['a byte order mark, quoted names and CRLF line ends', '\uFEFF"name","lat","lon","category","source","snapped"\r\n"A",47.6,-122.3,food,osm,true\r\n'],
            ['only a header (a dataset with no POIs)', 'lat,lon,category,source,snapped\n'],
            ['only lat and lon (the report fills in the rest)', 'lat,lon\n47.6,-122.3\n'],
        ])('should pass an uploaded pois_file with %s to the service', async (_label, text) => {
            mockRequest.file = poisCsv(text);
            jest.spyOn(oswService, "createQualityReportJob").mockResolvedValueOnce('mock-job-id');

            await oswController.createQualityReportJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(202);
            const call = (oswService.createQualityReportJob as jest.Mock).mock.calls[0];
            expect(call[4].toWorkflowInput()).toEqual({ poi_types: "" });
            expect(call[5]).toBe(mockRequest.file);
        });

        it.each([
            ['sent with poi_types', { poi_types: ['civic'] }, 'name,lat,lon,category,source,snapped\n', "can't be sent with poi_types"],
            ['without a lon column', {}, 'name,lat,category,source,snapped\n', 'it has no lon column'],
            ['that is empty', {}, '', 'it has no lat, lon column'],
        ])('should reject a pois_file %s with 400 without creating a job', async (_label, body, text, message) => {
            Object.assign(mockRequest.body, body);
            mockRequest.file = poisCsv(text);
            const create = jest.spyOn(oswService, "createQualityReportJob");

            await oswController.createQualityReportJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith(expect.stringContaining(message));
            expect(mockNext).toHaveBeenCalledWith(expect.any(InputException));
            expect(create).not.toHaveBeenCalled();
        });

        it('should handle missing tdei_auth_token (Authorization header required)', async () => {
            mockRequest.headers['authorization'] = undefined;

            await oswController.createQualityReportJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith("tdei_auth_token is required (Authorization header)");
            expect(mockNext).toHaveBeenCalledWith(expect.any(InputException));
        });

        it('should handle missing tdei_dataset_id input', async () => {
            mockRequest.params.tdei_dataset_id = undefined;

            await oswController.createQualityReportJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith('Missing tdei_dataset_id input');
            expect(mockNext).toHaveBeenCalledWith(expect.any(InputException));
        });

        it('should handle HttpException from service', async () => {
            const mockError = new HttpException(400, 'Dataset is not an osw dataset');
            jest.spyOn(oswService, "createQualityReportJob").mockRejectedValueOnce(mockError);

            await oswController.createQualityReportJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(400);
            expect(mockResponse.send).toHaveBeenCalledWith('Dataset is not an osw dataset');
            expect(mockNext).toHaveBeenCalledWith(mockError);
        });

        it('should return friendly 409 when a quality report job is already in progress', async () => {
            const mockError = new HttpException(409, "A quality report job is already in progress for this user. Please wait for it to complete before starting a new one.");
            jest.spyOn(oswService, "createQualityReportJob").mockRejectedValueOnce(mockError);

            await oswController.createQualityReportJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(409);
            expect(mockResponse.send).toHaveBeenCalledWith(mockError.message);
            expect(mockNext).toHaveBeenCalledWith(mockError);
        });

        it('should handle error during quality report job creation', async () => {
            const mockError = new Error('Error while creating quality report job');
            jest.spyOn(oswService, "createQualityReportJob").mockRejectedValueOnce(mockError);

            await oswController.createQualityReportJob(mockRequest, mockResponse, mockNext);

            expect(mockResponse.status).toHaveBeenCalledWith(500);
            expect(mockResponse.send).toHaveBeenCalledWith('Error while creating quality report job');
            expect(mockNext).toHaveBeenCalledWith(expect.any(HttpException));
        });
    });

    describe("processUnionQueryRequest", () => {
        const datasetIds = {
            "tdei_dataset_id_one": "fa8e12ea-6b0c-4d3e-8b38-5b87b268e76b",
            "tdei_dataset_id_two": "0b12b2d6-3b7f-4e2f-9b0e-9f0e6f8b1a11"
        };
        const config = {
            dedup: { mode: "custom", rules: [{ name: "dedup_edge_sidewalk", from: "sidewalk", to: "sidewalk", proximity: 1 }] },
            connect: { mode: "custom", rules: [{ name: "connect_crossing_road", from: "crossing", to: "road", operation: "point", proximity: 1 }] },
            extensions: { mode: "default", points: { proximity: 1 }, lines: { proximity: 1 } }
        };

        test("When request body is empty, Expect to call next with InputException", async () => {
            // Arrange
            const req = getMockReq();
            const { res, next } = getMockRes();

            // Act
            await oswController.processDatasetUnionRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(expect.any(InputException));
        });

        test("When request body has the removed proximity param, Expect 400 naming it", async () => {
            // Arrange
            const req = getMockReq({ body: { user_id: "mock-user-id", ...datasetIds, "proximity": 0.5 } });
            const { res, next } = getMockRes();
            const serviceSpy = jest.spyOn(oswService, "processUnionRequest");

            // Act
            await oswController.processDatasetUnionRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(expect.any(InputException));
            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.send).toHaveBeenCalledWith(
                "'proximity' is no longer supported: union 5.0 takes its settings in 'config' (sections snap, dedup, connect, extensions)"
            );
            expect(serviceSpy).not.toHaveBeenCalled();
        });

        test("When request body has the removed entity_filters param, Expect 400 naming it", async () => {
            // Arrange
            const req = getMockReq({
                body: { user_id: "mock-user-id", ...datasetIds, "entity_filters": { edge: { filters: [{ highway: "footway" }] } } }
            });
            const { res, next } = getMockRes();

            // Act
            await oswController.processDatasetUnionRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(expect.any(InputException));
            expect(res.send).toHaveBeenCalledWith(expect.stringContaining("'entity_filters' is no longer supported"));
        });

        test("When request body is valid, Expect to process the request and return 202 status code", async () => {
            // Arrange
            const req = getMockReq({ body: { user_id: "mock-user-id", ...datasetIds } });
            const job_id = "mock-job-id";
            const { res, next } = getMockRes();

            const serviceSpy = jest.spyOn(oswService, "processUnionRequest").mockResolvedValueOnce(job_id);
            // Act
            await oswController.processDatasetUnionRequest(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(202);
            expect(res.send).toHaveBeenCalledWith(job_id);
            expect(res.setHeader).toHaveBeenCalledWith("Location", expect.any(String));
            expect(serviceSpy).toHaveBeenCalledWith("mock-user-id", expect.objectContaining({ ...datasetIds, config: {} }));
        });

        test("When request body has a config, Expect to forward it to the service and return 202 status code", async () => {
            // Arrange
            const req = getMockReq({ body: { user_id: "mock-user-id", ...datasetIds, config } });
            const { res, next } = getMockRes();

            const serviceSpy = jest.spyOn(oswService, "processUnionRequest").mockResolvedValueOnce("mock-job-id");
            // Act
            await oswController.processDatasetUnionRequest(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(202);
            expect(serviceSpy).toHaveBeenCalledWith("mock-user-id", expect.objectContaining({ config }));
        });

        test("When request body has the config as a JSON string, Expect the service to receive it as an object", async () => {
            // Arrange
            const req = getMockReq({ body: { user_id: "mock-user-id", ...datasetIds, config: JSON.stringify(config) } });
            const { res, next } = getMockRes();

            const serviceSpy = jest.spyOn(oswService, "processUnionRequest").mockResolvedValueOnce("mock-job-id");
            // Act
            await oswController.processDatasetUnionRequest(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(202);
            expect(serviceSpy).toHaveBeenCalledWith("mock-user-id", expect.objectContaining({ config }));
        });

        test("When config has an unknown section, Expect 400 and no job", async () => {
            // Arrange
            const req = getMockReq({ body: { user_id: "mock-user-id", ...datasetIds, config: { merge: { mode: "default" } } } });
            const { res, next } = getMockRes();
            const serviceSpy = jest.spyOn(oswService, "processUnionRequest");

            // Act
            await oswController.processDatasetUnionRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(expect.any(InputException));
            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.send).toHaveBeenCalledWith(
                "Invalid config: unknown section 'merge'. Allowed sections: snap, dedup, connect, extensions"
            );
            expect(serviceSpy).not.toHaveBeenCalled();
        });

        test("When both dataset ids are the same, Expect to call next with InputException", async () => {
            // Arrange
            const req = getMockReq({
                body: {
                    user_id: "mock-user-id",
                    "tdei_dataset_id_one": "fa8e12ea-6b0c-4d3e-8b38-5b87b268e76b",
                    "tdei_dataset_id_two": "fa8e12ea-6b0c-4d3e-8b38-5b87b268e76b"
                }
            });
            const { res, next } = getMockRes();

            // Act
            await oswController.processDatasetUnionRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(expect.any(InputException));
            expect(res.status).toHaveBeenCalledWith(400);
        });

        test("When the service rejects the config, Expect 400 with the reason", async () => {
            // Arrange
            const req = getMockReq({ body: { user_id: "mock-user-id", ...datasetIds, config: { snap: { mode: "default", proximity: 9 } } } });
            const { res, next } = getMockRes();
            jest.spyOn(oswService, "processUnionRequest").mockRejectedValueOnce(
                new InputException("config.snap.proximity: must be at least 0 and at most 5 (got 9)")
            );

            // Act
            await oswController.processDatasetUnionRequest(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.send).toHaveBeenCalledWith("config.snap.proximity: must be at least 0 and at most 5 (got 9)");
        });

        test("When an error occurs, Expect to call next with HttpException and return 500 status code", async () => {
            // Arrange
            const req = getMockReq({ body: { user_id: "mock-user-id", ...datasetIds } });
            const { res, next } = getMockRes();
            const error = new Error("Some error message");

            // Mock the oswService.processUnionQueryRequest method to throw an error
            jest.spyOn(oswService, "processUnionRequest").mockRejectedValue(error);

            // Act
            await oswController.processDatasetUnionRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(expect.any(HttpException));
            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith("Error while processing the union dataset request");
        });
    });

    describe("processSelfMergeRequest", () => {
        test("When request body is empty, Expect to call next with InputException", async () => {
            // Arrange
            const req = getMockReq();
            const { res, next } = getMockRes();

            // Act
            await oswController.processDatasetSelfMergeRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(expect.any(InputException));
        });

        test("When request body proximity param is string, Expect to call next with InputException", async () => {
            // Arrange
            const req = getMockReq({
                body: {
                    user_id: "mock-user-id",
                    "tdei_dataset_id": "fa8e12ea-6b0c-4d3e-8b38-5b87b268e76b",
                    "proximity": "string"
                }
            });
            const { res, next } = getMockRes();

            // Act
            await oswController.processDatasetSelfMergeRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(expect.any(InputException));
        });

        test("When request body is valid, Expect to process the request and return 202 status code", async () => {
            // Arrange
            const req = getMockReq({
                body: {
                    user_id: "mock-user-id",
                    "tdei_dataset_id": "fa8e12ea-6b0c-4d3e-8b38-5b87b268e76b"
                }
            });
            const job_id = "mock-job-id";
            const { res, next } = getMockRes();

            jest.spyOn(oswService, "processSelfMergeRequest").mockResolvedValueOnce(job_id);
            // Act
            await oswController.processDatasetSelfMergeRequest(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(202);
            expect(res.send).toHaveBeenCalledWith(job_id);
            expect(res.setHeader).toHaveBeenCalledWith("Location", expect.any(String));
        });

        test("When request body is valid with proximity, Expect to process the request and return 202 status code", async () => {
            // Arrange
            const req = getMockReq({
                body: {
                    user_id: "mock-user-id",
                    "tdei_dataset_id": "fa8e12ea-6b0c-4d3e-8b38-5b87b268e76b",
                    "proximity": 10
                }
            });
            const job_id = "mock-job-id";
            const { res, next } = getMockRes();

            jest.spyOn(oswService, "processSelfMergeRequest").mockResolvedValueOnce(job_id);
            // Act
            await oswController.processDatasetSelfMergeRequest(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(202);
            expect(res.send).toHaveBeenCalledWith(job_id);
            expect(res.setHeader).toHaveBeenCalledWith("Location", expect.any(String));
        });

        test("When an error occurs, Expect to call next with HttpException and return 500 status code", async () => {
            // Arrange
            const req = getMockReq({
                body: {
                    user_id: "mock-user-id",
                    "tdei_dataset_id": "fa8e12ea-6b0c-4d3e-8b38-5b87b268e76b"
                }
            });
            const { res, next } = getMockRes();
            const error = new Error("Some error message");

            jest.spyOn(oswService, "processSelfMergeRequest").mockRejectedValue(error);

            // Act
            await oswController.processDatasetSelfMergeRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(expect.any(HttpException));
            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith("Error while processing the self merge dataset request");
        });
    });


    describe("downloadFeedbacks", () => {
        test("When project group id is missing, Expect to return HTTP status 500", async () => {
            const req = getMockReq({ params: {}, query: {} });
            const { res, next } = getMockRes();
            await oswController.downloadFeedbacks(req, res, next);
            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith('Error while downloading the feedback information');
            expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 500 }));
        });

        test("When request is valid without pagination, Expect to stream csv and set headers", async () => {
            const req = getMockReq({ query: { tdei_project_group_id: 'pg1' } });
            const { res, next } = getMockRes();
            const stream = new PassThrough();
            const pipeSpy = jest.spyOn(stream, 'pipe');
            jest.spyOn(oswService, 'downloadFeedbacks').mockResolvedValueOnce(stream as any);

            await oswController.downloadFeedbacks(req, res, next);

            expect(oswService.downloadFeedbacks).toHaveBeenCalledWith(expect.objectContaining({ tdei_project_group_id: 'pg1', format: 'csv' }));
            expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/csv');
            expect(res.setHeader).toHaveBeenCalledWith('Content-Disposition', 'attachment; filename="feedback.csv"');
            expect(pipeSpy).toHaveBeenCalledWith(res);
            expect(next).not.toHaveBeenCalled();
        });

        test.each(['csv', 'CSV'])("When request is valid with format %s, Expect to stream csv and set headers", async (fmt) => {
            const req = getMockReq({ query: { tdei_project_group_id: 'pg1', format: fmt } });
            const { res, next } = getMockRes();
            const stream = new PassThrough();
            const pipeSpy = jest.spyOn(stream, 'pipe');
            jest.spyOn(oswService, 'downloadFeedbacks').mockResolvedValueOnce(stream as any);

            await oswController.downloadFeedbacks(req, res, next);

            expect(oswService.downloadFeedbacks).toHaveBeenCalledWith(expect.objectContaining({ tdei_project_group_id: 'pg1', format: 'csv' }));
            expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/csv');
            expect(res.setHeader).toHaveBeenCalledWith('Content-Disposition', 'attachment; filename="feedback.csv"');
            expect(pipeSpy).toHaveBeenCalledWith(res);
            expect(next).not.toHaveBeenCalled();
        });

        test.each(['geojson', 'geoJSON', 'GeoJSON', 'GEOJSON'])("When request is for geojson format %s, Expect to stream geojson and set headers", async (fmt) => {
            const req = getMockReq({ query: { tdei_project_group_id: 'pg1', format: fmt } });
            const { res, next } = getMockRes();
            const stream = new PassThrough();
            const pipeSpy = jest.spyOn(stream, 'pipe');
            jest.spyOn(oswService, 'downloadFeedbacks').mockResolvedValueOnce(stream as any);

            await oswController.downloadFeedbacks(req, res, next);

            expect(oswService.downloadFeedbacks).toHaveBeenCalledWith(expect.objectContaining({ tdei_project_group_id: 'pg1', format: 'geojson' }));
            expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'application/geo+json');
            expect(res.setHeader).toHaveBeenCalledWith('Content-Disposition', 'attachment; filename="feedback.geojson"');
            expect(pipeSpy).toHaveBeenCalledWith(res);
            expect(next).not.toHaveBeenCalled();
        });

        test("When request includes pagination, Expect service called with page params", async () => {
            const req = getMockReq({ params: { tdei_project_group_id: 'pg1' }, query: { page_no: '2', page_size: '5' } });
            const { res, next } = getMockRes();
            const stream = new PassThrough();
            jest.spyOn(oswService, 'downloadFeedbacks').mockResolvedValueOnce(stream as any);

            await oswController.downloadFeedbacks(req, res, next);

            expect(oswService.downloadFeedbacks).toHaveBeenCalledWith(expect.objectContaining({ tdei_project_group_id: 'pg1', page_no: '2', page_size: '5', format: 'csv' }));
        });

        test("When sort field provided via due_date alias, Expect service called with sort_by", async () => {
            const req = getMockReq({ params: { tdei_project_group_id: 'pg1' }, query: { due_date: 'created_at', sort_order: 'asc' } });
            const { res, next } = getMockRes();
            const stream = new PassThrough();
            jest.spyOn(oswService, 'downloadFeedbacks').mockResolvedValueOnce(stream as any);

            await oswController.downloadFeedbacks(req, res, next);

            expect(oswService.downloadFeedbacks).toHaveBeenCalledWith(expect.objectContaining({ tdei_project_group_id: 'pg1', sort_by: 'created_at', sort_order: 'asc', format: 'csv' }));
        });

        test("When service throws InputException, Expect to return HTTP status 400", async () => {
            const req = getMockReq({ params: { tdei_project_group_id: 'pg1' }, query: {} });
            const { res, next } = getMockRes();
            const error = new InputException('invalid');
            jest.spyOn(oswService, 'downloadFeedbacks').mockRejectedValueOnce(error);

            await oswController.downloadFeedbacks(req, res, next);

            expect(res.status).toHaveBeenCalledWith(error.status);
            expect(res.send).toHaveBeenCalledWith(error.message);
            expect(next).toHaveBeenCalledWith(error);
        });

        test("When service throws an error, Expect to return HTTP status 500", async () => {
            const req = getMockReq({ params: { tdei_project_group_id: 'pg1' }, query: {} });
            const { res, next } = getMockRes();
            const error = new Error('db error');
            jest.spyOn(oswService, 'downloadFeedbacks').mockRejectedValueOnce(error);

            await oswController.downloadFeedbacks(req, res, next);

            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith('Error while downloading the feedback information');
            expect(next).toHaveBeenCalledWith(expect.any(HttpException));
        });

        test("When unsupported format is requested, Expect to return HTTP status 400", async () => {
            const req = getMockReq({ params: { tdei_project_group_id: 'pg1' }, query: { format: 'json' } });
            const { res, next } = getMockRes();
            const spy = jest.spyOn(oswService, 'downloadFeedbacks');

            await oswController.downloadFeedbacks(req, res, next);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.send).toHaveBeenCalledWith('Required fields are missing or invalid: format must be csv or geojson');
            expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 400 }));
            expect(spy).not.toHaveBeenCalled();
        });

        test("When unknown query parameter is supplied, Expect to return HTTP status 400", async () => {
            const req = getMockReq({ query: { tdei_project_group_id: 'pg1', fomat: 'json' } });
            const { res, next } = getMockRes();
            const spy = jest.spyOn(oswService, 'downloadFeedbacks');

            await oswController.downloadFeedbacks(req, res, next);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.send).toHaveBeenCalledWith('Required fields are missing or invalid: property fomat should not exist');
            expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 400 }));
            expect(spy).not.toHaveBeenCalled();
        });
    });

    describe("OSW Controller - createInclineRequest", () => {

        test("When request body is empty, Expect to return HTTP status 400", async () => {
            // Arrange
            const req = getMockReq({ query: {} });
            const { res, next } = getMockRes();
            const inputException = new InputException("Missing tdei_dataset_id input", res);
            jest.spyOn(oswService, "calculateInclination").mockRejectedValueOnce(inputException);

            // Act
            await oswController.createInclineRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(inputException);
        });

        test("When required input is empty, Expect to return HTTP status 400", async () => {
            // Arrange
            const req = getMockReq({
                query: {
                    tdei_dataset_id: undefined
                },
                body: {
                    user_id: "mock-user-id"
                }
            });
            const { res, next } = getMockRes();
            const inputException = new InputException("Missing tdei_dataset_id input", res);
            jest.spyOn(oswService, "calculateInclination").mockRejectedValueOnce(inputException);

            // Act
            await oswController.createInclineRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(inputException);
        });

        test("When user is not authorized, Expect to return HTTP status 403", async () => {
            // Arrange
            const req = getMockReq({
                params: {
                    tdei_dataset_id: "mock-dataset-id"
                },
                body: {
                    user_id: "mock-user-id"
                }
            });
            const { res, next } = getMockRes();
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById").mockResolvedValueOnce({ tdei_project_group_id: "mock-project-group-id" } as any);
            jest.spyOn(Utility, "authorizeRoles").mockResolvedValueOnce(false);
            const unauthenticatedException = new ForbiddenAccess();
            jest.spyOn(oswService, "calculateInclination").mockRejectedValueOnce(unauthenticatedException);

            // Act
            await oswController.createInclineRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(unauthenticatedException);
        });

        test("When user is not authorized wrong api key, Expect to return HTTP status 403", async () => {
            // Arrange
            const req = getMockReq({
                params: {
                    tdei_dataset_id: "mock-dataset-id"
                },
                body: {
                    user_id: "mock-user-id"
                },
                headers: {
                    'x-api-key': 'Wrong key'
                }
            });
            const { res, next } = getMockRes();
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById").mockResolvedValueOnce({ tdei_project_group_id: "mock-project-group-id" } as any);
            jest.spyOn(Utility, "authorizeRoles").mockResolvedValueOnce(false);
            const unauthenticatedException = new ForbiddenAccess();
            jest.spyOn(oswService, "calculateInclination").mockRejectedValueOnce(unauthenticatedException);

            // Act
            await oswController.createInclineRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(unauthenticatedException);
        });

        test("When request is valid, Expect to return HTTP status 202 with job_id", async () => {
            // Arrange
            const req = getMockReq({
                params: {
                    tdei_dataset_id: "mock-dataset-id"
                },
                body: {
                    user_id: "mock-user-id"
                }
            });
            const { res, next } = getMockRes();
            const job_id = "mock-job-id";
            jest.spyOn(tdeiCoreService, "getDatasetDetailsById").mockResolvedValueOnce({ tdei_project_group_id: "mock-project-group-id" } as any);
            jest.spyOn(Utility, "authorizeRoles").mockResolvedValueOnce(true);
            jest.spyOn(oswService, "calculateInclination").mockResolvedValueOnce(job_id);

            // Act
            await oswController.createInclineRequest(req, res, next);

            // Assert
            expect(res.setHeader).toHaveBeenCalledWith("Location", `${JOBS_API_PATH}?job_id=${job_id}`);
            expect(res.status).toHaveBeenCalledWith(202);
            expect(res.send).toHaveBeenCalledWith(job_id);
        });
    });

    describe("OSW Controller - generatePMtiles", () => {
        test("When requested with valid parameters, Expect to return HTTP status 202 and job_id", async () => {
            // Arrange
            const req = getMockReq({
                params: { tdei_dataset_id: "mock-dataset-id" },
                body: { user_id: "mock-user-id" }
            });
            const { res, next } = getMockRes();
            const job_id = "mock-job-id";
            jest.spyOn(oswService, "generatePMTiles").mockResolvedValueOnce(job_id);

            // Act
            await oswController.generatePMtiles(req, res, next);

            // Assert
            expect(res.setHeader).toHaveBeenCalledWith("Location", `${JOBS_API_PATH}?job_id=${job_id}`);
            expect(res.status).toHaveBeenCalledWith(202);
            expect(res.send).toHaveBeenCalledWith(job_id);
            expect(next).not.toHaveBeenCalled();
        });

        test("When service throws HttpException, Expect to return error status and call next", async () => {
            // Arrange
            const req = getMockReq({
                params: { tdei_dataset_id: "mock-dataset-id" },
                body: { user_id: "mock-user-id" }
            });
            const { res, next } = getMockRes();
            const error = new HttpException(400, "Bad request");
            jest.spyOn(oswService, "generatePMTiles").mockRejectedValueOnce(error);

            // Act
            await oswController.generatePMtiles(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(error.status);
            expect(res.send).toHaveBeenCalledWith(error.message);
            expect(next).toHaveBeenCalledWith(error);
        });

        test("When service throws generic error, Expect to return HTTP status 500 and call next", async () => {
            // Arrange
            const req = getMockReq({
                params: { tdei_dataset_id: "mock-dataset-id" },
                body: { user_id: "mock-user-id" }
            });
            const { res, next } = getMockRes();
            jest.spyOn(oswService, "generatePMTiles").mockRejectedValueOnce(new Error("Service error"));

            // Act
            await oswController.generatePMtiles(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith("Error while generating PM tiles");
            expect(next).not.toHaveBeenCalledWith(expect.any(HttpException));
        });
    });

    describe("OSW Controller - retrievePmTiles", () => {
        test("When requested with valid tdei_dataset_id, Expect to return HTTP status 200 and pmTilesUrl", async () => {
            // Arrange
            const req = getMockReq({
                params: { tdei_dataset_id: "mock-dataset-id" }
            });
            const { res, next } = getMockRes();
            const pmTilesUrl = "https://mock-url.com/pmtiles";
            jest.spyOn(oswService, "getDownloadableOSWPmTilesUrl").mockResolvedValueOnce(pmTilesUrl);

            // Act
            await oswController.retrievePmTiles(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.send).toHaveBeenCalledWith(pmTilesUrl);
            expect(next).not.toHaveBeenCalled();
        });

        test("When service throws HttpException, Expect to return error status and call next", async () => {
            // Arrange
            const req = getMockReq({
                params: { tdei_dataset_id: "mock-dataset-id" }
            });
            const { res, next } = getMockRes();
            const error = new HttpException(404, "Not found");
            jest.spyOn(oswService, "getDownloadableOSWPmTilesUrl").mockRejectedValueOnce(error);

            // Act
            await oswController.retrievePmTiles(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(error.status);
            expect(res.send).toHaveBeenCalledWith(error.message);
            expect(next).toHaveBeenCalledWith(error);
        });

        test("When service throws generic error, Expect to return HTTP status 500 and call next", async () => {
            // Arrange
            const req = getMockReq({
                params: { tdei_dataset_id: "mock-dataset-id" }
            });
            const { res, next } = getMockRes();
            jest.spyOn(oswService, "getDownloadableOSWPmTilesUrl").mockRejectedValueOnce(new Error("Service error"));

            // Act
            await oswController.retrievePmTiles(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith("Error while retriving the PM tiles");
            expect(next).not.toHaveBeenCalledWith(expect.any(HttpException));
        });
    });

    describe("OSW Controller - updateDatasetVisibility", () => {
        test("When allow_viewer_access is valid boolean, Expect to update visibility and return HTTP status 200", async () => {
            // Arrange
            const req = getMockReq({
                params: { tdei_dataset_id: "mock-dataset-id" },
                body: { allow_viewer_access: true }
            });
            const { res, next } = getMockRes();
            jest.spyOn(oswService, "updateDatasetVisibility").mockResolvedValueOnce(true);

            // Act
            await oswController.updateDatasetVisibility(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.send).toHaveBeenCalledWith("Dataset visibility updated successfully");
            expect(next).not.toHaveBeenCalled();
        });

        test("When allow_viewer_access is missing, Expect to throw InputException", async () => {
            // Arrange
            const req = getMockReq({
                params: { tdei_dataset_id: "mock-dataset-id" },
                body: {}
            });
            const { res, next } = getMockRes();

            // Act
            await oswController.updateDatasetVisibility(req, res, next);

            // Assert
            expect(res.status).not.toHaveBeenCalledWith(200);
            expect(res.send).not.toHaveBeenCalledWith("Dataset visibility updated successfully");
            expect(next).toHaveBeenCalledWith(expect.any(InputException));
        });

        test("When allow_viewer_access is not boolean, Expect to throw InputException", async () => {
            // Arrange
            const req = getMockReq({
                params: { tdei_dataset_id: "mock-dataset-id" },
                body: { allow_viewer_access: "not-a-boolean" }
            });
            const { res, next } = getMockRes();

            // Act
            await oswController.updateDatasetVisibility(req, res, next);

            // Assert
            expect(res.status).not.toHaveBeenCalledWith(200);
            expect(res.send).not.toHaveBeenCalledWith("Dataset visibility updated successfully");
            expect(next).toHaveBeenCalledWith(expect.any(InputException));
        });

        test("When service throws HttpException, Expect to return error status and call next", async () => {
            // Arrange
            const req = getMockReq({
                params: { tdei_dataset_id: "mock-dataset-id" },
                body: { allow_viewer_access: true }
            });
            const { res, next } = getMockRes();
            const error = new HttpException(400, "Bad request");
            jest.spyOn(oswService, "updateDatasetVisibility").mockRejectedValueOnce(error);

            // Act
            await oswController.updateDatasetVisibility(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(error.status);
            expect(res.send).toHaveBeenCalledWith(error.message);
            expect(next).toHaveBeenCalledWith(error);
        });

        test("When service throws generic error, Expect to return HTTP status 500 and not call next with HttpException", async () => {
            // Arrange
            const req = getMockReq({
                params: { tdei_dataset_id: "mock-dataset-id" },
                body: { allow_viewer_access: true }
            });
            const { res, next } = getMockRes();
            jest.spyOn(oswService, "updateDatasetVisibility").mockRejectedValueOnce(new Error("Service error"));

            // Act
            await oswController.updateDatasetVisibility(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith("Error while updating the dataset visibility");
            expect(next).not.toHaveBeenCalledWith(expect.any(HttpException));
        });
    });

    describe("OSW Controller - getFeedbackMetadata", () => {
        test("When requested with valid tdei_project_group_id, Expect to return HTTP status 200 and feedbackMetadata", async () => {
            // Arrange
            const req = getMockReq({
                query: { tdei_project_group_id: "mock-project-group-id" },
                body: { user_id: "mock-user-id" }
            });
            const { res, next } = getMockRes();
            const feedbackMetadata: any = { count: 5, overdue: 0, open: 3 };
            jest.spyOn(oswService, "getFeedbacksMetadata").mockResolvedValueOnce(feedbackMetadata);

            // Act
            await oswController.getFeedbackMetadata(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.send).toHaveBeenCalledWith(feedbackMetadata);
            expect(next).not.toHaveBeenCalled();
        });

        test("When service throws InputException, Expect to return error status and call next", async () => {
            // Arrange
            const req = getMockReq({
                query: { tdei_project_group_id: "mock-project-group-id" },
                body: { user_id: "mock-user-id" }
            });
            const { res, next } = getMockRes();
            const error = new InputException("Invalid input");
            jest.spyOn(oswService, "getFeedbacksMetadata").mockRejectedValueOnce(error);

            // Act
            await oswController.getFeedbackMetadata(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(error.status);
            expect(res.send).toHaveBeenCalledWith(error.message);
            expect(next).toHaveBeenCalledWith(error);
        });

        test("When service throws generic error, Expect to return HTTP status 500 and call next", async () => {
            // Arrange
            const req = getMockReq({
                query: { tdei_project_group_id: "mock-project-group-id" },
                body: { user_id: "mock-user-id" }
            });
            const { res, next } = getMockRes();
            jest.spyOn(oswService, "getFeedbacksMetadata").mockRejectedValueOnce(new Error("Service error"));

            // Act
            await oswController.getFeedbackMetadata(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith("Error while fetching the feedback metadata");
            expect(next).toHaveBeenCalledWith(expect.any(HttpException));
        });
    });

    describe("OSW Controller - getFeedbackRequests", () => {
        test("When request is valid, Expect to return HTTP status 200 and feedbacks", async () => {
            // Arrange
            const req = getMockReq({
                query: {
                    tdei_project_group_id: "mock-project-group-id",
                    tdei_dataset_id: "mock-dataset-id"
                },
                body: {
                    user_id: "mock-user-id"
                }
            });
            const { res, next } = getMockRes();
            const expectedFeedbacks: any = [{ feedback_text: "Test feedback" }];
            jest.spyOn(oswService, "getFeedbacks").mockResolvedValueOnce(expectedFeedbacks);

            // Act
            await oswController.getFeedbackRequests(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.send).toHaveBeenCalledWith(expectedFeedbacks);
            expect(next).not.toHaveBeenCalled();
        });

        test("When validation fails, Expect to call next with InputException", async () => {
            // Arrange
            const req = getMockReq({
                query: {},
                body: { user_id: "mock-user-id" }
            });
            const { res, next } = getMockRes();

            // Act
            await oswController.getFeedbackRequests(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(expect.any(HttpException));
        });

        test("When service throws error, Expect to return HTTP status 500 and call next", async () => {
            // Arrange
            const req = getMockReq({
                query: {
                    tdei_project_group_id: "mock-project-group-id"
                },
                body: { user_id: "mock-user-id" }
            });
            const { res, next } = getMockRes();
            jest.spyOn(oswService, "getFeedbacks").mockRejectedValueOnce(new Error("Service error"));

            // Act
            await oswController.getFeedbackRequests(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith("Error while fetching the feedback information");
            expect(next).toHaveBeenCalledWith(expect.any(HttpException));
        });
    });

    describe("OSW Controller - addFeedbackRequest", () => {
        test("When request body is empty, Expect to call next with InputException", async () => {
            // Arrange
            const req = getMockReq({ body: null, params: { project_id: "mock-project-id", tdei_dataset_id: "mock-dataset-id" } });
            const { res, next } = getMockRes();

            // Act
            await oswController.addFeedbackRequest(req, res, next);

            // Assert
            expect(next).toHaveBeenCalledWith(expect.any(InputException));
        });

        test("When feedback is valid, Expect to return HTTP status 200", async () => {
            // Arrange
            const req = getMockReq({
                body: {
                    feedback_text: "Test feedback",
                    customer_email: "test@example.com",
                    location_latitude: 1,
                    location_longitude: 2,
                    due_date: "2025-08-29T00:00:00Z"
                },
                params: {
                    project_id: "mock-project-id",
                    tdei_dataset_id: "mock-dataset-id"
                }
            });
            const { res, next } = getMockRes();
            jest.spyOn(oswService, "addFeedbackRequest").mockResolvedValueOnce("101");

            // Act
            await oswController.addFeedbackRequest(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.send).toHaveBeenCalledWith(expect.any(String));
            expect(next).not.toHaveBeenCalled();
        });

        test("When service throws HttpException, Expect to return error status and call next", async () => {
            // Arrange
            const req = getMockReq({
                body: {
                    feedback_text: "Test feedback",
                    customer_email: "test@example.com",
                    location_latitude: 1,
                    location_longitude: 2,
                    due_date: "2025-08-29T00:00:00Z"
                },
                params: {
                    project_id: "mock-project-id",
                    tdei_dataset_id: "mock-dataset-id"
                }
            });
            const { res, next } = getMockRes();
            const error = new HttpException(400, "Bad request");
            jest.spyOn(oswService, "addFeedbackRequest").mockRejectedValueOnce(error);

            // Act
            await oswController.addFeedbackRequest(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(error.status);
            expect(res.send).toHaveBeenCalledWith(error.message);
            expect(next).toHaveBeenCalledWith(error);
        });

        test("When service throws generic error, Expect to return HTTP status 500 and call next", async () => {
            // Arrange
            const req = getMockReq({
                body: {
                    feedback_text: "Test feedback",
                    customer_email: "test@example.com",
                    location_latitude: 1,
                    location_longitude: 2,
                    due_date: "2025-08-29T00:00:00Z"
                },
                params: {
                    project_id: "mock-project-id",
                    tdei_dataset_id: "mock-dataset-id"
                }
            });
            const { res, next } = getMockRes();
            jest.spyOn(oswService, "addFeedbackRequest").mockRejectedValueOnce(new Error("Service error"));

            // Act
            await oswController.addFeedbackRequest(req, res, next);

            // Assert
            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith("Error while processing the feedback request");
            expect(next).toHaveBeenCalledWith(expect.any(HttpException));
        });
    });

    describe("OSW Controller - updateFeedbackStatus", () => {
        afterEach(() => {
            jest.restoreAllMocks();
        });

        test("When request body is not an array, Expect HTTP 400", async () => {
            const req = getMockReq({
                params: { project_id: "pg1", tdei_dataset_id: "ds1" },
                body: {} // not an array
            });
            const { res, next } = getMockRes();

            await oswController.updateFeedbackStatus(req, res, next);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.send).toHaveBeenCalledWith("Request body must be an array of Feedback status objects");
        });

        test("When valid array provided, Expect to call service and return 200 with report", async () => {
            const req = getMockReq({
                params: { project_id: "pg1", tdei_dataset_id: "ds1" },
                body: [{ id: 1, status: "resolved" }]
            });
            // attach user_id to the array object (controller reads (request.body as any).user_id)
            (req.body as any).user_id = "mock-user-id";

            // Make FeedbackStatusRequestDto.from() return an object with validateRequestInput() => true
            jest.spyOn(FeedbackStatusRequestDto, "from").mockImplementation((v: any) => {
                return { ...v, validateRequestInput: async () => true } as any;
            });

            const report = [{ id: 1, message: "Updated", status: "Success" }];
            jest.spyOn(oswService, "updateFeedbackStatus").mockResolvedValueOnce(report as any);

            const { res, next } = getMockRes();
            await oswController.updateFeedbackStatus(req, res, next);

            expect(oswService.updateFeedbackStatus).toHaveBeenCalledWith(
                "pg1",
                "ds1",
                "mock-user-id",
                expect.any(Array)
            );
            expect(res.status).toHaveBeenCalledWith(200);
            expect(res.send).toHaveBeenCalledWith(report);
            expect(next).not.toHaveBeenCalled();
        });

        test("When service throws HttpException, Expect to return error status and call next", async () => {
            const req = getMockReq({
                params: { project_id: "pg1", tdei_dataset_id: "ds1" },
                body: [{ id: 2, status: "open" }]
            });
            (req.body as any).user_id = "mock-user-id";

            jest.spyOn(FeedbackStatusRequestDto, "from").mockImplementation((v: any) => {
                return { ...v, validateRequestInput: async () => true } as any;
            });

            const error = new HttpException(400, "Bad request");
            jest.spyOn(oswService, "updateFeedbackStatus").mockRejectedValueOnce(error);

            const { res, next } = getMockRes();
            await oswController.updateFeedbackStatus(req, res, next);

            expect(res.status).toHaveBeenCalledWith(error.status);
            expect(res.send).toHaveBeenCalledWith(error.message);
            expect(next).toHaveBeenCalledWith(error);
        });

        test("When service throws generic error, Expect HTTP 500", async () => {
            const req = getMockReq({
                params: { project_id: "pg1", tdei_dataset_id: "ds1" },
                body: [{ id: 3, status: "resolved" }]
            });
            (req.body as any).user_id = "mock-user-id";

            jest.spyOn(FeedbackStatusRequestDto, "from").mockImplementation((v: any) => {
                return { ...v, validateRequestInput: async () => true } as any;
            });

            jest.spyOn(oswService, "updateFeedbackStatus").mockRejectedValueOnce(new Error("Service error"));

            const { res, next } = getMockRes();
            await oswController.updateFeedbackStatus(req, res, next);

            expect(res.status).toHaveBeenCalledWith(500);
            expect(res.send).toHaveBeenCalledWith("Error while updating the feedback status");
        });

        test("When model validation fails for all items, Expect to call next with InputException and not call service", async () => {
            // Arrange
            const req = getMockReq({
                params: { project_id: "pg1", tdei_dataset_id: "ds1" },
                body: [{ id: 1, status: "resolved" }]
            });
            (req.body as any).user_id = "mock-user-id";

            // Make FeedbackStatusRequestDto.from() return an object whose validateRequestInput resolves to false
            jest.spyOn(FeedbackStatusRequestDto, "from").mockImplementation((v: any) => {
                return {
                    ...v, validateRequestInput: async () => {
                        throw new InputException(`Required fields are missing or invalid`);
                    }
                } as any;
            });

            const updateSpy = jest.spyOn(oswService, "updateFeedbackStatus").mockResolvedValueOnce([] as any);

            const { res, next } = getMockRes();

            // Act
            await oswController.updateFeedbackStatus(req, res, next);

            // Assert
            expect(updateSpy).not.toHaveBeenCalled();
            expect(next).toHaveBeenCalledWith(expect.any(InputException));
        });
    });
});

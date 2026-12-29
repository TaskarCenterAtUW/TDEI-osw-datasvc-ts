import orchestratorConfig from "../../src/tdei-orchestrator-config_v2.json";
import { OrchestratorWorkflowConfig } from "../../src/orchestrator_v2/workflow/workflow-config-model";
import { OrchestratorUtility } from "../../src/orchestrator_v2/orchestrator-utility";

describe("Workflow config", () => {
    it("should load message_application_properties for osw_validation task", () => {
        const oc = new OrchestratorWorkflowConfig(orchestratorConfig as any);
        const workflow = oc.getWorkflowByName("osw_upload");
        expect(workflow).toBeDefined();

        const task = workflow!.tasks.find((t) => t.task_reference_name === "osw_validation");
        expect(task).toBeDefined();
        expect(task!.message_application_properties).toBeDefined();
        expect(task!.message_application_properties).toEqual({
            file_size_mb: "<%=workflow_input.upload_file_size_mb%>",
        });
    });

    it("should load message_application_properties for osw_validation_only task", () => {
        const oc = new OrchestratorWorkflowConfig(orchestratorConfig as any);
        const workflow = oc.getWorkflowByName("osw_validation_only");
        expect(workflow).toBeDefined();

        const task = workflow!.tasks.find((t) => t.task_reference_name === "osw_validation_only");
        expect(task).toBeDefined();
        expect(task!.message_application_properties).toBeDefined();
        expect(task!.message_application_properties).toEqual({
            file_size_mb: "<%=workflow_input.upload_file_size_mb%>",
        });
    });

    it("should load message_application_properties for osw_osm_formatting_ON_DEMAND task", () => {
        const oc = new OrchestratorWorkflowConfig(orchestratorConfig as any);
        const workflow = oc.getWorkflowByName("osw_formatting_on_demand");
        expect(workflow).toBeDefined();

        const task = workflow!.tasks.find((t) => t.task_reference_name === "osw_osm_formatting_ON_DEMAND");
        expect(task).toBeDefined();
        expect(task!.message_application_properties).toBeDefined();
        expect(task!.message_application_properties).toEqual({
            file_size_mb: "<%=workflow_input.upload_file_size_mb%>",
        });
    });

    it("should load message_application_properties for osw_quality_metric_on_demand task", () => {
        const oc = new OrchestratorWorkflowConfig(orchestratorConfig as any);
        const workflow = oc.getWorkflowByName("osw_quality_metric_on_demand");
        expect(workflow).toBeDefined();

        const task = workflow!.tasks.find((t) => t.task_reference_name === "osw_quality_metric_on_demand");
        expect(task).toBeDefined();
        expect(task!.message_application_properties).toBeDefined();
        expect(task!.message_application_properties).toEqual({
            file_size_mb: "<%=workflow_input.upload_file_size_mb%>",
        });
    });

    it("should send pathways_convert to the converter and listen for its replies", () => {
        const oc = new OrchestratorWorkflowConfig(orchestratorConfig as any);
        const workflow = oc.getWorkflowByName("pathways_convert");
        expect(workflow).toBeDefined();

        const task = workflow!.tasks.find((t) => t.task_reference_name === "pathways_convert");
        expect(task!.topic).toBe("pathways-converter-request");
        expect(Object.keys(task!.input_params)).toEqual(expect.arrayContaining(["jobId", "arcgis_url", "dxf_file_upload_path"]));
        expect(orchestratorConfig.subscriptions).toContainEqual(expect.objectContaining({ topic: "pathways-converter-response", subscription: "res-handler" }));
        expect(orchestratorConfig.dlq_subscriptions).toContainEqual(expect.objectContaining({ topic: "pathways-converter-request" }));
    });

    it("should render pathways_convert's messages and job update from its templates", () => {
        const oc = new OrchestratorWorkflowConfig(orchestratorConfig as any);
        const workflow = oc.getWorkflowByName("pathways_convert")!;
        const [convert, update] = workflow.tasks;
        const workflow_input: any = {
            job_id: "399", user_id: "u1", arcgis_url: "https://example.com/arcgis/rest/services/x/MapServer",
            dxf_file_upload_path: "", layers: "7", crs: "", control: null, station: "123", level_pattern: "",
            levels: { Platform: -1 }, exclude_levels: ["Roof"], agency_gtfs_dataset_id: "", parent_station: "",
            platforms: null, tdei_auth_token: "", tdei_api_key: ""
        };

        // The request: text stays text (even when it looks like a number), JSON options arrive as JSON
        const request = OrchestratorUtility.map_props(convert.input_params, { workflow_input });
        expect(request).toEqual(expect.objectContaining({
            jobId: "399", layers: "7", station: "123", levels: { Platform: -1 }, exclude_levels: ["Roof"]
        }));
        expect(request.crs).toBe(""); // dropped before publishing, with the other empty options

        // The reply
        const files = { sodo: { "report.md": "https://x/pathways-converter/399/sodo/report.md" } };
        const job_metadata = { sodo: { stops: 8, platforms: 3 } };
        const output = OrchestratorUtility.map_props(convert.output_params, {
            data: { success: true, message: "Converted 1 station(s)", file_upload_path: "https://x/pathways-converter/399/pathways-converter-output.zip", files, job_metadata }
        });
        expect(output).toEqual({ success: true, message: "Converted 1 station(s)", file_upload_path: "https://x/pathways-converter/399/pathways-converter-output.zip", files, job_metadata });

        // The job update
        const updated = OrchestratorUtility.map_props(update.input_params, { workflow_input, tasks: { pathways_convert: { output } } });
        expect(updated.where).toEqual({ job_id: "399" });
        expect(updated.data.download_url).toBe("https://x/pathways-converter/399/pathways-converter-output.zip");
        expect(updated.data.status).toBe("COMPLETED");
        expect(JSON.parse(updated.data.response_props)).toEqual({ files, job_metadata });

        // On failure: the converter's own message, or a general one when there was no reply
        const failure = (orchestratorConfig.workflows.find((w: any) => w.name === "pathways_convert") as any).exception_task[0];
        const failed = OrchestratorUtility.map_props(failure.input_params, { workflow_input, tasks: { pathways_convert: { output: { message: "the drawings gave no stations" } } } });
        expect(failed.data).toEqual(expect.objectContaining({ status: "FAILED", message: "the drawings gave no stations" }));
        const unanswered = OrchestratorUtility.map_props(failure.input_params, { workflow_input, tasks: {} });
        expect(unanswered.data.message).toBe("Pathways conversion failed");
    });

    it("should carry the quality report's POI options to the report request, empty when not chosen", () => {
        const oc = new OrchestratorWorkflowConfig(orchestratorConfig as any);
        const workflow = oc.getWorkflowByName("osw_quality_report")!;
        const [request] = workflow.tasks;
        const base = { jobId: "7", tdei_dataset_ids: "d1", tdei_api_key: "k", tdei_auth_token: "t", pois_file_url: "" };

        // The key must be present, which is why the service always sends it
        expect(workflow.validateInput(base)).toBe(false);

        const options = (workflow_input: any) => {
            const { poi_types } = OrchestratorUtility.map_props(request.input_params, { workflow_input });
            return { poi_types };
        };

        const chosen = { ...base, poi_types: "civic,leisure" };
        expect(workflow.validateInput(chosen)).toBe(true);
        expect(options(chosen)).toEqual({ poi_types: "civic,leisure" });
        expect(options({ ...base, poi_types: "civic" })).toEqual({ poi_types: "civic" });

        // Not chosen: empty text, which the report pipeline reads as its default
        const defaults = { ...base, poi_types: "" };
        expect(workflow.validateInput(defaults)).toBe(true);
        expect(options(defaults)).toEqual({ poi_types: "" });

        // No state is sent: the report works it out from the dataset's area
        expect(request.input_params).not.toHaveProperty("poi_state");
    });

    it("should carry the quality report's pois_file link to the report request unchanged, empty without a file", () => {
        const oc = new OrchestratorWorkflowConfig(orchestratorConfig as any);
        const workflow = oc.getWorkflowByName("osw_quality_report")!;
        const [request] = workflow.tasks;
        const base = { jobId: "7", tdei_dataset_ids: "d1", tdei_api_key: "k", tdei_auth_token: "t", poi_types: "" };

        // The key must be present, which is why the service always sends it
        expect(workflow.validateInput(base)).toBe(false);

        // A SAS link: its &, = and % must survive the template and the JSON parse untouched
        const link = "https://store.blob.core.windows.net/osw/jobs/quality-report/2026/11/u1/pois.csv?sv=2021-08-06&se=2026-11-22T00%3A00%3A00Z&sr=b&sp=r&sig=a%2Bb%3D";
        const withFile = { ...base, pois_file_url: link };
        expect(workflow.validateInput(withFile)).toBe(true);
        expect(OrchestratorUtility.map_props(request.input_params, { workflow_input: withFile }).pois_file_url).toBe(link);

        const withoutFile = { ...base, pois_file_url: "" };
        expect(workflow.validateInput(withoutFile)).toBe(true);
        expect(OrchestratorUtility.map_props(request.input_params, { workflow_input: withoutFile }).pois_file_url).toBe("");
    });

    describe.each([
        ["pathways_validation_only", "pathways_validation_only", {}],
        ["pathways_upload", "pathways_upload_validation", { tdei_dataset_id: "d1" }],
        ["pathways_publish", "pathways_publish_validation", {}],
    ])("%s", (name, taskName, kept) => {
        const workflow: any = orchestratorConfig.workflows.find((w: any) => w.name === name);
        const validation = workflow.tasks.find((t: any) => t.task_reference_name === taskName);
        const update = workflow.tasks[workflow.tasks.length - 1];
        const failure = workflow.exception_task.find((t: any) => t.task_reference_name === "job_failure_db");
        const workflow_input = { job_id: "399", tdei_dataset_id: "d1" };
        const report_url = "https://x/pathways/feed-validation-report-1a2b3c4d.zip";
        const report_summary = { valid: true, feed: "feed.zip", strict: false, codesByOutcome: { warning: 2 } };

        const jobData = (template: any, output: any) =>
            OrchestratorUtility.map_props(template.input_params, { workflow_input, tasks: output ? { [taskName]: { output } } : {} }).data;

        it("should keep the validation report on the job", () => {
            const output = OrchestratorUtility.map_props(validation.output_params, {
                data: { success: true, message: "", report_url, report_summary }
            });
            expect(output).toEqual(expect.objectContaining({ report_url, report_summary }));

            const updated = jobData(update, output);
            expect(updated.download_url).toBe(report_url);
            expect(JSON.parse(updated.response_props)).toEqual({ ...kept, report_summary });
        });

        it("should keep the report of a failed validation", () => {
            const output = OrchestratorUtility.map_props(validation.output_params, {
                data: { success: false, message: "errors", report_url, report_summary }
            });
            const failed = jobData(failure, output);
            expect(failed.status).toBe("FAILED");
            expect(failed.download_url).toBe(report_url);
            expect(JSON.parse(failed.response_props)).toEqual({ ...kept, report_summary });
        });

        it("should fail cleanly with no report", () => {
            // No reply, or a reply from a worker that sends no report
            const failed = jobData(failure, undefined);
            expect(failed.download_url).toBe("");
            expect(JSON.parse(failed.response_props)).toEqual(kept);

            const output = OrchestratorUtility.map_props(validation.output_params, { data: { success: true, message: "" } });
            const updated = jobData(update, output);
            expect(updated.download_url).toBe("");
            expect(updated.status).toBe("COMPLETED");
            expect(JSON.parse(updated.response_props)).toEqual(expect.objectContaining(kept));
        });
    });

    it("should send the union request with its config to the backend and report the backend's reason on failure", () => {
        const oc = new OrchestratorWorkflowConfig(orchestratorConfig as any);
        const workflow = oc.getWorkflowByName("osw_union_dataset")!;
        const unionTask = workflow.tasks.find((t) => t.task_reference_name === "osw_union")!;
        expect(unionTask.topic).toBe("backend-request");

        // The job's parameters, as osw-service starts the workflow
        const parameters = {
            tdei_dataset_id_one: "ds-1",
            tdei_dataset_id_two: "ds-2",
            config: {
                snap: { mode: "default", proximity: 1 },
                extensions: { mode: "default", points: { proximity: 1 }, polygons: { enabled: false } }
            }
        };
        const workflow_input = OrchestratorUtility.map_props(workflow.workflow_input, {
            job_id: "77", service: "union_dataset", parameters, user_id: "u1", tdei_dataset_id_one: "ds-1", tdei_dataset_id_two: "ds-2",
            register_dataset: "no", registered_tdei_dataset_id: ""
        });
        expect(workflow_input.parameters).toEqual(parameters);

        // The backend request carries the config unchanged, booleans included
        const request = OrchestratorUtility.map_props(unionTask.input_params, { workflow_input });
        expect(request).toEqual({ service: "union_dataset", user_id: "u1", parameters });

        // On failure: the backend's own message appended, or none when there was no reply
        const failure = (orchestratorConfig.workflows.find((w: any) => w.name === "osw_union_dataset") as any).exception_task
            .find((t: any) => t.task_reference_name === "job_failure_db");
        const reason = "config.snap.proximity: must be at least 0 and at most 5 (got 9)";
        const failed = OrchestratorUtility.map_props(failure.input_params, {
            workflow_input, tasks: { osw_union: { output: { success: false, message: reason } } }
        });
        expect(failed.data).toEqual(expect.objectContaining({
            status: "FAILED",
            message: `Union between datasets ds-1 and ds-2 failed: ${reason}`
        }));
        const unanswered = OrchestratorUtility.map_props(failure.input_params, { workflow_input, tasks: {} });
        expect(unanswered.data.message).toBe("Union between datasets ds-1 and ds-2 failed");
        const laterTaskFailed = OrchestratorUtility.map_props(failure.input_params, {
            workflow_input, tasks: { osw_union: { output: { success: true, message: "Dataset uploaded successfully!" } } }
        });
        expect(laterTaskFailed.data.message).toBe("Union between datasets ds-1 and ds-2 failed");
    });

    it("keeps download-only spatial workflows on the else branch and registers through shared ingest", () => {
        const oc = new OrchestratorWorkflowConfig(orchestratorConfig as any);
        const ingest = oc.getWorkflowByName("osw_ingest_osw_dataset")!;
        expect(ingest.tasks.map((t) => t.task_reference_name)).toEqual([
            "osw_validation",
            "get_blob_folder_path_wo_ext",
            "osw_compression",
            "update_osw_db",
            "osw_extract_load",
            "osw_osm_formatting",
            "update_formatted_url_db",
            "osm_compression",
            "update_osm_db",
            "osw_pre_release_db",
        ]);
        expect(ingest.tasks.some((t) => t.task_reference_name === "osm_upload_job_update_db")).toBe(false);
        expect(ingest.workflow_input.upload_file_size_mb).toBe("<%=upload_file_size_mb%>");
        const ingestValidation = ingest.tasks.find((t) => t.task_reference_name === "osw_validation")!;
        expect(ingestValidation.message_application_properties).toEqual({
            file_size_mb: "<%=workflow_input.upload_file_size_mb%>",
        });

        for (const name of ["osw_union_dataset", "osw_spatial_join", "osw_dataset_bbox", "osw_self_merge_dataset"]) {
            const workflow = oc.getWorkflowByName(name)!;
            const decision = workflow.tasks.find((t) => t.type === "Decision")!;
            expect(decision.task_reference_name).toBe("register_or_download");
            expect(decision.else_tasks!.map((t) => t.type)).toEqual(["Utility", "Utility"]);
            expect(decision.then_tasks!.map((t) => t.task_reference_name)).toEqual([
                "require_output_file",
                "create_registered_dataset",
                "ingest_registered_dataset",
                "register_job_complete",
            ]);
            const createRegistered = decision.then_tasks!.find((t) => t.task_reference_name === "create_registered_dataset")!;
            expect(createRegistered.output_params.upload_file_size_mb).toBe("<%=upload_file_size_mb%>");
            const ingestRegistered = decision.then_tasks!.find((t) => t.task_reference_name === "ingest_registered_dataset")!;
            expect(ingestRegistered.input_params.upload_file_size_mb).toBe("<%=tasks.create_registered_dataset.output.upload_file_size_mb%>");
            const registerComplete = decision.then_tasks!.find((t) => t.task_reference_name === "register_job_complete")!;
            const downloadComplete = decision.else_tasks!.find((t) => t.input_params?.data?.download_url)!;
            expect(registerComplete.input_params.data.download_url).toBe(downloadComplete.input_params.data.download_url);
            expect(registerComplete.input_params.data.download_url).not.toContain("osw_compression");
            expect(workflow.validateInput({
                ...Object.fromEntries(Object.keys(workflow.workflow_input).map((key) => [key, ""])),
                register_dataset: "no",
            })).toBe(true);
        }

        const upload = oc.getWorkflowByName("osw_upload_v2")!;
        expect(upload.tasks.every((t) => t.type === "Event" || t.type === "Utility")).toBe(true);
        expect(upload.tasks[upload.tasks.length - 1].task_reference_name).toBe("osm_upload_job_update_db");
    });

    it("should format road-tag OSM from the updated target dataset", () => {
        const oc = new OrchestratorWorkflowConfig(orchestratorConfig as any);
        const workflow = oc.getWorkflowByName("osw_dataset_road_tag")!;
        const formatting = workflow.tasks.find((t) => t.task_reference_name === "osw_road_tag_osm_formatting")!;
        const download = workflow.tasks.find((t) => t.task_reference_name === "update_osm_download_url_db_road_tag")!;
        const workflow_input = {
            user_id: "u1",
            tdei_dataset_id: "target-dataset",
            source_dataset_id: "source-dataset",
        };

        const request = OrchestratorUtility.map_props(formatting.input_params, { workflow_input });
        expect(request.service).toBe("osw_osm_query");
        expect(request.parameters).toEqual({ tdei_dataset_id: "target-dataset" });

        const updated = OrchestratorUtility.map_props(download.input_params, {
            workflow_input,
            tasks: { osm_compression_road_tag: { output: { output_path: "https://example.com/target.osm.zip" } } },
        });
        expect(updated.where).toEqual({ tdei_dataset_id: "target-dataset" });
        expect(updated.data.dataset_osm_download_url).toBe("https://example.com/target.osm.zip");
    });
});

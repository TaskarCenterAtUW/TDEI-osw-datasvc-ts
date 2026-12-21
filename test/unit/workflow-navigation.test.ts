import orchestratorConfig from "../../src/tdei-orchestrator-config_v2.json";
import { OrchestratorWorkflowConfig, WorkflowConfig } from "../../src/orchestrator_v2/workflow/workflow-config-model";
import {
    contextForTask,
    countWorkflowTasks,
    findTask,
    getNextTask,
} from "../../src/orchestrator_v2/workflow/workflow-navigation";
import { WorkflowContext } from "../../src/orchestrator_v2/workflow/workflow-context.model";

describe("workflow navigation", () => {
    const oc = new OrchestratorWorkflowConfig(orchestratorConfig as any);
    const lookup = (name: string) => oc.getWorkflowByName(name);
    const union = oc.getWorkflowByName("osw_union_dataset") as WorkflowConfig;

    it("counts download-only and register union paths", () => {
        expect(countWorkflowTasks(union, { register_dataset: "no" }, lookup)).toBe(4);
        expect(countWorkflowTasks(union, { register_dataset: "yes" }, lookup)).toBe(16);
        const upload = oc.getWorkflowByName("osw_upload_v2") as WorkflowConfig;
        expect(countWorkflowTasks(upload, {}, lookup)).toBe(upload.tasks.length);
    });

    it("walks the download-only else branch and the register then branch", () => {
        const downloadContext = { workflow_input: { register_dataset: "no" }, tasks: {} } as WorkflowContext;
        const unionTask = findTask(union, "osw_union", lookup)!;
        expect(getNextTask(union, unionTask, downloadContext, lookup)?.task_reference_name).toBe("register_or_download");

        const decision = findTask(union, "register_or_download", lookup)!;
        expect(getNextTask(union, decision, downloadContext, lookup)).toBeUndefined();

        const elseFirst = decision.else_tasks![0];
        expect(getNextTask(union, elseFirst, downloadContext, lookup)?.task_reference_name).toBe("osm_union_join_job_db");

        const registerContext = { workflow_input: { register_dataset: "yes" }, tasks: {} } as WorkflowContext;
        const thenFirst = decision.then_tasks![0];
        expect(getNextTask(union, thenFirst, registerContext, lookup)?.task_reference_name).toBe("create_registered_dataset");
        const ingest = findTask(union, "ingest_registered_dataset", lookup)!;
        expect(getNextTask(union, ingest, registerContext, lookup)?.task_reference_name).toBe("register_job_complete");
    });

    it("finds ingest tasks and resumes after the last child task", () => {
        const registerContext = {
            workflow_input: { register_dataset: "yes", tdei_dataset_id: "source-id" },
            tasks: {
                ingest_registered_dataset: {
                    input: {
                        tdei_dataset_id: "registered-id",
                        dataset_url: "https://blob/out.zip",
                        upload_file_size_mb: 0.05,
                    },
                },
            },
        } as unknown as WorkflowContext;

        const validation = findTask(union, "osw_validation", lookup)!;
        expect(validation.task_reference_name).toBe("osw_validation");
        expect(getNextTask(union, validation, registerContext, lookup)?.task_reference_name).toBe("get_blob_folder_path_wo_ext");

        const lastChild = findTask(union, "osw_pre_release_db", lookup)!;
        expect(getNextTask(union, lastChild, registerContext, lookup)).toBeUndefined();

        const mapped = contextForTask(union, validation, registerContext, lookup);
        expect(mapped.workflow_input.tdei_dataset_id).toBe("registered-id");
        expect(mapped.workflow_input.dataset_url).toBe("https://blob/out.zip");
        expect(mapped.workflow_input.upload_file_size_mb).toBe(0.05);
    });
});

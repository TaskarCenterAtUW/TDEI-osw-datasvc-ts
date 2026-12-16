import { QueueMessage } from "nodets-ms-core/lib/core/queue";
import dbClient from "../../src/database/data-source";
import { WorkflowDetailsEntity } from "../../src/database/entity/workflow-details-entity";
import {
    jobProgressFromRow,
    parseProgressMessageType,
    parseTaskProgress,
    recordTaskProgress,
    TaskProgress
} from "../../src/orchestrator_v2/task/task-progress";
import { WorkflowConfig } from "../../src/orchestrator_v2/workflow/workflow-config-model";
import { WorkflowContext } from "../../src/orchestrator_v2/workflow/workflow-context.model";
// The samples in README.md ("Reporting a task's progress").
import sampleMessage from "../fixtures/quality-report-progress-message.json";
import sampleContext from "../fixtures/quality-report-workflow-context.json";

// A quality report's running progress, relayed by its Function app (AZDO 4711).
const data = (overrides: any = {}) => ({
    jobId: "42",
    observed_at: "2026-12-07T10:00:00.000Z",
    progress: {
        total_steps: 15,
        completed_steps: 6,
        current_step: { number: 7, label: "Generate walksheds", detail: "1,240 of 4,000 walkshed requests (31%)", percent_done: 31 },
        ...overrides
    }
});

const taskConfig = (name: string, type: string) =>
    ({ name, task_reference_name: name, description: name, type, input_params: {}, output_params: {} });
const workflow = new WorkflowConfig({
    name: "osw_quality_report",
    tasks: [taskConfig("osw_quality_report", "Event"), taskConfig("update_quality_report_job_db", "Utility")]
});

const message = (messageData: any, messageType = "osw_quality_report|osw_quality_report|progress") =>
    QueueMessage.from({ messageId: "exec-1", messageType, data: messageData });

const stored: TaskProgress = {
    task: "osw_quality_report",
    total_steps: 15,
    completed_steps: 6,
    current_step: "Generate walksheds",
    current_step_detail: "1,240 of 4,000 walkshed requests (31%)",
    current_step_percent_done: 31,
    observed_at: "2026-12-07T10:00:00.000Z"
};

describe("Task progress", () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe("parseProgressMessageType", () => {
        it("names the workflow and task of a progress message", () => {
            expect(parseProgressMessageType("osw_quality_report|osw_quality_report|progress"))
                .toEqual({ workflow: "osw_quality_report", task: "osw_quality_report" });
        });

        it("is null for a task's result and anything else", () => {
            for (const type of ["osw_quality_report|osw_quality_report", "a|b|done", "|b|progress", "a||progress", "", undefined]) {
                expect(parseProgressMessageType(type)).toBeNull();
            }
        });
    });

    describe("parseTaskProgress", () => {
        it("reads the progress and the time it was observed", () => {
            expect(parseTaskProgress("osw_quality_report", data())).toEqual(stored);
        });

        it("keeps a step with no detail or percent", () => {
            const progress = parseTaskProgress("t", data({ current_step: { label: "Download dataset", detail: null, percent_done: null } }));
            expect(progress?.current_step_detail).toBeNull();
            expect(progress?.current_step_percent_done).toBeNull();
        });

        it("cuts long text and holds the percent to 0-100", () => {
            const progress = parseTaskProgress("t", data({ current_step: { label: "x".repeat(1000), detail: "y".repeat(1000), percent_done: 250 } }));
            expect(progress?.current_step.length).toBe(300);
            expect(progress?.current_step_detail?.length).toBe(300);
            expect(progress?.current_step_percent_done).toBe(100);
        });

        it("refuses progress it can't show", () => {
            const bad = [
                undefined,
                {},
                { ...data(), observed_at: "not a time" },
                { ...data(), observed_at: undefined },
                data({ total_steps: 0 }),
                data({ total_steps: 15.5 }),
                data({ completed_steps: 16 }),
                data({ completed_steps: -1 }),
                data({ current_step: { label: "" } }),
                data({ current_step: null })
            ];
            for (const value of bad) {
                expect(parseTaskProgress("t", value)).toBeNull();
            }
        });
    });

    describe("recordTaskProgress", () => {
        it("stores progress for a running Event task", async () => {
            const save = jest.spyOn(WorkflowDetailsEntity, "saveTaskProgress").mockResolvedValue(true);
            await expect(recordTaskProgress(workflow, "osw_quality_report", message(data()))).resolves.toBe(true);
            expect(save).toHaveBeenCalledWith("exec-1", stored);
        });

        it("stores nothing for an unknown workflow or task, a non-Event task, or bad progress", async () => {
            const save = jest.spyOn(WorkflowDetailsEntity, "saveTaskProgress").mockResolvedValue(true);
            await expect(recordTaskProgress(undefined, "osw_quality_report", message(data()))).resolves.toBe(false);
            await expect(recordTaskProgress(workflow, "no_such_task", message(data()))).resolves.toBe(false);
            await expect(recordTaskProgress(workflow, "update_quality_report_job_db", message(data()))).resolves.toBe(false);
            await expect(recordTaskProgress(workflow, "osw_quality_report", message({ jobId: "42" }))).resolves.toBe(false);
            expect(save).not.toHaveBeenCalled();
        });

        it("reports progress the database didn't apply as not stored", async () => {
            jest.spyOn(WorkflowDetailsEntity, "saveTaskProgress").mockResolvedValue(false);
            await expect(recordTaskProgress(workflow, "osw_quality_report", message(data()))).resolves.toBe(false);
        });
    });

    describe("WorkflowDetailsEntity.saveTaskProgress", () => {
        it("updates only task_progress and last_updated_at, only for the running task and newer progress", async () => {
            const query = jest.spyOn(dbClient, "query").mockResolvedValue({ rowCount: 1, rows: [] } as any);

            await expect(WorkflowDetailsEntity.saveTaskProgress("exec-1", stored)).resolves.toBe(true);

            const { text, values } = query.mock.calls[0][0] as any;
            expect(text).toContain("jsonb_set(workflow_context::jsonb, '{task_progress}', $2::jsonb)");
            expect(text).toContain("'{last_updated_at}'");
            expect(text).toContain("workflow_context->>'status' = $4");
            expect(text).toContain("workflow_context->>'current_task' = $5");
            expect(text).toContain("workflow_context->>'current_task_status' = $4");
            expect(text).toContain("(workflow_context->'task_progress'->>'observed_at')::timestamptz < $6::timestamptz");
            expect(text).not.toMatch(/SET workflow_context = \$/);
            expect(values[0]).toBe("exec-1");
            expect(JSON.parse(values[1])).toEqual(stored);
            expect(values[3]).toBe("RUNNING");
            expect(values[4]).toBe("osw_quality_report");
            expect(values[5]).toBe(stored.observed_at);
        });

        it("returns false when no row matched (job finished, or newer progress stored)", async () => {
            jest.spyOn(dbClient, "query").mockResolvedValue({ rowCount: 0, rows: [] } as any);
            await expect(WorkflowDetailsEntity.saveTaskProgress("exec-1", stored)).resolves.toBe(false);
        });
    });

    describe("jobProgressFromRow", () => {
        const row = (overrides: any = {}) => ({
            total_workflow_tasks: 2,
            current_task_description: "Request quality report generation",
            tasks_track_number: 1,
            current_task: "osw_quality_report",
            current_task_status: "RUNNING",
            last_updated_at: "2026-12-07T10:00:05.000Z",
            task_progress: stored,
            ...overrides
        });

        it("shows the task's own progress while that task is running", () => {
            expect(jobProgressFromRow(row())).toEqual({
                total_stages: 15,
                current_stage: "Generate walksheds: 1,240 of 4,000 walkshed requests (31%)",
                completed_stages: 6,
                current_state: "RUNNING",
                current_stage_percent_done: 31,
                last_updated_at: "2026-12-07T10:00:05.000Z"
            });
        });

        it("shows just the step's name when it has no detail", () => {
            const progress = jobProgressFromRow(row({ task_progress: { ...stored, current_step_detail: null, current_step_percent_done: null } }));
            expect(progress.current_stage).toBe("Generate walksheds");
            expect(progress.current_stage_percent_done).toBe(0);
        });

        it("shows the step the task stopped at once it has failed or been abandoned", () => {
            for (const status of ["FAILED", "ABANDONED"]) {
                expect(jobProgressFromRow(row({ current_task_status: status }))).toEqual({
                    total_stages: 15,
                    current_stage: "Generate walksheds: 1,240 of 4,000 walkshed requests (31%)",
                    completed_stages: 6,
                    current_state: status,
                    current_stage_percent_done: 31,
                    last_updated_at: "2026-12-07T10:00:05.000Z"
                });
            }
        });

        it("shows every step completed once the task has completed, through the workflow's later tasks", () => {
            // The orchestrator marks the task completed, then makes the next task current.
            expect(jobProgressFromRow(row({ current_task_status: "COMPLETED" }))).toEqual({
                total_stages: 15,
                current_stage: "Request quality report generation",
                completed_stages: 15,
                current_state: "COMPLETED",
                current_stage_percent_done: 0,
                last_updated_at: "2026-12-07T10:00:05.000Z"
            });
            for (const status of ["RUNNING", "COMPLETED", "FAILED"]) {
                expect(jobProgressFromRow(row({
                    current_task: "update_quality_report_job_db",
                    current_task_description: "Persist PDF download URL and response to job",
                    current_task_status: status,
                    tasks_track_number: 2
                }))).toEqual({
                    total_stages: 15,
                    current_stage: "Persist PDF download URL and response to job",
                    completed_stages: 15,
                    current_state: status,
                    current_stage_percent_done: 0,
                    last_updated_at: "2026-12-07T10:00:05.000Z"
                });
            }
        });

        it("shows the workflow's stages when no task reported progress", () => {
            const expected = (state: string, completed: number, stage: string) => ({
                total_stages: 2,
                current_stage: stage,
                completed_stages: completed,
                current_state: state,
                current_stage_percent_done: 0,
                last_updated_at: "2026-12-07T10:00:05.000Z"
            });
            expect(jobProgressFromRow(row({ task_progress: null })))
                .toEqual(expected("RUNNING", 1, "Request quality report generation"));
            expect(jobProgressFromRow(row({ task_progress: undefined, current_task_status: "FAILED" })))
                .toEqual(expected("FAILED", 1, "Request quality report generation"));
            expect(jobProgressFromRow(row({
                task_progress: null,
                current_task: "update_quality_report_job_db",
                current_task_description: "Persist PDF download URL and response to job",
                current_task_status: "COMPLETED",
                tasks_track_number: 2
            }))).toEqual(expected("COMPLETED", 2, "Persist PDF download URL and response to job"));
        });
    });

    // README.md's samples: a quality report's progress message, and its job's workflow_context
    // once the message is stored.
    describe("the README samples", () => {
        const context: any = sampleContext;

        it("store the message's progress once per workflow, at the context's root, naming its task", async () => {
            const save = jest.spyOn(WorkflowDetailsEntity, "saveTaskProgress").mockResolvedValue(true);
            await expect(recordTaskProgress(workflow, "osw_quality_report", QueueMessage.from(sampleMessage))).resolves.toBe(true);
            expect(save).toHaveBeenCalledWith(context.execution_id, context.task_progress);
        });

        it("show the stored progress on the jobs list in place of the workflow's stages", () => {
            // The jobs query's columns: generated from the context's root fields, plus task_progress.
            const row = {
                total_workflow_tasks: context.total_workflow_tasks,
                current_task_description: context.current_task_description,
                tasks_track_number: context.tasks_track_number,
                current_task: context.current_task,
                current_task_status: context.current_task_status,
                last_updated_at: context.last_updated_at,
                task_progress: context.task_progress
            };
            expect(jobProgressFromRow(row)).toEqual({
                total_stages: 15,
                current_stage: "Generate walksheds: 1,240 of 4,000 walkshed requests (31%)",
                completed_stages: 6,
                current_state: "RUNNING",
                current_stage_percent_done: 31,
                last_updated_at: "2026-12-08T20:41:16.000Z"
            });
        });

        it("keep the progress, and everything else, when the orchestrator next saves the context", () => {
            // getWorkflowContext loads it with WorkflowContext.from, which keeps only declared
            // properties, and saveWorkflowContext writes the whole context back (on the task's
            // result), so the jobs list can go on showing the task's steps after it ends.
            expect(JSON.parse(JSON.stringify(WorkflowContext.from(context)))).toEqual(context);
        });

        it("save a context with no progress as null", () => {
            const withoutProgress = { ...context };
            delete withoutProgress.task_progress;
            expect(JSON.parse(JSON.stringify(WorkflowContext.from(withoutProgress))))
                .toEqual({ ...withoutProgress, task_progress: null });
        });
    });
});

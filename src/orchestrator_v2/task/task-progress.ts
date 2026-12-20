import { QueueMessage } from "nodets-ms-core/lib/core/queue";
import { WorkflowDetailsEntity } from "../../database/entity/workflow-details-entity";
import { TaskConfig, WorkflowConfig } from "../workflow/workflow-config-model";
import { WorkflowStatus } from "../workflow/workflow-context.model";
import { findTask } from "../workflow/workflow-navigation";

/**
 * A running Event task's progress, reported by the service doing the work before it sends the
 * task's result (AZDO 4711: the quality report's pipeline steps, e.g. "7 of 15, Generate
 * walksheds: 1,240 of 4,000 walkshed requests").
 *
 * The service sends it on the task's response topic with messageType
 * "<workflow>|<task>|progress" and data
 * `{ observed_at, progress: { total_steps, completed_steps, current_step: { label, detail, percent_done } } }`.
 * handleMessage acts only on two-part types otherwise, so an orchestrator without this code
 * ignores these messages. Progress never completes or fails the task: it is kept in
 * workflow_context.task_progress, and from then on the jobs list counts the job in the task's
 * steps in place of the workflow's own tasks (jobProgressFromRow).
 */
export const PROGRESS_MESSAGE_SUFFIX = "progress";

const MAX_TEXT_LENGTH = 300;

export interface TaskProgress {
    /** The task (its config name) the progress belongs to. */
    task: string;
    total_steps: number;
    completed_steps: number;
    current_step: string;
    current_step_detail: string | null;
    current_step_percent_done: number | null;
    /** When the sender read the progress. A message observed before the stored one is ignored. */
    observed_at: string;
}

/** The jobs list's progress for a job (JobDTO.progress). */
export interface JobProgress {
    total_stages: number;
    current_stage: string;
    completed_stages: number;
    current_state: string;
    current_stage_percent_done: number;
    last_updated_at: string;
}

/**
 * The workflow and task a "<workflow>|<task>|progress" message type names, or null when it isn't
 * one.
 */
export function parseProgressMessageType(messageType: string | undefined | null): { workflow: string, task: string } | null {
    const parts = (messageType ?? "").split("|");
    if (parts.length != 3 || parts[2] != PROGRESS_MESSAGE_SUFFIX || !parts[0] || !parts[1]) {
        return null;
    }
    return { workflow: parts[0], task: parts[1] };
}

/**
 * The progress in a progress message's data, checked and trimmed, or null when it doesn't hold
 * usable progress. Text is cut to MAX_TEXT_LENGTH and counts must be whole numbers with
 * completed_steps between 0 and total_steps.
 */
export function parseTaskProgress(task: string, data: any): TaskProgress | null {
    const progress = data?.progress;
    const step = progress?.current_step;
    const observedAt = new Date(data?.observed_at);
    if (!progress || !step || typeof data?.observed_at !== "string" || Number.isNaN(observedAt.getTime())) {
        return null;
    }
    const total = progress.total_steps;
    const completed = progress.completed_steps;
    if (!Number.isInteger(total) || !Number.isInteger(completed) || total < 1 || completed < 0 || completed > total) {
        return null;
    }
    if (typeof step.label !== "string" || !step.label.trim()) {
        return null;
    }
    const detail = typeof step.detail === "string" && step.detail.trim() ? step.detail.slice(0, MAX_TEXT_LENGTH) : null;
    const percent = Number.isFinite(step.percent_done) ? Math.min(100, Math.max(0, Math.floor(step.percent_done))) : null;
    return {
        task,
        total_steps: total,
        completed_steps: completed,
        current_step: step.label.slice(0, MAX_TEXT_LENGTH),
        current_step_detail: detail,
        current_step_percent_done: percent,
        observed_at: observedAt.toISOString(),
    };
}

/**
 * Records a progress message for an Event task. Returns true when it was stored; false when the
 * message is malformed, isn't for an Event task, or the task is no longer running or already has
 * newer progress (see WorkflowDetailsEntity.saveTaskProgress). It never completes or fails the
 * task, and the caller must not treat false as an error in the workflow.
 */
export async function recordTaskProgress(workflow: WorkflowConfig | undefined, taskName: string, message: QueueMessage, getWorkflow?: (name: string) => WorkflowConfig | undefined): Promise<boolean> {
    const task: TaskConfig | undefined = findTask(workflow, taskName, getWorkflow);
    if (!task || task.type != "Event") {
        console.error("Progress for an unknown or non-Event task", message.messageType);
        return false;
    }
    const progress = parseTaskProgress(task.name, message.data);
    if (!progress) {
        console.error("Progress message without usable progress", message.messageType, message.messageId);
        return false;
    }
    const saved = await WorkflowDetailsEntity.saveTaskProgress(message.messageId as string, progress);
    if (!saved) {
        console.log(`Progress not applied (task no longer running, or newer progress stored), execution_id : ${message.messageId}`);
    }
    return saved;
}

/**
 * A job's progress for the jobs list, from its workflow_details row.
 *
 * With progress from an Event task (task_progress), the job is counted in that task's steps
 * rather than the workflow's own tasks, from the first progress message to the end:
 * - while that task is running: its latest progress;
 * - once it has failed or been abandoned: the step it stopped at, with the completed steps it
 *   reported (the orchestrator leaves the failed task as current_task);
 * - once it has completed, and on through the workflow's later tasks: every step completed,
 *   with the workflow's current task as the stage. A later task is current only after the task
 *   that reported progress completed, as progress is stored only while that task is running.
 * Without task_progress, the workflow's own tasks.
 */
export function jobProgressFromRow(row: any): JobProgress {
    const taskProgress: TaskProgress | null = row['task_progress'] ?? null;
    const status = row['current_task_status'];
    if (taskProgress) {
        const stillCurrent = row['current_task'] == taskProgress.task;
        if (stillCurrent && status != WorkflowStatus.COMPLETED) {
            return {
                total_stages: taskProgress.total_steps,
                current_stage: taskProgress.current_step_detail
                    ? `${taskProgress.current_step}: ${taskProgress.current_step_detail}`
                    : taskProgress.current_step,
                completed_stages: taskProgress.completed_steps,
                current_state: status,
                current_stage_percent_done: taskProgress.current_step_percent_done ?? 0,
                last_updated_at: row['last_updated_at']
            };
        }
        return {
            total_stages: taskProgress.total_steps,
            current_stage: row['current_task_description'],
            completed_stages: taskProgress.total_steps,
            current_state: status,
            current_stage_percent_done: 0,
            last_updated_at: row['last_updated_at']
        };
    }
    return {
        total_stages: row['total_workflow_tasks'],
        current_stage: row['current_task_description'],
        completed_stages: row['tasks_track_number'],
        current_state: status,
        current_stage_percent_done: 0,
        last_updated_at: row['last_updated_at']
    };
}

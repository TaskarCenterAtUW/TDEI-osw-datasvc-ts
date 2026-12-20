import _ from "lodash";
import { TaskConfig, WorkflowConfig } from "./workflow-config-model";
import { WorkflowContext } from "./workflow-context.model";

export type WorkflowLookup = (name: string) => WorkflowConfig | undefined;

interface TaskCursor {
    list: TaskConfig[];
    index: number;
    owner?: TaskConfig;
}

const sameName = (left: string | undefined, right: string | undefined): boolean =>
    (left ?? "").toLowerCase() === (right ?? "").toLowerCase();

/**
 * Walks a task list, including Decision branches and SubWorkflow children.
 */
export function walkTasks(tasks: TaskConfig[] | undefined, visit: (task: TaskConfig) => void, getWorkflow?: WorkflowLookup): void {
    for (const task of tasks ?? []) {
        visit(task);
        if (task.type === "Decision") {
            walkTasks(task.then_tasks, visit, getWorkflow);
            walkTasks(task.else_tasks, visit, getWorkflow);
        }
        if (task.type === "SubWorkflow" && task.workflow_name && getWorkflow) {
            walkTasks(getWorkflow(task.workflow_name)?.tasks, visit, getWorkflow);
        }
    }
}

export function collectEventTopics(workflow: WorkflowConfig, getWorkflow?: WorkflowLookup): string[] {
    const topics: string[] = [];
    walkTasks(workflow.tasks, (task) => {
        if (task.type === "Event" && task.topic) {
            topics.push(task.topic);
        }
    }, getWorkflow);
    return topics;
}

/**
 * Finds a task on the running workflow, including Decision branches and
 * SubWorkflow children. Event replies keep using the parent workflow name.
 */
export function findTask(workflow: WorkflowConfig | undefined, taskName: string, getWorkflow?: WorkflowLookup): TaskConfig | undefined {
    if (!workflow) {
        return undefined;
    }
    let found: TaskConfig | undefined;
    const remember = (task: TaskConfig) => {
        if (!found && sameName(task.task_reference_name, taskName)) {
            found = task;
        }
    };
    walkTasks(workflow.tasks, remember, getWorkflow);
    walkTasks(workflow.exception_task, remember, getWorkflow);
    return found;
}

export function findSubWorkflowForTask(workflow: WorkflowConfig, taskName: string, getWorkflow: WorkflowLookup): TaskConfig | undefined {
    let found: TaskConfig | undefined;
    walkTasks(workflow.tasks, (task) => {
        if (found || task.type !== "SubWorkflow" || !task.workflow_name) {
            return;
        }
        if (findTask(getWorkflow(task.workflow_name), taskName, getWorkflow)) {
            found = task;
        }
    }, getWorkflow);
    return found;
}

/**
 * Child templates read workflow_input.dataset_url and similar keys from the
 * SubWorkflow task input. Parent keys stay in place so bbox and self-merge
 * still see the source tdei_dataset_id after ingest.
 */
export function contextForTask(workflow: WorkflowConfig, task: TaskConfig, workflow_context: WorkflowContext, getWorkflow: WorkflowLookup): WorkflowContext {
    const subWorkflow = findSubWorkflowForTask(workflow, task.task_reference_name, getWorkflow);
    if (!subWorkflow) {
        return workflow_context;
    }
    return {
        ...workflow_context,
        workflow_input: {
            ...workflow_context.workflow_input,
            ...(workflow_context.tasks?.[subWorkflow.name]?.input ?? {}),
        },
    } as WorkflowContext;
}

export function resolveDecision(task: TaskConfig, workflow_context: WorkflowContext): { taken: "then" | "else"; tasks: TaskConfig[] } {
    let rendered = "";
    try {
        rendered = task.condition ? String(_.template(task.condition)(workflow_context) ?? "") : "";
    } catch {
        rendered = "";
    }
    const expected = task.equals ?? "yes";
    const taken = String(rendered).toLowerCase() === String(expected).toLowerCase() ? "then" : "else";
    return {
        taken,
        tasks: taken === "then" ? (task.then_tasks ?? []) : (task.else_tasks ?? []),
    };
}

/**
 * Counts the tasks on the path this input will take, including Decision and
 * SubWorkflow tasks. Flat workflows stay at tasks.length.
 */
export function countWorkflowTasks(workflow: WorkflowConfig, workflow_input: any, getWorkflow: WorkflowLookup): number {
    const context = { workflow_input, tasks: {} } as WorkflowContext;
    const countList = (tasks: TaskConfig[] | undefined): number => {
        let total = 0;
        for (const task of tasks ?? []) {
            total += 1;
            if (task.type === "Decision") {
                total += countList(resolveDecision(task, context).tasks);
            }
            if (task.type === "SubWorkflow" && task.workflow_name) {
                total += countList(getWorkflow(task.workflow_name)?.tasks);
            }
        }
        return total;
    };
    return countList(workflow.tasks);
}

function findCursor(tasks: TaskConfig[] | undefined, taskName: string, workflow_context: WorkflowContext, getWorkflow: WorkflowLookup, owner?: TaskConfig): TaskCursor | undefined {
    for (let index = 0; index < (tasks ?? []).length; index++) {
        const task = tasks![index];
        if (sameName(task.task_reference_name, taskName)) {
            return { list: tasks!, index, owner };
        }
        if (task.type === "Decision") {
            const nested = findCursor(resolveDecision(task, workflow_context).tasks, taskName, workflow_context, getWorkflow, task);
            if (nested) {
                return nested;
            }
        }
        if (task.type === "SubWorkflow" && task.workflow_name) {
            const nested = findCursor(getWorkflow(task.workflow_name)?.tasks, taskName, workflow_context, getWorkflow, task);
            if (nested) {
                return nested;
            }
        }
    }
    return undefined;
}

/**
 * Next task after the one that just finished. The last task in a Decision
 * branch continues after that Decision. The last SubWorkflow child returns
 * undefined so the caller can complete the SubWorkflow and continue the parent.
 */
export function getNextTask(workflow: WorkflowConfig, task: TaskConfig, workflow_context: WorkflowContext, getWorkflow: WorkflowLookup): TaskConfig | undefined {
    const cursor = findCursor(workflow.tasks, task.task_reference_name, workflow_context, getWorkflow);
    if (!cursor) {
        return undefined;
    }
    const sibling = cursor.list[cursor.index + 1];
    if (sibling) {
        return sibling;
    }
    if (cursor.owner?.type === "Decision") {
        return getNextTask(workflow, cursor.owner, workflow_context, getWorkflow);
    }
    return undefined;
}

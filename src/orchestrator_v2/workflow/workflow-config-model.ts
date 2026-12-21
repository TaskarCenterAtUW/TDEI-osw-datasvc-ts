import _ from "lodash";

export class OrchestratorWorkflowConfig {

    constructor(config: Partial<OrchestratorWorkflowConfig>) {
        Object.assign(this, config);
        if (config.workflows)
            this.workflows = config.workflows.map((x: any) => new WorkflowConfig(x));
        // Ensure dlq_subscriptions from raw JSON are bound correctly
        const anyConfig = config as any;
        if (anyConfig && Array.isArray(anyConfig.dlq_subscriptions)) {
            this.dlq_subscriptions = anyConfig.dlq_subscriptions;
        }
    }

    workflows: WorkflowConfig[] = [];
    subscriptions: Subscription[] = [];
    /** Request topics and their subscription names to subscribe to for DLQ handling. */
    dlq_subscriptions: DlqSubscription[] = [];

    getWorkflowByName(name: string): WorkflowConfig | undefined {
        const wokflow = this.workflows.find(x => x.name == name);
        if (!wokflow) {
            console.error("getWorkflowByIdentifier : workflow not found ", name);
            return undefined;
        }
        return wokflow;
    }
}

export class WorkflowConfig {
    name!: string;
    description!: string;
    workflow_input!: any;
    tasks: TaskConfig[] = new Array<TaskConfig>();
    exception_task: TaskConfig[] = new Array<TaskConfig>();

    constructor(config: Partial<WorkflowConfig>) {
        Object.assign(this, config);
    }

    validateInput(input: any): boolean {
        let valid = true;
        const input_keys = Object.keys(input);
        Object.keys(this.workflow_input).forEach(key => {
            if (!input_keys.includes(key)) {
                console.error(`Unresolved input parameter for workflow : ${this.name}, param : ${key} `);
                valid = false;
            }
        });
        return valid;
    }
}

export interface TaskConfig {
    name: string
    task_reference_name: string
    description: string
    type: string
    topic?: string
    input_params: any;
    output_params: any;
    function?: string
    message_application_properties?: Record<string, string>;
    /** Decision: template evaluated against the workflow context. */
    condition?: string;
    /** Decision: run then_tasks when the condition equals this value. */
    equals?: string;
    then_tasks?: TaskConfig[];
    else_tasks?: TaskConfig[];
    /** SubWorkflow: name of the workflow whose tasks run inside the parent execution. */
    workflow_name?: string;
}

export interface Subscription {
    description: string;
    topic: string;
    subscription: string;
}

/** Config entry for subscribing to dead-letter queues for request topics. */
export interface DlqSubscription {
    description?: string;
    topic: string;
    /** Subscription names under this topic; each will be subscribed as <name>/$deadletterqueue */
    subscription: string[];
}


import { Core } from "nodets-ms-core";
import { Topic } from "nodets-ms-core/lib/core/queue/topic";
import { QueueMessage } from "nodets-ms-core/lib/core/queue";
import { EventEmitter } from 'events';
import { OrchestratorWorkflowConfig, TaskConfig, WorkflowConfig } from "./workflow/workflow-config-model";
import _ from 'lodash';
import { Task, WorkflowContext, WorkflowStatus } from "./workflow/workflow-context.model";
import { WorkflowDetailsEntity } from "../database/entity/workflow-details-entity";
import { OrchestratorUtility } from "./orchestrator-utility";
import { parseProgressMessageType, recordTaskProgress } from "./task/task-progress";
import {
    collectEventTopics,
    countWorkflowTasks,
    findSubWorkflowForTask,
    findTask,
    getNextTask as getNextWorkflowTask,
    resolveDecision,
} from "./workflow/workflow-navigation";

export type ApplicationProperties = Record<string, number | boolean | string | Date | null>;

export interface IOrchestratorService_v2 {
    startWorkflow(job_id: string, workflowName: string, workflow_input: any, user_id: string): Promise<void>;
    executeNextTask(workflow: WorkflowConfig, task: TaskConfig, workflow_context: any): Promise<void>;
    publishMessage(topic: string, message: QueueMessage, applicationProperties?: ApplicationProperties): Promise<void>;
    executeExceptionTasks(workflow: WorkflowConfig, workflow_context: WorkflowContext): Promise<void>;
    executeNextExceptionTask(workflow: WorkflowConfig, task: TaskConfig, workflow_context: WorkflowContext): Promise<void>;
    getWorkflowByName(name: string): WorkflowConfig | undefined;
}

export class OrchestratorService_v2 implements IOrchestratorService_v2 {
    private topicCollection = new Map<string, Topic>();
    private subscriberTopicCollection = new Map<string, Topic>();
    private orchestratorConfigContext: OrchestratorWorkflowConfig = new OrchestratorWorkflowConfig({});
    private workflowEvent = new EventEmitter();
    private default_request_handler_subscription = "request-handler"; // Default subscription for all request handlers
    // Track DLQ subscriptions we've already registered to avoid duplicate receivers
    private registeredDlqSubscriptions = new Set<string>();

    constructor(orchestratorConfig: any, workflows: any) {
        console.log("Initializing TDEI Orchestrator service v2");
        this.orchestratorConfigContext = new OrchestratorWorkflowConfig(orchestratorConfig);
        this.initialize(workflows);
    }

    /**
     * Get workflow by identifier
     * @param name 
     * @returns 
     */
    getWorkflowByName(name: string): WorkflowConfig | undefined {
        return this.orchestratorConfigContext.getWorkflowByName(name);
    }

    private lookupWorkflow = (name: string): WorkflowConfig | undefined => this.getWorkflowByName(name);

    /**
     * Initializes the orchestrator
     */
    initialize(workflows: any): void {
        this.registerWorkflows(workflows);
        this.initializeOrchestrator();
    }

    /**
     * Registers the workflows
     * @param workflows 
     */
    registerWorkflows(workflows: any): void {
        //Register all handlers and workflow
        console.log("Registering the orchestration v2 workflow handlers");
        const uniqueArray = [...new Set(workflows)];
        uniqueArray.forEach((x: any) => {
            const handler = new x(this.workflowEvent, this);
        });
    }

    /**
     * Method to to get the topic instance by name
     * @param topicName 
     * @returns 
     */
    private getTopicInstance(topicName: string) {
        let topic = this.topicCollection.get(topicName);
        if (!topic) {
            topic = Core.getTopic(topicName);
            this.topicCollection.set(topicName, topic);
        }
        return topic;
    }

    /**
     * Gets/creates a dedicated topic instance per (topic, subscription) receiver.
     * The underlying queue client keeps a single listener per Topic instance.
     */
    private getTopicSubscriberInstance(topicName: string, subscriptionName: string) {
        const key = `${topicName}:${subscriptionName}`;
        let topic = this.subscriberTopicCollection.get(key);
        if (!topic) {
            topic = Core.getTopic(topicName);
            this.subscriberTopicCollection.set(key, topic);
        }
        return topic;
    }

    /**
     * Initializes the workflows
     */
    private initializeOrchestrator() {
        const duplicateResult = this.verifyWorkflowTaskUnique(this.orchestratorConfigContext.workflows);
        if (duplicateResult.length > 0) {
            const error = duplicateResult.map((x: any) => x.workflow + " : " + x.task).join(",");
            console.error("Workflow task names are not unique");
            throw new Error("Workflow task names are not unique :" + error);
        }
        else {
            this.subscribe();
            // Also subscribe for DLQ
            this.subscribeToDLQ();
        }
    }

    /**
     * Verify the workflow task names are unique
     * @param workflow 
     * @returns 
     */
    private verifyWorkflowTaskUnique(workflow: WorkflowConfig[]) {
        const duplicates: any = [];
        workflow.forEach(workflow => {
            // Uniqueness is scoped to this workflow's own tasks, including Decision
            // branches. SubWorkflow children belong to the child workflow.
            const taskNames: string[] = [];
            const collectOwn = (tasks: TaskConfig[] | undefined) => {
                for (const task of tasks ?? []) {
                    taskNames.push(task.task_reference_name);
                    collectOwn(task.then_tasks);
                    collectOwn(task.else_tasks);
                }
            };
            collectOwn(workflow.tasks);
            collectOwn(workflow.exception_task);

            const uniqueTaskNames = _.uniq(taskNames);
            if (taskNames.length !== uniqueTaskNames.length) {
                uniqueTaskNames.forEach(uniqueName => {
                    const count = taskNames.filter(name => name === uniqueName).length;
                    if (count > 1) {
                        duplicates.push({ workflow: workflow.name, task: uniqueName });
                    }
                });
            }
        });

        return duplicates;
    }

    /**
     * Subscribe all
     */
    private subscribe() {
        console.log("Subscribing TDEI orchestrator v2 subscriptions");
        this.orchestratorConfigContext.subscriptions.forEach(subscription => {
            // Use a dedicated instance per topic+subscription to avoid listener collisions
            const subName = subscription.subscription as string;
            const topic = this.getTopicSubscriberInstance(subscription.topic as string, subName);
            topic.subscribe(subName,
                {
                    onReceive: this.handleMessage,
                    onError: this.handleFailedMessages
                });
        });
    }

    private subscribeToDLQ() {
        console.log("Subscribing TDEI orchestrator v2 DLQ subscriptions");
        const dlqSubs = this.orchestratorConfigContext.dlq_subscriptions;
        if (dlqSubs && dlqSubs.length > 0) {
            // Use dlq_subscriptions from config: for each (topic, subscription names) subscribe to each subscription's DLQ
            dlqSubs.forEach(entry => {
                const subNames = Array.isArray(entry.subscription) ? entry.subscription : [entry.subscription];
                subNames.forEach(subName => {
                    const dlqSubscription = String(subName) + "/$deadletterqueue";
                    const key = `${entry.topic}:${dlqSubscription}`;
                    if (this.registeredDlqSubscriptions.has(key)) {
                        return;
                    }
                    this.registeredDlqSubscriptions.add(key);
                    const topic = this.getTopicSubscriberInstance(entry.topic, dlqSubscription);
                    topic.subscribe(dlqSubscription, {
                        onReceive: this.handleDLQMessage,
                        onError: this.handleFailedMessages
                    });
                });
            });
        } else {
            // Fallback: discover request topics from workflow Event tasks and subscribe to default DLQ
            const all_request_topics: string[] = [];
            this.orchestratorConfigContext.workflows.forEach(workflow => {
                all_request_topics.push(...collectEventTopics(workflow, this.lookupWorkflow));
            });
            const unique_request_topics = [...new Set(all_request_topics)];
            unique_request_topics.forEach(topic_name => {
                const default_dlq_subscription = this.default_request_handler_subscription + "/$deadletterqueue";
                const topic = this.getTopicSubscriberInstance(topic_name, default_dlq_subscription);
                topic.subscribe(default_dlq_subscription, {
                    onReceive: this.handleDLQMessage,
                    onError: this.handleFailedMessages
                });
            });
        }
    }

    /**
     * Start the workflow
     * @param workflowName 
     * @param workflow_input 
     */
    public async startWorkflow(job_id: string, workflowName: string, workflow_input: any, user_id: string) {

        //New workflow
        const workflowConfig = this.orchestratorConfigContext.getWorkflowByName(workflowName);
        if (!workflowConfig) {
            console.error("Workflow not found", workflowName);
            throw new Error("Workflow not found");
        }
        if (!workflowConfig.validateInput(workflow_input)) {
            console.error("Invalid/Missing input for workflow", workflowName);
            throw new Error("Invalid/Missing input for workflow");
        }
        const workflowContext = WorkflowContext.from({
            workflow_input: workflow_input,
            total_workflow_tasks: countWorkflowTasks(workflowConfig, workflow_input, this.lookupWorkflow)
        });
        WorkflowContext.start(workflowContext);
        const workflow_db_details = WorkflowDetailsEntity.from({
            job_id: job_id,
            workflow_name: workflowName,
            workflow_context: workflowContext,
            status: WorkflowStatus.RUNNING,
            triggered_by: user_id
        });
        //Save the workflow
        await WorkflowDetailsEntity.saveWorkflow(workflow_db_details);
        workflowContext.execution_id = workflow_db_details.execution_id;
        await this.executeTask(workflowConfig, workflowConfig.tasks[0], workflowContext);
    }

    /**
     * Invokes the event
     * @param workflow 
     * @param message 
     */
    private async handleEventResponse(workflow: WorkflowConfig, task: TaskConfig, workflow_context: WorkflowContext, message: QueueMessage) {
        console.log(`Received event response for workflow : ${workflow.name}, task : ${task.name}, execution_id : ${workflow_context.execution_id}`);

        try {
            //Extract the output parameters
            const outputParams = task.output_params;

            const messageOutput: any = OrchestratorUtility.map_props(outputParams, message);
            if (messageOutput == null) {
                const message = `Unresolved input parameter for task : ${task.name}`;
                console.error(message);
                WorkflowContext.failed(workflow_context, message);
                Task.fail(workflow_context.tasks[task.name], message);
                WorkflowContext.updateCurrentTask(workflow_context, workflow_context.tasks[task.name]);
                await WorkflowDetailsEntity.saveWorkflowContext(workflow_context.execution_id, workflow_context);
                return;
            }

            workflow_context.tasks[task.name].output = messageOutput;

            if (messageOutput.success != null && messageOutput.success) {
                Task.completed(workflow_context.tasks[task.name]);
                WorkflowContext.updateCurrentTask(workflow_context, workflow_context.tasks[task.name]);
            }
            else {
                // abandoned use case to be written here.
                if (messageOutput.abandoned != null && messageOutput.abandoned) {
                    // abandoned message received
                    WorkflowContext.abandon(workflow_context, messageOutput.message);
                    Task.abandon(workflow_context.tasks[task.name], messageOutput.message);
                }
                else {
                    WorkflowContext.failed(workflow_context, messageOutput.message);
                    Task.fail(workflow_context.tasks[task.name], messageOutput.message);
                }
                WorkflowContext.updateCurrentTask(workflow_context, workflow_context.tasks[task.name]);
            }
            //Save the workflow context
            await WorkflowDetailsEntity.saveWorkflowContext(workflow_context.execution_id, workflow_context);

            if (messageOutput.success) {
                await this.executeNextTask(workflow, task, workflow_context);
            }
            else {
                console.error(`Task failed for : ${task.name} , workflow : ${workflow.name}, execution_id : ${workflow_context.execution_id}`)
                await this.executeExceptionTasks(workflow, workflow_context);
            }
        } catch (error) {
            const message = `Error while handling event task : ${task.name}`;
            console.error(message, error);
            WorkflowContext.failed(workflow_context, message);
            Task.fail(workflow_context.tasks[task.name], message);
            WorkflowContext.updateCurrentTask(workflow_context, workflow_context.tasks[task.name]);
            await WorkflowDetailsEntity.saveWorkflowContext(workflow_context.execution_id, workflow_context);
            await this.executeExceptionTasks(workflow, workflow_context);
        }
    }

    /**
     * Get the next task in the workflow
     * @param workflow 
     * @param task 
     * @returns 
     */
    private getNextTask(workflow: WorkflowConfig, task: TaskConfig, workflow_context: WorkflowContext): TaskConfig | undefined {
        const nextTask = getNextWorkflowTask(workflow, task, workflow_context, this.lookupWorkflow);
        if (!nextTask) {
            console.log("No more tasks in the workflow");
        }
        return nextTask;
    }

    /**
     * Execute the next task in the workflow
     * @param workflow
     * @param task
     * @param workflow_context
     * @param messageId
     * @returns
     */
    async executeNextTask(workflow: WorkflowConfig, task: TaskConfig, workflow_context: WorkflowContext) {
        const nextTask = this.getNextTask(workflow, task, workflow_context);
        if (nextTask) {
            await this.executeTask(workflow, nextTask, workflow_context);
            return;
        }
        const subWorkflow = findSubWorkflowForTask(workflow, task.task_reference_name, this.lookupWorkflow);
        if (subWorkflow && workflow_context.tasks[subWorkflow.name]) {
            Task.completed(workflow_context.tasks[subWorkflow.name]);
            WorkflowContext.updateCurrentTask(workflow_context, workflow_context.tasks[subWorkflow.name]);
            await WorkflowDetailsEntity.saveWorkflowContext(workflow_context.execution_id, workflow_context);
            await this.executeNextTask(workflow, subWorkflow, workflow_context);
            return;
        }
        WorkflowContext.completed(workflow_context);
        await WorkflowDetailsEntity.saveWorkflowContext(workflow_context.execution_id, workflow_context);
        console.log(`Workflow ${workflow.name} completed successfully`);
    }

    /**
    * Get the next exception task in the workflow
    * @param workflow 
    * @param task 
    * @returns 
    */
    private getNextExceptionTask(workflow: WorkflowConfig, task: TaskConfig): TaskConfig | undefined {
        const nextTask = workflow.exception_task.findIndex(x => x.task_reference_name.toLowerCase() == task.task_reference_name.toLowerCase());
        if ((nextTask + 1) > workflow.exception_task.length) {
            console.log("No more exception tasks in the workflow");
            return undefined;
        }
        return workflow.exception_task[nextTask + 1];
    }

    /**
     * Execute the exception tasks
     * @param workflow
     * @param task
     * @param workflow_context
     * @returns
     */
    async executeExceptionTasks(workflow: WorkflowConfig, workflow_context: WorkflowContext) {

        if (workflow.exception_task.length > 0) {
            //Execute the first exception task
            await this.executeTask(workflow, workflow.exception_task[0], workflow_context);
        }
        else {
            console.error("All exception tasks executed successfully");
        }
    }

    /**
    * Execute the next exception task
    * @param workflow
    * @param task
    * @param workflow_context
    * @returns
    */
    async executeNextExceptionTask(workflow: WorkflowConfig, task: TaskConfig, workflow_context: WorkflowContext) {
        const nextTask = this.getNextExceptionTask(workflow, task);
        if (nextTask) {
            await this.executeTask(workflow, nextTask, workflow_context);
        }
        else {
            console.error("All exception tasks executed successfully");
        }
    }

    /**
     * Execute the task
     * @param workflow
     * @param task
     * @param workflow_context
     * @returns
     */
    private async executeTask(workflow: WorkflowConfig, task: TaskConfig | undefined, workflow_context: WorkflowContext) {
        if (task) {
            switch (task.type) {
                case "Event":
                    this.workflowEvent.emit("EVENT_TASK_HANDLER", workflow, task, workflow_context);
                    break;
                case "Utility":
                    this.workflowEvent.emit("UTILITY_TASK_HANDLER", workflow, task, workflow_context);
                    break;
                case "Exception":
                    this.workflowEvent.emit("EXCEPTION_TASK_HANDLER", workflow, task, workflow_context);
                    break;
                case "Decision":
                    await this.executeDecision(workflow, task, workflow_context);
                    break;
                case "SubWorkflow":
                    await this.executeSubWorkflow(workflow, task, workflow_context);
                    break;
                default:
                    console.error("Invalid task type", task.type);
                    WorkflowContext.failed(workflow_context, "Invalid task type");
                    break;
            }
        }
    }

    /**
     * Records the Decision and starts the chosen branch. A missing condition is
     * treated as the else branch, which keeps download-only spatial jobs working.
     */
    private async executeDecision(workflow: WorkflowConfig, task: TaskConfig, workflow_context: WorkflowContext) {
        console.log(`Executing decision, workflow : ${workflow.name}, task : ${task.name}, execution_id : ${workflow_context.execution_id}`);
        workflow_context.tasks[task.name] = Task.from({
            name: task.name,
            description: task.description
        });
        try {
            const decision = resolveDecision(task, workflow_context);
            Task.start(workflow_context.tasks[task.name], {
                condition: task.condition,
                equals: task.equals ?? "yes",
                branch: decision.taken
            });
            Task.completed(workflow_context.tasks[task.name]);
            workflow_context.tasks[task.name].output = {
                success: true,
                branch: decision.taken
            };
            WorkflowContext.updateCurrentTask(workflow_context, workflow_context.tasks[task.name]);
            await WorkflowDetailsEntity.saveWorkflowContext(workflow_context.execution_id, workflow_context);
            if (decision.tasks.length > 0) {
                await this.executeTask(workflow, decision.tasks[0], workflow_context);
            }
            else {
                await this.executeNextTask(workflow, task, workflow_context);
            }
        } catch (error) {
            await this.failTask(workflow, task, workflow_context, `Error while handling decision task : ${task.name}`, error);
        }
    }

    /**
     * Runs the named workflow's tasks inside this parent execution. The child
     * does not write a second workflow_details row and does not complete the job.
     */
    private async executeSubWorkflow(workflow: WorkflowConfig, task: TaskConfig, workflow_context: WorkflowContext) {
        console.log(`Executing subworkflow, workflow : ${workflow.name}, task : ${task.name}, execution_id : ${workflow_context.execution_id}`);
        workflow_context.tasks[task.name] = Task.from({
            name: task.name,
            description: task.description
        });
        try {
            const child = task.workflow_name ? this.getWorkflowByName(task.workflow_name) : undefined;
            if (!child || child.tasks.length === 0) {
                await this.failTask(workflow, task, workflow_context, `SubWorkflow ${task.workflow_name ?? ""} was not found`);
                return;
            }
            const messageInput: any = OrchestratorUtility.map_props(task.input_params ?? {}, workflow_context);
            if (messageInput == null || messageInput instanceof Error) {
                await this.failTask(workflow, task, workflow_context, `Unresolved input parameter for task : ${task.name}`);
                return;
            }
            Task.start(workflow_context.tasks[task.name], messageInput);
            WorkflowContext.updateCurrentTask(workflow_context, workflow_context.tasks[task.name]);
            await WorkflowDetailsEntity.saveWorkflowContext(workflow_context.execution_id, workflow_context);
            await this.executeTask(workflow, child.tasks[0], workflow_context);
        } catch (error) {
            await this.failTask(workflow, task, workflow_context, `Error while handling subworkflow task : ${task.name}`, error);
        }
    }

    private async failTask(workflow: WorkflowConfig, task: TaskConfig, workflow_context: WorkflowContext, message: string, error?: unknown) {
        if (error) {
            console.error(message, error);
        }
        else {
            console.error(message);
        }
        WorkflowContext.failed(workflow_context, message);
        Task.fail(workflow_context.tasks[task.name], message);
        WorkflowContext.updateCurrentTask(workflow_context, workflow_context.tasks[task.name]);
        await WorkflowDetailsEntity.saveWorkflowContext(workflow_context.execution_id, workflow_context);
        await this.executeExceptionTasks(workflow, workflow_context);
    }

    /**
     * Event replies belong to the parent execution. Nested Decision and
     * SubWorkflow tasks are found on that parent workflow.
     */
    private async resolveEventTarget(message: QueueMessage): Promise<{ workflow: WorkflowConfig; task: TaskConfig; context: WorkflowContext } | undefined> {
        const messageType = message.messageType.split("|");
        if (messageType.length != 2) {
            return undefined;
        }
        const details = await WorkflowDetailsEntity.getWorkflowByExecutionId(message.messageId);
        if (!details) {
            console.error("Workflow execution not found", message.messageId);
            return undefined;
        }
        const workflow = this.getWorkflowByName(details.workflow_name) ?? this.getWorkflowByName(messageType[0]);
        const task = findTask(workflow, messageType[1], this.lookupWorkflow);
        if (!workflow || !task) {
            console.error("Task not found", message.messageType);
            return undefined;
        }
        return { workflow, task, context: details.workflow_context };
    }


    /** 
     * Handle the subscribed messages
     * @param message 
     */
    private handleMessage = async (message: QueueMessage) => {
        try {
            console.log("Received message", message.messageType);

            // A running task's progress (task-progress.ts): never the task's result.
            const progressFor = parseProgressMessageType(message.messageType);
            if (progressFor) {
                await recordTaskProgress(this.orchestratorConfigContext.getWorkflowByName(progressFor.workflow), progressFor.task, message, this.lookupWorkflow);
                return Promise.resolve();
            }

            const target = await this.resolveEventTarget(message);
            if (target) {
                await this.handleEventResponse(target.workflow, target.task, target.context, message);
            }

        } catch (error) {
            console.error("Orchestrator : Error invoking handlers", error);
        }
        return Promise.resolve();
    }

    /**
     * Handles the dead letter queue messages. The task and workflow are abandonned 
     * @param message Message in the dead letter queue
     * @returns 
     */
    private handleDLQMessage = async (message: QueueMessage) => {
        try {
            console.log("Received DLQ message", message.messageType);
            const target = await this.resolveEventTarget(message);
            if (target) {
                message.data['success'] = false;
                message.data['message'] = `Abandoned during ${target.task.description} task`;
                message.data['abandoned'] = true;
                await this.handleEventResponse(target.workflow, target.task, target.context, message);
            }

        } catch (error) {
            console.error("Orchestrator : Error invoking handlers", error);
        }
        return Promise.resolve();
    }


    /**
     * Publishes the message to the specified topic
     * @param topic 
     * @param message 
     * @param applicationProperties Optional application properties to set on the service bus message
     */
    publishMessage = async (topic: string, message: QueueMessage, applicationProperties?: ApplicationProperties): Promise<void> => {
        const topicInstance = this.getTopicInstance(topic);
        await topicInstance.publish(message, applicationProperties);
    }

    /**
     * Handles the failure message handling
     * @param error 
     */
    private handleFailedMessages(error: Error) {
        console.log('Error handling the message');
        console.log(error);
    }
}

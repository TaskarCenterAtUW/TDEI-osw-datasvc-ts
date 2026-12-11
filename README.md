# Introduction 
The Data Service microservice is responsible for persisting and querying dataset information within the TDEI system. It acts as the primary interface for managing dataset storage, retrieval, and processing.

## Getting Started
The project is built on NodeJS framework. All the regular nuances for a NodeJS project are valid for this.

## System requirements
| Software | Version|
|----|---|
| NodeJS | 16.17.0|
| Typescript | 4.8.2 |

## Environment variables

Application configuration is read from .env file. Below are the list of environemnt variables service is dependent on. An example of environment file is available [here](./env.example) and description of environment variable is presented in below table

|Name| Description |
|--|--|
| PROVIDER | Provider for cloud service or local (optional)|
|QUEUECONNECTION | Queue connection string |
|STORAGECONNECTION | Storage connection string|
|PORT |Port on which application will run|
|AUTH_HOST | Authentication/Authorization url|
|POSTGRES_DB | Database name|
|POSTGRES_HOST| Link to the database host |
|POSTGRES_USER| Database user |
|POSTGRES_PASSWORD| Database user password|
|SSL| Database ssl flag|
|GATEWAY_URL | Gateway Url|

## Local Postgresql database setup

Step 1: Ensure all the environment variables are setup.

Step 2: Ensure docker is installed on local system. 

Step 3: Run below command which will setup Postgresql database and PgAdmin client console for postgresql database.

```docker compose up```  from root directory

The above command will invoke and bring up two dockers running as a single group
- postgresql with gis , default user/password is `admin`. 
- pgadmin tool for GUI

step 4: Update the env variables values with database details

## Build

Follow the steps to install the node packages required for both building and running the application

1. Install the dependencies. Run the following command in terminal on the same directory level as `package.json`
    ```shell
    npm install
    ```
2. To start the server, use the command `npm run start`
3. The http server by default starts with 3000 port or whatever is declared in `process.env.PORT` (look at `index.ts` for more details)
4. Health check available at path `health/ping` with get and post. Make `get` or `post` request to `http://localhost:3000/health/ping`.
Ping should respond with "healthy!" message with HTTP 200 status code.

## Test

Follow the steps to install the node packages required for testing the application

1. Ensure we have installed the dependencies. Run the following command in terminal on the same directory level as `package.json`
    ```shell
    npm install
    ```
2. To start testing suits, use the command `npm test` , this command will execute all the unit test suites defined for application.

## How to run integration test
To run integration test you need a .env file which will be available on request.

Steps to run:

Execute the following commands.

```
npm run i
```

``` 
npm run test:integration
```


## Required env for running tests

For running integration test, following env variables are required.

|Name| Description |
|--|--|
|QUEUECONNECTION | Queue connection string |
|STORAGECONNECTION | Storage connection string|
|AUTH_HOST | Host of the authentication service |
|GATEWAY_URL | Upload topic subscription name|

## Test Enumeration

When new test cases are written, it is required to run `npm run generate-test-enumeration` which will update the test-enumeration.md file with latest test case changes.

## Constraints

1. The maximum size for the payload of a POST request is restricted to 100kb.

## OSW entity identification fields
OpenSidewalks Schema entities are identified by their set of attributes. Fields that uniquely identify an entity type are called identifying fields, this information is required for tag quality metric.
below is the command to run whenever the new OSW schema gets generated. 

```shell
node generate-test-enumeration.js
```

* Please review and update the script when OSW schema version changes.

## Adding a job

To add a new job type (a worker, its Azure resources, and the workflow, endpoint and gateway route that start it), see [docs/adding-a-job.md](docs/adding-a-job.md).

## Reporting a task's progress

While an Event task's worker runs, it can report how far it has got. The jobs list then shows that progress in place of the workflow's own stages, for example "7/15 stages completed · Current Stage: Generate walksheds: 1,240 of 4,000 walkshed requests (31%)" in place of "1/2 Request quality report generation". The quality report is the first job to send it. The code is in [src/orchestrator_v2/task/task-progress.ts](src/orchestrator_v2/task/task-progress.ts).

**The message.** Publish it on the task's response topic before the task's reply, as often as the progress changes:

```json
{
    "messageId": "0d4c8a52-6f1e-4b37-9a2d-5e8b1c7f3a90",
    "messageType": "osw_quality_report|osw_quality_report|progress",
    "data": {
        "jobId": "12345",
        "observed_at": "2026-12-08T20:41:15.000Z",
        "progress": {
            "total_steps": 15,
            "completed_steps": 6,
            "current_step": {
                "number": 7,
                "label": "Generate walksheds",
                "detail": "1,240 of 4,000 walkshed requests (31%)",
                "percent_done": 31
            }
        }
    }
}
```

- `messageId` is the request's, the workflow execution ID. `messageType` is the request's `<workflow name>|<task reference name>` with `|progress` added.
- `observed_at` is when the worker read the progress (ISO 8601). A message observed before the one already stored is ignored, so messages that arrive out of order are fine.
- `total_steps` (at least 1), `completed_steps` (0 to `total_steps`) and `current_step.label` are required. `detail` and `percent_done` are optional. Text is cut to 300 characters.
- Other fields (`jobId`, `current_step.number` here) are ignored.
- Progress never completes or fails the task. It is stored only while the workflow and that task are running, and a message that can't be used is logged and dropped. The task still finishes with its usual reply.

**Where it's stored.** At the root of the job's `workflow_context`, as one `task_progress` object that names its task. It is not kept per task under `tasks`: only the running task can report progress, and each message replaces the last. While the quality report above is running, its context looks like this (other fields omitted):

```json
{
    "status": "RUNNING",
    "current_task": "osw_quality_report",
    "current_task_status": "RUNNING",
    "current_task_description": "Request quality report generation",
    "total_workflow_tasks": 2,
    "tasks_track_number": 1,
    "tasks": {
        "osw_quality_report": { "name": "osw_quality_report", "status": "RUNNING", "...": "..." }
    },
    "last_updated_at": "2026-12-08T20:41:16.000Z",
    "task_progress": {
        "task": "osw_quality_report",
        "total_steps": 15,
        "completed_steps": 6,
        "current_step": "Generate walksheds",
        "current_step_detail": "1,240 of 4,000 walkshed requests (31%)",
        "current_step_percent_done": 31,
        "observed_at": "2026-12-08T20:41:15.000Z"
    }
}
```

The whole context is in [test/fixtures/quality-report-workflow-context.json](test/fixtures/quality-report-workflow-context.json), and [test/unit/task-progress.test.ts](test/unit/task-progress.test.ts) checks both samples.

**What the jobs list shows.** While that task is running, `GET /api/v1/jobs` gives the job this `progress`:

```json
{
    "total_stages": 15,
    "current_stage": "Generate walksheds: 1,240 of 4,000 walkshed requests (31%)",
    "completed_stages": 6,
    "current_state": "RUNNING",
    "current_stage_percent_done": 31,
    "last_updated_at": "2026-12-08T20:41:16.000Z"
}
```

**After the task ends** the job is still counted in the task's steps, since the orchestrator keeps `task_progress` when it saves the task's reply:

- If the task failed or was abandoned, the job shows the last progress the task reported, with `current_state` `FAILED` or `ABANDONED`. That is the step it stopped at, e.g. "6/15 stages completed · Current Stage: Generate walksheds: failed".
- Once the task completes, and on through the workflow's later tasks, every step shows as completed and the stage is the workflow's current task, e.g. "15/15 stages completed · Current Stage: Persist PDF download URL and response to job".

A job whose task never reported progress shows the workflow's own stages throughout.

## System flow
---

Diagram describes the Data service system flow

```mermaid
graph LR;
    B(Data Service) -->|subscribes| A[workflow-jobs]
    B -->|Save/Query| D(TDEI Database)
    B -->|Auth| E(Auth Service)
    G(Gateway) -->|GET| B(Data Service)
    H(Client) -->|GET| G
```

- Sample GET calls interaction with DB

```mermaid
sequenceDiagram
sequenceDiagram
    Client->>+Gateway:GET(Dataset)
    Gateway->>+Dataservice: GET
    Dataservice->>+Database: QUERY
    Database->>+Dataservice:Result
    Dataservice->>+Gateway:List of Dataset
    Gateway->>+Client: Dataset list
```
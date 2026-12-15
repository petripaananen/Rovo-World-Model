# Privacy & Security Policy — World Model for Jira & Rovo

**Vendor:** EmergentWorkflows AI  
**App Key:** `com.emergentworkflows.rovo-world-model`  
**Last Updated:** December 15, 2026

## 1. 100% Native Atlassian Forge Architecture

**World Model for Jira & Rovo** runs exclusively on the **Atlassian Forge** platform (`nodejs22.x`).

- **No External Servers or Databases:** The app does not send, store, or process Jira, Rovo, or Teamwork Graph data on any external backend servers, external databases, or third-party AI/LLM providers.
- **No Third-Party Analytics or Tracking:** The app does not embed third-party analytics trackers or share end-user data or logs with external entities.

## 2. Data Storage, Processing & Residency

- **Personal Data:** The app does not collect or store personal data outside Atlassian.
- **Native Forge Storage (`storage:app`):** Used strictly within Atlassian Forge infrastructure to store:
  1. Optional synthetic/demo snapshot state when a user chooses to populate sample issues in an empty project.
  2. An app-scoped encrypted bearer token (`storage.setSecret` / `storage.getSecret`) used to authenticate requests to the native Forge MCP `webtrigger`.
- **In-Memory Simulation:** Causal DAG construction and 500-iteration Monte Carlo schedule simulations run ephemerally in memory inside the Forge runtime and the user's browser session.

## 3. Permissions & Least-Privilege Scopes

| Forge Scope | Purpose |
| :--- | :--- |
| `read:jira-work` | Read Jira projects, issues, sub-tasks, estimates, story points, and `issuelinks` to construct the causal dependency DAG and forecast delivery confidence dates. |
| `write:jira-work` | Create sample linked Jira issues **only** when a user explicitly clicks `+ Add Sample Issues` or invokes `seed-demo-scenario` with `populateJiraIssues: true` on an empty project. |
| `read:jira-user` | Read Jira assignee display names to model per-assignee workload and parallel capacity contention in the What-If simulator. |
| `storage:app` | Store seeded demo snapshot state and the Forge-encrypted MCP bearer secret natively within Atlassian Forge Storage. |

## 4. Security Controls

- **User-Scoped Jira Access (`api.asUser()`):** Custom UI resolvers and Rovo agent actions execute strictly under the invoking user's Jira permissions (`api.asUser()`), without escalating to `api.asApp()` on `401`/`403` responses.
- **Authenticated MCP Endpoint:** The Forge `webtrigger` MCP JSON-RPC 2.0 endpoint enforces Bearer token authentication via `crypto.timingSafeEqual`, omits wildcard CORS, disables `GET` tool execution, and requires `X-PWM-Confirm-Write: true` for any write operation.

## 5. Data Retention & Deletion

All app-stored data resides in Atlassian Forge Storage tied to the customer's site installation and is removed automatically when the app is uninstalled from the Jira Cloud site.

## 6. Contact & Security Issue Reporting

- **Security & Privacy Contact:** `petri.o.paananen@gmail.com`
- **Support & Issue Tracker:** https://github.com/petripaananen/Rovo-World-Model/issues

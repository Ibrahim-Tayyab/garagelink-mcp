# Step 14 — Tasks

Live: https://garagelink-step-14.garagelink.workers.dev/mcp (health: /health)

Honest scope vs the Tasks extension: `@modelcontextprotocol/sdk` 1.32 ships
experimental task types (`taskSupport`, task-augmented requests), but the
Tasks extension is still beta with uneven client support, so this step
implements the task pattern with ordinary tools + KV state
(`garagelink-step-14-tasks`, id cbad97fb94054906ab3a96bd597a6440, binding
TASKS), mirroring the extension lifecycle:
working → input_required → working → completed / cancelled.
Tools: `start_report_task`, `get_task` (linked to the TaskStatus widget
`ui://garagelink/task-status.html` via ext-apps), `cancel_task`, and
`provide_task_input` — the elicitation-style follow-up: a report range over
12 months starts as `input_required` and only proceeds after
`confirm_wide_range=true`. Report generation is simulated over ~20 seconds
(progress derived from elapsed time); step 13 shows the durable Workflow
version of the same job.

Verified live Dec 14, 2026: 24-month range → TASK-MXNFZ921
input_required → provide_task_input confirm → working → after ~22s
get_task = completed, 100%, with report result. Separate short task
TASK-MXNFZS5B cancelled via cancel_task.

Reflection: The pattern (start/poll/cancel/input) is stable even while the
extension protocol is beta, so clients can adopt it today. input_required
turns a dangerous wide query into an explicit confirmation. KV state is
enough for task metadata; the heavy lifting belongs in Workflows (step 13).

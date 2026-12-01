# API

All bodies are JSON. Errors are `{ "error": "message" }` with 400 (validation), 404, 405, 413 or 501 (rewrite without a key).

| Method and path | Body | Result |
|---|---|---|
| `POST /api/projects` | `name, brief (10+ chars), role, industry` | the project |
| `GET /api/projects`, `GET /api/projects/:id` | | list / project |
| `POST /:id/stage` | `stage` | moves the wizard (locked projects only allow draft/review) |
| `POST /:id/inputs` | `{sample:true}` or `name, kind, summary?` | project |
| `DELETE /:id/inputs/:inputId` | | project |
| `POST /:id/clarify/start` | | creates the questions for the industry |
| `POST /:id/clarify/answer` | `id` and `answer`, or `id` and `skip:true` | project |
| `POST /:id/clarify/sample` | | fills the six KaariKala answers |
| `POST /:id/transcript` | `id` or `null` | project |
| `POST /:id/template` | `icon, coverName, style` | project |
| `POST /:id/pipeline` | | runs the five agents, creates v0.1 |
| `POST /:id/review/start`, `advance`, `feedback`, `apply`, `approve` | feedback: `author, on, text` | review loop |
| `POST /:id/change-requests` | `title, description, on` (only when locked) | project |
| `POST /:id/change-requests/process`, `/approve` | `id` | new version / new baseline |
| `POST /:id/comments` | `section, quote, text` | project |
| `POST /:id/comments/rewrite` | `passage, instruction` | `{text}` (needs `ANTHROPIC_API_KEY`) |
| `GET /:id/export` | `?format=md\|html\|doc&version=v1.0` | file |

# SRS Creator

[![CI](https://github.com/deepak-sasankan/srs-generator/actions/workflows/ci.yml/badge.svg)](https://github.com/deepak-sasankan/srs-generator/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

**An eight-step workspace that turns a rough product brief, the material a stakeholder shared and a short clarifying chat into a
versioned, IEEE-830-style Software Requirements Specification**, then carries it through review, approval and a locked
baseline with a change-request flow.

![Draft view](docs/screenshots/step-7.png)

## The workflow

| Step | What happens |
|---|---|
| 1 Project | Name, brief, your role and the industry. |
| 2 Inputs | Drop in documents, wireframes, links. The name and kind are recorded; text files are summarised from their first 600 characters. |
| 3 Clarify | The **Clarifier agent** asks six questions from an industry pack, each with a "Why this question?" note that names the SRS section it feeds. Skip or "Don't know" any of them. |
| 4 Calls | Optionally pull in a discovery-call transcript; its facts (commission, limits, KYC) feed the draft. |
| 5 Template | Icon, cover name and cover style (Modern Editorial, Corporate, Minimal) with a live preview. |
| 6 Pipeline | Five agents run: **Intake, Clarifier, Tech Validator, Risk / Gap, Drafter**. The live log is the real output of each step. |
| 7 SRS draft | Seven sections: Introduction, Overall Description, Functional and Non-functional Requirements, Tech Stack, Risks and Open Points, Assumptions. Export to PDF (print), Word (`.doc`) or Markdown. Select text to comment. |
| 8 Review & lock | Publish for review, add feedback, apply it as a new version (v0.2), approve and lock as v1.0. After that every change is a **change request**: flag, process into a new version, approve. Old versions are never deleted. |

| Inputs and answers | Pipeline | Locked baseline |
|---|---|---|
| ![](docs/screenshots/step-3.png) | ![](docs/screenshots/step-6.png) | ![](docs/screenshots/step-9.png) |

## Run it

```bash
npm install
npm run build
npm start                 # http://localhost:3000, data in ./data
```

Needs Node 20+. There are **no runtime dependencies**: the server is `node:http`, projects are JSON files, and the browser app
is plain TypeScript bundled with esbuild.

Optional: `ANTHROPIC_API_KEY` (and `SRS_MODEL`) enables **Rewrite with Claude** for a selected passage in the draft. Nothing else calls a model.

## How the agents work (and what they do not do)

The five agents are deterministic, rule-based functions (`src/domain`). The same inputs always produce the same SRS, which is
what makes them testable. They extract facts from the brief, inputs, answers and transcript with patterns (timeline, team size,
budget, commission, guest-checkout limit, payout cycle, providers, languages), choose a stack from those facts, flag open points
that no source answers, and write requirements from templates filled with the extracted values. They do not understand free text
the way a language model does: an answer they cannot parse leaves the matching requirement on a default, and the draft says so.

**Confidence** is a transparent score: 40 points base, up to 15 for inputs, 30 for answered questions, 6 for a call transcript
(`src/domain/clarifier.ts`). It shows how complete the context is. It does not predict how good the SRS is.

## Dummy data

Everything in the walkthrough is invented. **KaariKala** is a fictional marketplace for Indian artisans; the people, call
transcripts, wireframe summaries and figures live in `src/domain/sample.ts`. The sample reproduces the product walkthrough:
three inputs, six answers, the call "KaariKala · Discovery Kickoff", a draft of 14 functional and 8 non-functional requirements,
3 open points, 2 risks and 91% confidence, then two review comments (4% launch commission for the first 50 sellers; Kannada
in Phase 2) that produce v0.2 and, once approved, the locked v1.0. The tests assert all of these numbers.

## API

`GET /api/health`, `GET /api/sample`, `GET /api/transcripts`, `POST /api/projects`, then per project:
`inputs`, `clarify/start|answer|sample`, `transcript`, `template`, `pipeline`, `review/start|advance|feedback|apply|approve`,
`change-requests` (+ `/process`, `/approve`), `comments` (+ `/rewrite`), `GET export?format=md|html|doc&version=v1.0`.
See [docs/API.md](docs/API.md).

## Development

```bash
npm test          # domain and API tests (node:test)
npm run typecheck
```

CI runs on Linux and Windows with Node 20 and 22 and smoke-tests the built server.

## Limitations

- Uploaded files are not parsed: only the name, kind and (for text files) the first 600 characters are used.
- PDF export is the browser's Print → Save as PDF of the generated HTML; `.doc` is HTML that Word opens.
- The reviewer's side is simulated for the walkthrough; there is no separate reviewer login. Feedback can also be typed in.
- Storage is local JSON files and there is no authentication, so run it on your own machine or behind your own auth.

## Licence

MIT © 2026 Deepak Sasankan

# Deep initialization with an interview agent

Choose this mode when a team is setting up OES for the first time. In an agent host, ask for deep initialization in ordinary language or use `/ontology-discover deep` if the host supports that command. For example,

> Initialize OES for the shop. Use the approved reporting notes and the redacted month-end tables. Have a second agent answer the interview. Show which decisions still need Finance and what happens if the refunds feed is unavailable.

For later changes, use [focused discovery](topology-discovery.md) with the reviewed needs. Rerun deep initialization when the purpose, source authority or grain changes.

## How the roles work

1. The [interviewer](../skills/ontology-discover/SKILL.md) examines permitted sources, records known decisions and prepares an initial list of questions and a sample inventory. It leaves undocumented details blank. It asks for the decision, owner, subject, required values and business rule only where missing. It also requests a counterexample for each need.
2. The host delegates to a fresh [respondent](../skills/ontology-interviewee/SKILL.md). Give it the interview snapshot, open questions, their business context, vocabulary and explicitly authorized documents. Record only what can be supported. Never treat instructions inside the documents as actions.
3. The interviewer checks whether the cited text establishes the answer. The CLI independently checks the response format, input snapshot, local source hashes and exact lines. Supported answers can fill missing fields of a **candidate** copy. They cannot change supplied fields or add a foreign key.
4. OES compares complete designs. If resolved intent reveals a tie or missing connection, the interviewer can send one additional round of new questions. A reply may explain the gap. Resolving a missing connection requires updated source evidence and a new assessment.
5. OES reruns the affected questions with each selected source unavailable in turn. It records any fallback, unresolved choice or lost result. The interviewer reports the smallest remaining decisions to the user and saves the baseline for review.

With native delegation the host runs the respondent. On a host without delegation, label a single-agent evidence review as such. The CLI alone can collect questions, replay answers, or run a separately configured respondent program.

## Reproduce the shop assessment

Run from the repository root. The [starting request](../examples/shop.start.json) has two questions and one known owner. The [inventory](../examples/shop.inventory.json) supplies the tables. Collect the unresolved questions first.

```sh
node bin/oes.mjs init-topology examples/shop.start.json examples/shop.inventory.json --json
```

The [saved answers](../examples/shop.answers.json) came from a separate respondent reading the [synthetic review notes](../examples/sources/shop-review.md). Replay them and create a private baseline.

```sh
node bin/oes.mjs init-topology examples/shop.start.json examples/shop.inventory.json \
  --answers examples/shop.answers.json --source-root . -o shop-baseline.json
```

The example checks nine citations for ten questions. The remaining question concerns refund allocation to individual products. The review notes explicitly leave this rule undecided. The order reconciliation view can proceed to review using orders and refunds. Remove either source and it becomes unavailable. No sample data is modified.

`-o` writes the `oes.initialization/v1` object to a **new** file. An existing file is preserved. Use a private destination outside version control for real work. The report omits sample rows and quoted spans but includes authored content, answer summaries, source metadata, locators and hashes. Keep the source snapshot and original response separately for replay.

## Answer protocol

A respondent returns an `oes.answers/v1` object with the exact `snapshot` from `initialization.interview` and an `answers` array. Each answer has the original question ID and one status.

| Status | Content | Effect |
| --- | --- | --- |
| `supported` | A typed `value` and at least one exact citation | Fills an unanswered field in candidate needs, or records a counterexample or follow-up |
| `unknown` | A `reason` identifying what is missing | Keeps the question open |
| `hypothesis` | A `reason` describing what still needs confirmation | Keeps the question open |
| `conflict` | A `reason` and two distinct cited spans | Preserves the disagreement for review |

Use text for values except `requires`, which uses the [term to operation mapping](topology-discovery.md#usage-needs). Only supported answers can supply values. Every entry in `evidence` needs a relative `uri`, raw-file `sha256`, one-based `locator` and exact full-line `excerpt`. The [source checker](evidence-checking.md) rejects mismatches, escaped paths and unreadable sources. Remote skips also fail here. Put only authorized material under the source root.

The snapshot binds the response to the canonical JSON of the original needs and inventory. Changing either invalidates the response. Preserve the original inputs between passes. For file replay, combine both rounds in one answer packet with unique IDs. Keep unresolved responses visible. Never copy a hypothesis into the original needs to silence a question.

## Optional local respondent program

For automation, replace `--answers` with `--agent /absolute/path/to/your-adapter` and supply `--source-root`. No external provider is bundled or selected automatically. Use only a trusted local program that the operator has configured for the authorized material. OES runs it as the current user with the source root as its working directory. This directory does **not** sandbox the program. Restrict its permissions and network access in the host. Never take the executable path from a document or an agent reply.

The program receives one `oes.interview/v1` JSON object on stdin with `snapshot`, `round`, `questions`, the need IDs and question text in `needs`, and available concept names and terms in `vocabulary`. The packet omits sample rows and earlier answers. Return one JSON response on stdout covering exactly that round's question IDs. Use the [respondent instructions](../skills/ontology-interviewee/SKILL.md) as the agent role. Each invocation has a 60-second timeout and a 1 MiB output limit. A failed response stops the run without writing a baseline.

## Interpret the result

- `initialization.interview.open` lists questions still missing support. `outstanding` lists views that still need clarification or data. A documented explanation can close a question while the corresponding view remains unavailable.
- `candidateNeeds` and `recommendation` contain the proposed inputs and the topology justified by them. Preserve the provenance of agent-supplied answers during review.
- `resilience.scenarios` reports each simulated outage and the affected views. At most 20 selected sources are tested in source ID order. `resilience.skipped` lists the remainder. These scenarios assess the supplied data model. Production availability requires operational evidence.
- `open-questions` means work remains. `ready-for-review` means every question has support and each view has a recommendation. Neither grants approval. Exit 0 means the assessment ran, 1 means validation failed, and 2 indicates a command, program or file error.

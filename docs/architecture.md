# Architecture and boundaries

## The design decision

OES sits between source systems and semantic views. A source owner can say which records exist. A view owner can say what one result represents and how a metric should be calculated. OES helps them choose a shared vocabulary and the directed paths that connect those records to that result.

Start with [usage and data discovery](topology-discovery.md). The agent interprets the goal, examines authorized sources and elicits consequential missing details. OES proposes paths by matching the intended unit of analysis and required facts against the available keys and observations. A [topology brief](topology-strategy.md) captures the resulting design once its ontology terms are defined. Keep views independent unless a question demands a cross-domain path. Defer the question if a necessary link lacks support.

## Design and execution

| Artifact | Job | Boundary |
| --- | --- | --- |
| [Deep initialization](deep-init.md) | Separate interviewer and respondent roles, verify citations, rerun affected views without each selected source | The `oes.initialization/v1` baseline requires review. Hypotheses, conflicts and unknown answers stay open |
| `oes.needs/v1` | Capture decisions, questions, grain and required values | The agent elicits the intended use in ordinary language |
| `oes.inventory/v1` | Describe scoped identities, fields, declared references and sample rows | The agent inspects authorized snapshots and records what they cover |
| `recommend-topology` | Profile the samples and propose a topology with alternatives and next questions | A recommendation needs semantic review before adoption |
| `oes.topology/v1` brief | Express the proposed paths, view grain, owners and unanswered questions | Can be written before records are available |
| `oes/v1` template | Define terms, compatible endpoints, direction and cardinality | May include vocabulary outside the view |
| `plan-topology` output | Select a covering template and show each view's glossary, path, domain crossings and potential row multiplication | Checks declared structure. The reviewer judges relevance and evidence requirements |
| `oes.graph/v1` snapshot | Represent actual records and the assertions made about them | Each assertion follows the [evidence policy](evidence-policy.md) |
| Semantic view | Use the agreed grain, scope, filters and aggregation in a downstream product | The consumer implements access control and tests the results |

The [planner](../lib/topology.mjs) uses the same template compiler and subtype rules as the graph validator. It does not project instance data, generate SQL or grant access. Existing graph checks and exports work without a topology brief. The [contextd handoff](contextd-integration.md) remains a local graph file.

## Building an evidence graph when needed

| Layer | Responsibility | Owns |
| --- | --- | --- |
| Source | Raw meeting, ticket, repository, SOP or relationship record | Source system |
| Adapter | Parse segments, locations, timestamps, stable source IDs | Connector/parser |
| Extractor skill | Propose concepts, claims and relations with cited spans | Agent/human |
| Ontology template | EntityType, parent, RelationType, inverse, cardinality, constraints | Ontology engineer |
| Identity resolver | Link aliases and instances without false merges | Resolver + reviewer |
| Evidence graph | Typed nodes/edges with statement status, origin and locators | Graph service |
| Validator | Detect violations deterministically | OES reference engine |
| Consumer | Query, trace, export, graph visualization, downstream AI agents | Product/runtime |

## Explicit semantic boundary

1. **Source:** immutable/version-addressable material such as a commit, meeting version, or ticket revision.
2. **Evidence:** excerpt or exact location linked to one Source. Excerpts are not automatically true.
3. **Claim:** a statement, optionally accepted, disputed or superseded.
4. **Assertion:** an edge with `assertionStatus`: asserted, verified, inferred or hypothesis.
5. **Verified outcome:** requires external policy, tests or human review; the validator checks structure, **not truth**.

A source-code comment is evidence that *a comment says something*, not proof of runtime behavior. A deployment config is evidence of intent, not proof of a running deployment.

## Vocabulary and domain boundaries

`core` contains only Entity, Source, Evidence, Claim and Event, plus generic relationships. Domain concepts such as Person, Topic, Service or Workflow Step belong in templates.

The shared `agents` template owns Actor and Person. Knowledge, workflow and people templates inherit it rather than copying those definitions. Actor is a source-facing participant or owner; Person is an individual human. `representsPerson` records an explicitly supported contextual identity mapping. It does not make the two nodes equal, merge matching names or assert a workflow role. Role, Team and Organization remain in their existing domains.

Template composition uses `extends`. An identically named concept from two templates must be definition-identical; otherwise compilation **fails**. Example: a meeting Topic is not a message-broker topic, so the latter is named `BrokerTopic`.

The `cross-domain` template combines knowledge-evidence, software-system and workflow-process, then adds bridge types such as `decidedIn`, `implementsTicket`, and `fulfillsStep`. Bridge edges must themselves carry evidence.

`realizedAsTask` and `tracksTask` connect distinct work records; `motivatesPolicy` connects a decision to policy rationale. `statedIn` links a Claim to a Message; `decidedBy` identifies a recorded decision maker independently of a message author or action assignee. None of these bridges establishes completion, enforcement or truth. [Template contracts](template-contracts.md) give positive and negative examples and fixture-backed questions.

## Inverse, symmetric, and time semantics

`parentOf` / `childOf` declare inverse semantics. The current validator verifies *mutual declarations* but does not materialize inverse edges or guarantee reciprocal instances. `friendOf` is marked symmetric but symmetry is not enforced. These require a future reasoning pass with evidence and explanation.

Edges may include `validFrom`, `validTo`, `confidence`, and `assertionStatus`. Date checking only validates ISO day values and order; bitemporal validity, provenance snapshots and event ordering remain roadmap work.

Cardinality currently counts assertion edges across the whole supplied graph, including parallel edges to the same target; it does not filter validity intervals or count distinct targets. `precedes` documents intended order but the engine does not check cycles. Inverse/symmetric declarations do not require a duplicate stored assertion. Semantic constraints must be designed for the relevant relation and scope before extending the engine.

## Templates versus runtime

Agent Skills are prompt-level procedures under `skills/*/SKILL.md`. Template manifests are JSON schema-like contracts. The reference engine checks the rules described in the [template authoring guide](template-authoring.md). It is not an RDF store or OWL interpreter.

`export-jsonld` encodes each edge as a RelationAssertion node, preserving provenance. It does not claim RDF schema equivalence, SHACL compliance or semantic entailment.

Template descriptions and the competency-question catalog guide authors and are exercised by bounded fixture tests. They are not an executable query DSL. Template versions are metadata; `extends` resolves literal registry IDs, not version ranges. See [compatibility and upgrade notes](semantic-foundation-compatibility.md) for custom registries and downstream consumers.

## Local mention views

The optional [mentions template](mentions.md) anchors a text occurrence directly to Evidence. The bounded projection supports backlinks, local alias suggestions and one or two hops through visible domain links. Its in-memory cache reuses literal positions across queries. Persistent graph storage, unrestricted queries and authorization stay with the consuming application.

## Extension points

- Parser adapters: structured output with source references and confidence.
- Graph storage: pluggable storage with versioned ID upserts, ACLs, soft deletion.
- Reasoner: isolated, explainable inference with explicit derived status.
- Query API: typed traversal, provenance filters, and access control.
- Incremental change detector: only impacted source segments and graph subgraphs.

These are design extension points, **not** implemented features.


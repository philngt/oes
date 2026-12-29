# Roadmap

The next design question is which decision a team can make reliably with the available sources. Expand the vocabulary when a concrete view exposes a gap.

## Current foundation

- [Deep initialization](deep-init.md) with a source-grounded interview, a review baseline and source outage simulations.
- [Topology discovery](topology-discovery.md) from usage questions and tabular samples, including key coverage, candidate comparison, ambiguous choices and missing evidence.
- [Topology planning](topology-strategy.md) for authored paths, including domain boundaries, source keys, relationship meanings, cardinality risks and deferred questions.
- Shared evidence-first primitives and reusable typed relationship contracts.
- Four domain templates, a shared agents vocabulary, one cross-domain composition and optional [source mentions](mentions.md).
- Thirteen agent skills with explicit inputs, procedures, quality gates and handoffs.
- Deterministic template/graph validation and synthetic grounded fixtures.
- DOT and JSON-LD assertion-record export; tests for composition conflicts and invalid graphs.
- Described relation meanings, explicit identity/attribution/work bridges and a static cross-domain trace, with bounded competency-question tests. See [template contracts](template-contracts.md).
- Narrow executable meeting/Git adapters and exact local evidence/hash checks.

## P1 — test a change in topology

- Compare two brief revisions and identify which views lose a path or change grain, identity, source authority or cardinality. Use a fixture where an unrelated view remains unchanged.
- Extend the tabular comparison with reviewed source freshness requirements and time-scoped coverage. Test how a stale source changes the recommendation.
- Prove one feature's requirement → implementation → verification trace with explicit definition-versus-execution semantics. Add only the criterion/test-run or step-execution types needed for that question.
- Preserve identity, assertion status and exact evidence through a versioned Product Graph mapping and a reviewable proposal with a base graph revision. No importer is shipped yet.
- Add validator capabilities from failing fixtures: scoped identity keys, unknown-property warnings and temporal cardinality when the trace requires them. Define distinct-target counting, interval boundaries and assertion scope before implementation.
- Keep template compatibility and migrations reviewable; do not rename relations or change required fields silently. The first manual plan is in [compatibility notes](semantic-foundation-compatibility.md).

## P2 — downstream tools and integrations

- CLI scaffolding, a general competency-query runner and complete DSL JSON Schema validation.
- Additional source adapters, a human identity/conflict review queue and incremental re-extraction.
- Broader work-management and organization vocabularies, full RACI or parameterized people relationships when a consumer needs them.
- Query contracts and path trace explainability with access-control propagation.
- SHACL shapes and RDF/OWL import/export mappings with formally documented semantics.
- Rule-based inverse/transitive inference with provenance/explanation and confidence calibration.
- Define what downstream storage and temporal queries must preserve, including evidence and validity intervals.
- Domain-specific eval datasets and regression suites for extraction quality.

## Non-goals

- Running a warehouse, metric service or production graph database.
- Guessing joins, access rights or business definitions from column names.
- Replacing a source-of-truth application database.
- Automatically determining truth from LLM output.
- Requiring every team to adopt a single ontology for every domain.
- Making extraction or model generation mandatory for small incremental changes.

Use the shortest skill sequence that solves the actual user task.


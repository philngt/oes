---
name: ontology-query
description: Define competency-question-based semantic query and traversal contracts with provenance and authorization.
---

# ontology-query

**Use when:** An application or agent needs Ask, Trace, Analyze, Explain or impact results from an ontology graph.

Read [AGENTS.md](../../AGENTS.md), [architecture](../../docs/architecture.md), and the [evidence policy](../../docs/evidence-policy.md) before mutating a graph.

## Required inputs

- Approved competency questions, graph schema and any [topology plan](../../docs/topology-strategy.md) for the semantic view
- Validated node/edge examples
- Access-control and provenance requirements

## Procedure

1. Confirm the grain, filters, time scope and aggregation rule with the view owner. State the root entities, allowed traversal paths and maximum depth. Send new cross-domain paths to `ontology-select` for review.
2. Return explanation paths with edge IDs, assertionStatus, evidence references and source versions; label hypotheses separately.
3. Test the counting rule with a root that has two matches and one that has none. Distinguish missing evidence from a measured zero. Specify pagination, stale-source handling and tenancy isolation.
4. Use JSON graph traversal contracts first. Add SPARQL/Cypher only when a real backend and mapping exist.
5. Prepare golden query results and ensure that inferences are never silently presented as explicit facts.

## Bounded mention queries

Use the [local mention view](../../docs/mentions.md) for a source-scoped backlink index and up to two hops of cited domain links. Limit the supplied snapshot to authorized data. Give the reader the scoped view and keep validation diagnostics and raw graph exports separate. Inspect the pending queue before interpreting an empty result.

## Deliverables

- query-contracts.json
- golden-query-cases.json
- consumer-guidance.md

## Acceptance gates

- Queries do not cross access boundaries.
- Every explanatory edge is traceable.
- No claims that the reference CLI implements a query server.

**Next:** ontology-publish or application integration. Use only the necessary skills; avoid rigid full-pipeline reruns.

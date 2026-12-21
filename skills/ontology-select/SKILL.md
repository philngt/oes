---
name: ontology-select
description: Recommend a semantic topology from usage needs and available evidence. Generate alternatives, test their paths and explain which domains to connect or keep separate.
---

# ontology-select

Given a goal and available sources, **propose the topology yourself**. If the goal is vague or the sources have yet to be examined, use [ontology-discover](../ontology-discover/SKILL.md). Ask the user about decisions and business rules. Derive the technical paths, keys and domain boundaries from the evidence.

Read the [discovery guide](../../docs/topology-discovery.md), [topology strategy](../../docs/topology-strategy.md) and [template contracts](../../docs/template-contracts.md). Follow [AGENTS.md](../../AGENTS.md), the [architecture](../../docs/architecture.md) and the [evidence policy](../../docs/evidence-policy.md) before changing a graph.

## Generate alternatives

1. For each question write the expected result, unit of analysis, population, time window, owner and decision it serves. Map its measures and dimensions to the terms and records that could support them.
2. Work from both ends. Identify the records the answer requires, then trace the available keys, declarations and evidence from the sources. Check the identity scope and meaning at each step. A common label or a shared ancestor cannot establish attribution.
3. Start with the simplest viable design. Compare other plausible sources or paths when available. Keep local views independent where possible. If several questions need the same relationship, reuse its definition only when identity, meaning, time and access scope agree.

For tabular samples with declared keys, prepare the needs and inventory from the investigation. Try the bundled example from the repository root and repeat with the authorized inputs.

```sh
node bin/oes.mjs recommend-topology examples/shop.needs.json examples/shop.inventory.json --json
```

For documents, code or events, compare candidates using explicit references and source locators. Never invent a relationship to produce a complete answer.

## Choose and explain

| Choice | When it fits | Example |
| --- | --- | --- |
| Bounded | One domain answers the question. | Count distinct commits in a snapshot. |
| Independent | Each view can answer its question locally. | Show commit and task counts side by side. |
| Bridged | A result depends on a supported cross-domain relation. | Measure commits declaring ticket implementation. |
| Deferred | Evidence, identity, permission or meaning is unresolved. | Deployment requires an observation of the deployed revision. |

Reject candidates that lose required records, cross access boundaries, use stale data or change the intended meaning. Test a missing match, two matches and a misleading match. Check whether aggregating before a join preserves the desired grain. Among viable candidates favor stronger evidence, better coverage and fewer unnecessary dependencies. Remove each proposed bridge in turn and name the answer that would become impossible.

Return the recommended topology in the user's language. Show the source mappings, identity rules, directed relations, cardinalities, affected views and evidence. Explain why the strongest alternative falls short and what would reopen the decision. Where alternatives hinge on a missing rule, give the next specific question and its consequence. For example, “Does Finance have an approved way to allocate an order refund to each line? Without it we can report the order total only.”

## Validate the proposed ontology

Where registered terms exist, translate the chosen paths into a [topology brief](../../examples/change-trace.topology.json). Record each link's basis and keep deferred questions explicit. Run the template check on the resulting brief. The bundled example uses a release review.

```sh
node bin/oes.mjs plan-topology examples/change-trace.topology.json --json
```

Check each path against the template meanings and endpoint direction. A passing plan establishes structural compatibility only. Route missing definitions to `ontology-model` and conflicting meanings to `ontology-align`. A strategy review can finish with the recommendation and gaps. For implementation, hand reviewed view rules to `ontology-query` and evidence graphs to `ontology-verify`.

---
name: ontology-select
description: Design a semantic topology for a decision or metric. Choose bounded domains, source mappings, glossary terms and justified bridges for each semantic view.
---

# ontology-select

Use this skill when deciding what to connect, what to keep separate or how a new question changes an existing topology. Read the [topology strategy](../../docs/topology-strategy.md) and [template contracts](../../docs/template-contracts.md).

Read [AGENTS.md](../../AGENTS.md), [architecture](../../docs/architecture.md), and the [evidence policy](../../docs/evidence-policy.md) before mutating a graph.

## Start with the decision

1. Name the decision, its owner and the question that could change it. Ask what one result represents (the grain), which records and time window count, and what an unknown answer means.
2. Inventory authorized sources, versions, owners and stable keys. The warehouse or source system owns the records. Use `ontology-discover` if their meaning is unclear.
3. Map source fields to the OES glossary. Give each concept a definition, an identity rule and a counterexample. The semantic view owner agrees on filters, aggregation and the meaning of the result.

## Compare alternatives for each question

| Choice | When it fits | Example |
| --- | --- | --- |
| Bounded | One domain answers the question. | Count distinct commits in a snapshot. |
| Independent | Several views can answer their questions separately. | Show commit counts and open task counts side by side. |
| Bridged | One answer requires a specific relationship across domains. | Count commits that explicitly declare implementation of a ticket via `implementsTicket`. |
| Deferred | Meaning, identity, access or evidence is missing. | A ticket mention cannot establish deployment. Request an authorized deployment record and a link to the deployed revision. |

Trace each proposed path from its root type. For each step record direction, cardinality, the evidence required and the question that fails if the step is removed. Drop unnecessary steps. Check whether one root could appear multiple times and agree on a counting rule with the view owner.

Prefer existing template definitions. Compare meanings, endpoints, inverse declarations and cardinality before composing through `extends`. Keep domain-specific terms out of `core`. Resolve homonyms with `ontology-align` and route missing definitions to `ontology-model`. Shared vocabulary alone never establishes a link between records.

## Produce a reviewable plan

Use the [synthetic brief](../../examples/change-trace.topology.json) as a starting point.

- Record `decision` and `revisitWhen`. For each concept give its domain, source and scoped key. For each link name its endpoints and the basis for accepting it.
- Give each view an ID, owner and question. Supply a root, ordered path of relation names, grain and rule. An empty path is sufficient for a root-only inventory.
- For a deferred question, give the view a `gap` in place of the root, path, grain and rule. State what evidence would let the owner resume.

From the repository root, run the example and then repeat with your authored brief.

```bash
node bin/oes.mjs plan-topology examples/change-trace.topology.json --json
```

The planner selects covering templates for the paths you supplied. It cannot infer the intended path, inspect records or compute a metric. A covering template can expose more terms than the view needs.

Return the brief and plan with a short selection rationale. Explain the rejected alternative, excluded domains, compatibility risks and what would trigger another review. For a deferred question, name the missing evidence and who can resolve it. Keep the answer unknown until then.

Stop here for a strategy request. For implementation, hand the reviewed scope to `ontology-query` for a view contract. If instances are needed, extract and link only authorized records, then use `ontology-verify` to check graph structure and source integrity. Review real-world outcomes separately.

# OES · Ontology Engineering Skills

**OES is the strategy layer for choosing a semantic topology between source records and the views people use to make decisions.** It helps a team agree on what each concept means, where its identity comes from and which relationships a particular question needs.

A warehouse can tell you that a commit mentions a ticket. Should that commit count toward implementation coverage? Which record identifies the person responsible? What would prove that the change reached production? Each question needs a different path through the same data.

## Where OES fits

```mermaid
flowchart BT
  subgraph sources["Warehouse and source systems"]
    git["Commit records"]
    tracker["Ticket records"]
    workflow["Task assignments"]
  end
  subgraph oes["OES · Ontology and topology"]
    commit["Commit"]
    ticket["Ticket"]
    task["Task"]
    person["Person"]
    commit -->|implementsTicket| ticket
    ticket -->|tracksTask| task
    task -->|assignedToPerson| person
  end
  subgraph views["Semantic views"]
    inventory["Commit inventory"]
    coverage["Ticket coverage"]
    assignees["Task assignees"]
  end
  git --> commit
  tracker --> ticket
  workflow --> task
  workflow --> person
  commit -.-> inventory
  ticket -.-> coverage
  person -.-> assignees
```

| Layer | Who decides what |
| --- | --- |
| **Semantic view** | The view owner defines the population, unit of analysis, time window and calculation. |
| **OES** | Domain owners agree on the glossary, identity keys, boundaries, directed paths and evidence required for every link. |
| **Warehouse and sources** | Source owners maintain tables, documents, events, record versions and access controls. |

**Start with the decision.** Work back from a question to the smallest set of concepts and links that can support its answer. Keep independent questions separate. Add a bridge only when removing it would change what can be answered. Leave a question open when the necessary evidence is missing.

## Try it on one snapshot

With Node.js 20+ and no external dependencies, run

```sh
git clone https://github.com/philngt/oes.git
cd oes
node bin/oes.mjs plan-topology examples/change-trace.topology.json
```

The [example brief](examples/change-trace.topology.json) describes a release review. Compare the paths against the [synthetic records](examples/sources/cross-domain.md).

| Question | Topology | Expected result in this fixture |
| --- | --- | --- |
| How many commits are in scope? | **Bounded** to Engineering | Two commits, including one with no declared ticket |
| What share explicitly declare a ticket implementation? | **Bridge** Engineering to Planning | **1 of 2**. C1 declares a link. C2 merely mentions a ticket. |
| Who is assigned to the tracked task? | **Extend** the path into Delivery | The assignment identifies P-BINH. A second person has the same name. |
| Which commits reached production? | **Defer** until Operations supplies deployment evidence | Unknown |

The CLI checks the paths you specify, selects a covering template for each view and flags where a join could multiply rows. Add `--json` for the glossary, source mappings, relation meanings and cardinalities. The [fixture tests](tests/topology-example.test.mjs) demonstrate the answers separately. The planner does not query your data or compute metrics.

**[Design your own topology](docs/topology-strategy.md)** · [Warehouse example](docs/topology-strategy.md#warehouse-example) · [Guide for agents](skills/ontology-select/SKILL.md)

## From design to evidence

A **topology** chooses the paths in scope. The **ontology** defines what each type and relation means. An **instance graph** records specific assertions, their status and their sources. A design review can finish before any instances are collected.

| Need | Start here | Output |
| --- | --- | --- |
| Choose boundaries and compare alternatives | [ontology-select](skills/ontology-select/SKILL.md) | A decision, view-specific paths, gaps and reasons to revisit |
| Define or reconcile terms | [Template contracts](docs/template-contracts.md) and [authoring guide](docs/template-authoring.md) | Versioned `oes/v1` templates |
| Connect actual records | [Source adapters](adapters/README.md) and [evidence policy](docs/evidence-policy.md) | `oes.graph/v1` assertions with stable IDs and provenance |
| Check evidence | [Exact local source checks](docs/evidence-checking.md) and [Git demo](demo/README.md) | Diagnostics on structure, full-line excerpts and hashes |
| Use checked evidence in agent context | [contextd integration](docs/contextd-integration.md) | Workspace-scoped context selected by [contextd](https://github.com/philngt/contextd) |

The registry includes [shared identities](templates/agents/ontology.json), [knowledge](templates/knowledge-evidence/ontology.json), [software](templates/software-system/ontology.json), [workflows](templates/workflow-process/ontology.json), [people](templates/people-relationship/ontology.json) and [cross-domain bridges](templates/cross-domain/ontology.json). Each can serve many views. A view only needs the terms on its reviewed path.

## Use with an agent

Try this request with the [12 skills](skills/README.md).

> We want to report retained revenue by SKU. Orders have many lines and many refunds. Refunds identify the order only. Compare the possible paths, show what we can safely report today and explain what information is missing.

| Host | Install from this repository |
| --- | --- |
| Claude Code | `claude plugin marketplace add philngt/oes` then `claude plugin install ontology-engineering-skills@oes` |
| Codex | `codex plugin marketplace add philngt/oes` then `codex plugin add ontology-engineering-skills@oes` |
| Antigravity / Agy | `agy plugin install https://github.com/philngt/oes` |

See [installation and host support](docs/installation.md). The skills guide an agent or reviewer. They do not crawl source systems or choose business definitions automatically.

## Validate and export

```sh
node bin/oes.mjs templates
node bin/oes.mjs check-template cross-domain
node bin/oes.mjs compile-template cross-domain -o /tmp/cross-domain.json
node bin/oes.mjs check-graph examples/cross-domain.graph.json
node bin/oes.mjs check-evidence examples/cross-domain.graph.json --source-root . --require-hash --warnings-as-errors
node bin/oes.mjs export-jsonld examples/kafka-meeting.graph.json -o /tmp/meeting.jsonld
node bin/oes.mjs export-dot examples/family.graph.json -o /tmp/family.dot

npm test
npm run validate
node bin/oes.mjs check-all --require-hash --warnings-as-errors
npm run demo
```

The demo creates local Git commits from synthetic inputs and rejects a fabricated quotation. Exact excerpts establish what the source says. Verifying the underlying outcome takes independent evidence. The CLI has no inference engine, persistent graph store or warehouse execution service.

Read [architecture](docs/architecture.md), [roadmap](docs/roadmap.md), [compatibility notes](docs/semantic-foundation-compatibility.md), [changes](CHANGELOG.md) and [contributing](CONTRIBUTING.md).

[MIT](LICENSE) © 2026 Ngô Tấn Phúc.

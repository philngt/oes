# OES · Ontology Engineering Skills

**OES is the strategy layer for choosing a semantic topology between source records and the views people use to make decisions.** It helps a team agree on what each concept means, where its identity comes from and which relationships a particular question needs.

**Start with a need and the data you already have.** An agent investigates how the result will be used, examines authorized samples and asks about the decisions that remain unclear. OES then proposes which domains to connect, which paths to keep separate and what evidence is missing. You can begin with a question in your own words.

## First setup or focused analysis?

| Mode | When to use it | What you get |
| --- | --- | --- |
| [Deep initialization](docs/deep-init.md) | Start a project with incomplete requirements. Ask for `/ontology-discover deep` in a compatible host. | A respondent agent answers from authorized documents. OES checks citations, simulates source outages and prepares a baseline with open decisions. |
| [Focused analysis](docs/topology-discovery.md) | Assess a specific need or revisit one change. | A recommended topology, alternatives and data gaps. |

Try the first setup with [saved respondent answers](examples/shop.answers.json) and synthetic data from this checkout.

```sh
node bin/oes.mjs init-topology examples/shop.start.json examples/shop.inventory.json \
  --answers examples/shop.answers.json --source-root .
```

Nine of ten questions have cited answers. The agent leaves the refund allocation rule for Finance to decide. The CLI can also [call a local respondent](docs/deep-init.md#optional-local-respondent-program).

## From a request to a topology

> “We need a report on returns before month end.”

Does Finance want to reconcile payments, or does Merchandising want to identify products that come back? The records show which order a refund belongs to. They say nothing about which product was returned. That difference changes the proposed design.

| What the team needs | What OES finds | Recommendation |
| --- | --- | --- |
| Retained amount by order | Two refunds reference the same order. Order IDs repeat across tenants. | Connect Sales and Finance on tenant plus order ID. Total refunds per order first. |
| Units sold by SKU | Paid lines already contain SKU and quantity. | Keep this view within Sales. |
| Refund amount by SKU | Refunds only identify orders. Joining two lines with two refunds produces four combinations. | Defer attribution and ask Finance for a line allocation record or rule. |

Try the [usage needs](examples/shop.needs.json) against the [sample inventory](examples/shop.inventory.json) with Node.js 20+.

```sh
git clone https://github.com/philngt/oes.git
cd oes
node bin/oes.mjs recommend-topology examples/shop.needs.json examples/shop.inventory.json
```

Add `--json` to see the proposed topology, key coverage, alternatives and rejected paths. The agent prepares the two inputs from the conversation and available sources. The CLI profiles local samples and searches declared references. It needs no prewritten path, template or graph. It does not interpret free text or access a live database.

**[How discovery works](docs/topology-discovery.md)** · [Elicit the need](skills/ontology-discover/SKILL.md) · [Choose a topology](skills/ontology-select/SKILL.md)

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

## Validate a proposed design against an ontology

Once the terms and directed relations are defined, check the proposed paths against the template registry. This example uses a software release review.

```sh
node bin/oes.mjs plan-topology examples/change-trace.topology.json
```

The [example brief](examples/change-trace.topology.json) describes a release review. Compare the paths against the [synthetic records](examples/sources/cross-domain.md).

| Question | Topology | Expected result in this fixture |
| --- | --- | --- |
| How many commits are in scope? | **Bounded** to Engineering | Two commits, including one with no declared ticket |
| What share explicitly declare a ticket implementation? | **Bridge** Engineering to Planning | **1 of 2**. C1 declares a link. C2 merely mentions a ticket. |
| Who is assigned to the tracked task? | **Extend** the path into Delivery | The assignment identifies P-BINH. A second person has the same name. |
| Which commits reached production? | **Defer** until Operations supplies deployment evidence | Unknown |

`plan-topology` checks the paths in a design brief, selects a covering template for each view and flags where a join could multiply rows. Add `--json` for the glossary, source mappings, relation meanings and cardinalities. The [fixture tests](tests/topology-example.test.mjs) demonstrate the answers separately. The planner does not query your data or compute metrics.

**[Design your own topology](docs/topology-strategy.md)** · [Warehouse example](docs/topology-strategy.md#warehouse-example) · [Guide for agents](skills/ontology-select/SKILL.md)

## From design to evidence

A **topology** chooses the paths in scope. The **ontology** defines what each type and relation means. An **instance graph** records specific assertions, their status and their sources. A design review can finish before any instances are collected.

| Need | Start here | Output |
| --- | --- | --- |
| Understand how the answer will be used | [ontology-discover](skills/ontology-discover/SKILL.md) | Usage needs, available evidence and unresolved questions |
| Choose boundaries and compare alternatives | [ontology-select](skills/ontology-select/SKILL.md) | A decision, view-specific paths, gaps and reasons to revisit |
| Define or reconcile terms | [Template contracts](docs/template-contracts.md) and [authoring guide](docs/template-authoring.md) | Versioned `oes/v1` templates |
| Connect actual records | [Source adapters](adapters/README.md) and [evidence policy](docs/evidence-policy.md) | `oes.graph/v1` assertions with stable IDs and provenance |
| Check evidence | [Exact local source checks](docs/evidence-checking.md) and [Git demo](demo/README.md) | Diagnostics on structure, full-line excerpts and hashes |
| Use checked evidence in agent context | [contextd integration](docs/contextd-integration.md) | Workspace-scoped context selected by [contextd](https://github.com/philngt/contextd) |

The registry includes [shared identities](templates/agents/ontology.json), [knowledge](templates/knowledge-evidence/ontology.json), [software](templates/software-system/ontology.json), [workflows](templates/workflow-process/ontology.json), [people](templates/people-relationship/ontology.json) and [cross-domain bridges](templates/cross-domain/ontology.json). Each can serve many views. A view only needs the terms on its reviewed path.

## Trace a name back to its source

The [mentions template](docs/mentions.md) separates a span of text from the entities it may identify. Try a synthetic account record with two people called Lan. See the cited backlinks, the ambiguous signature and a two-hop view of the accounts connected to one employee.

```sh
node bin/oes.mjs mention-view examples/mentions.graph.json examples/mentions.query.json --source-root . --json
```

Only excerpts through the requested line contribute to the view. Unlinked name matches remain suggestions. The command runs locally on a prepared graph and checks the evidence against the supplied snapshot.

## Use with an agent

Try this request with the [13 skills](skills/README.md).

> Help me understand returns. Look at our available reports and data, ask what you need to know about how I’ll use the results, then recommend a topology. Show why you chose it and what would change your recommendation.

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

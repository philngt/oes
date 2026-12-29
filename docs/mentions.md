# Trace a name to a source

Which occurrences already link to the Sales employee? Which other occurrences might refer to that person? Which accounts have a documented connection to the employee at the reader's current position?

Run the example from the repository root with Node.js 20+.

```sh
node bin/oes.mjs mention-view examples/mentions.graph.json examples/mentions.query.json --source-root . --json
```

The [source](../examples/sources/mentions.md), [graph](../examples/mentions.graph.json) and [query](../examples/mentions.query.json) are synthetic. All processing is local. The command consumes an annotated graph. An adapter or reviewer supplies the initial spans, IDs, identity assertions and domain links.

| Evidence | Expected result |
| --- | --- |
| L1 | Two backlinks for Sales employee `p-lan`, one for “Lan” and one for “L”. The account `desk` has its own occurrence. |
| L2 | “L”, “Lan Desk” and the nested “Lan” are unlinked suggestions. No additional account assignment follows. |
| L3 | One pending occurrence with two candidate IDs for people called Lan. Neither attribution enters the index. |
| L4 | Starting at `desk`, one hop reaches `p-lan`. A second hop reveals the inbound relationship from `backup` to the same person. Both arrows retain their original direction. |
| L5 | Hidden from this view, including its vocabulary. The integrity gate still checks the entire input graph. |

## Write the anchors

The opt-in [mentions template](../templates/mentions/ontology.json) extends `agents`. It adds one entity type and two directed relations. Keep stable opaque IDs within an authorized workspace. Use a new source revision for changed material. Never use the spelling as an identity key.

- A `Mention` has a nonblank `surface`, a `kind` of `name`, `alias`, `pronoun` or `other`, and a half-open interval `[begin,end)` of UTF-16 code units in the stored Evidence excerpt. Both ends must lie on grapheme boundaries. Preserve the original punctuation, casing, combining characters and line endings for these offsets.
- Exactly one asserted `locatedIn` points to the containing Evidence and cites just that ID. The Evidence carries the exact line locator, excerpt and source ID. Reuse this anchor for competing alternatives. Overlapping text such as “Lan” inside “Lan Desk” can have distinct anchors. Two representations of the same physical span in overlapping excerpts are duplicates.
- Zero or more `refersTo` edges connect that occurrence to domain entities. Each must cite the anchor. Additional citations must belong to the same source. Give each attribution its own `assertionStatus` and `properties.method` of `declaration`, `rule`, `model` or `review`. A reviewer can record a hypothesis. A model has no special authority. Preserve separate `Claim` lifecycles for statements about events or outcomes.
- The schema checks entity types, cardinality and required properties. The CLI additionally checks the spans, identity targets and anchor citations. A Source, Evidence or another Mention cannot act as the referent. For custom registries that compose this template, use a reviewed domain vocabulary and reserve constraint ID `mentions:anchor`.

## Query a snapshot

```json
{"sourceId":"src","version":"v1","throughLine":4,"root":"desk","depth":2}
```

Supply the exact source ID and version, a nonnegative inclusive line cutoff and a root entity ID. At zero, no excerpt is visible. Depth defaults to one and may be two. The root limits the neighborhood only. An unseen root returns a null root and an empty neighborhood. The backlink index and review queues cover the entire visible portion of the selected source.

The command requires an explicit trusted source directory. It runs structural and [exact local evidence checks](evidence-checking.md) with hashes required and all warnings fatal. Each selected source needs evidence. Any failure suppresses the view, including a skipped remote citation. The diagnostic report and evidence totals concern the entire authorized input. Validate and isolate the workspace **before** issuing a query. A reading position is a display filter, never an access control. Pass only the returned `view` to the reader. Raw graph exports include other revisions, unresolved assertions and future text.

### Read the result

1. `scope` pins the source, revision, digest and cutoff. `evidence` lists visible excerpts. A range crossing the cutoff is fully withheld. All citations for an individual identity or relationship assertion must be visible for that assertion to participate.
2. `backlinks` group occurrences by target ID. One distinct visible target and at least one asserted or verified attribution are required. Competing targets, inferred-only links and unassigned occurrences stay in `pending`. A hyperlink back to a source needs only the evidence ID and offsets. Reverse lookup creates no inverse edges.
3. `suggestions` are hypotheses for currently unlinked positions. Only names and aliases from backlinks seed the matcher. Each target includes one seed occurrence per matched spelling. All support stays in the backlink index. Candidates can overlap. The scanner uses NFC and lowercase per grapheme, preserves accents and checks Latin word boundaries. Japanese substrings may need segmentation or review. It performs no translation, pronoun resolution or relation extraction.
4. `neighborhood` traverses cited domain assertions in either direction. It requires indexed endpoints, asserted or verified status and visible evidence. The built-in example uses `representsPerson`. Parallel directed triples share a display row with separate edge IDs, statuses and citation IDs. Resolve qualifiers such as validity dates on the original assertion. The cutoff limits text visibility, not the historical validity of a fact.
5. Results are in memory and unpaginated. An empty result describes the supplied evidence, not the world. A UI may offer the unresolved items to a local model with visible context only. A proposed attribution still needs an explicit method, citations and review.

### Review, skip and undo

Read the `key` of a pending occurrence. Add a `reviews` array to the query. Choose one of the supplied assertion IDs or pass a null edge ID to skip. For example, with the key returned for L3, use one entry shaped like `{"key":"<returned key>","edgeId":"ref-sales"}`. Removing the entry restores the pending item. The decision appears in `decisions` with the original alternatives. It cannot change source claims, teach the matcher or enable graph traversal. Literal suggestions have no assertion IDs. To review them through this mechanism, first have an adapter record a cited candidate edge.

Keys bind the source revision and digest, occurrence, assertion IDs, statuses, methods, stable target IDs and types, and cited locations. New alternatives or changed evidence require review again. Stale, repeated, missing or out-of-scope choices reject the request. Persist reviews separately per user, workspace and revision. Issue a new identity ID if its meaning changes.

## Reuse across queries

The CLI starts fresh. In a trusted Node host, keep one `createMentionView()` instance per isolated workspace. Run `validateGraph`, then `validateMentionAnchors` and `validateEvidence` with `requireHash: true` on every new input. Stop on any diagnostics. The projection alone assumes those checks have succeeded.

```js
import {createMentionView} from './lib/mentions.mjs';
const render = createMentionView();
const first = render(checkedGraph, query);
const next = render(checkedGraph, {...query, depth: 1});
// For the same scope and vocabulary, next.view.rescanned is zero.
```

Only literal match positions are cached in process. Each scan depends on source ID, version, visible vocabulary, evidence ID and excerpt text. A different spelling list invalidates all scans. A changed excerpt alone invalidates its own scan. Moving the cutoff back drops hidden entries. IDs, decisions, backlinks and traversal are rebuilt each time. Discard the instance on access revocation. The view rewrites no files and has no model or network dependency.

## Compatibility

Existing graphs and templates need no migration. To opt in, compose the template, resolve name collisions explicitly, add cited occurrences and pin source versions. Retain the original graph and decisions separately for rollback. Consumers that only support the prior vocabulary can continue reading the original snapshot. The domain-independent engine remains unchanged.

The design draws on [Obsidian backlinks](https://obsidian.md/help/plugins/backlinks), [aliases](https://obsidian.md/help/aliases) and [Graphify's provenance and ambiguity model](https://github.com/Graphify-Labs/graphify/blob/v8/docs/how-it-works.md). OES retains its own [evidence policy](evidence-policy.md). See the [view tests](../tests/mentions.test.mjs), [Unicode cases](../tests/alias-scan.test.mjs) and [traversal cases](../tests/neighborhood.test.mjs).

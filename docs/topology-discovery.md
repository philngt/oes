# From a request to a recommended topology

> “We need to understand returns before month end.”

Start with the action this report will change. Finance may be reconciling payments, while Merchandising may want to identify products that come back frequently. Those decisions require different observations. The user can start with that sentence alone. OES can investigate without a prewritten path, ontology template or instance graph.

For a first project assessment, [deep initialization](deep-init.md) adds a respondent agent, source checks and dependency analysis.

## Investigate before asking

1. Use [ontology-discover](../skills/ontology-discover/SKILL.md) to inspect authorized reports, queries, source definitions and representative records. Identify who acts on the answer, how often and what a wrong answer would cost.
2. Trace one real example and one misleading match. Verify what one row represents, which identifiers are unique within a tenant and whether the snapshot covers the decision window.
3. Ask about the distinction that would change the design. For example, “The refund records identify the order. Do you need the balance for each order or the refund for each product?” If the answer is reconciliation, check whether a March request settled in April belongs in the March or April report.
4. Separate source observations, business decisions and open assumptions. Use [ontology-select](../skills/ontology-select/SKILL.md) to compare candidate sources and paths. Return a recommendation for each question, including any missing link and who can resolve it.

The agent interprets ordinary language and prepares the inputs. The CLI analyzes structured needs and local tabular samples. It does not parse the user's prose, connect to a warehouse or execute a metric.

## Try the shop example

Run from the repository root with Node.js 20+.

```sh
node bin/oes.mjs recommend-topology examples/shop.needs.json examples/shop.inventory.json --json
```

The [needs](../examples/shop.needs.json) describe the questions. The [inventory](../examples/shop.inventory.json) describes the available sources. Keep them separate so the same question can be tested against a new snapshot, or a new question against the same data.

### Usage needs

Set `apiVersion` to `oes.needs/v1`. Give the overall `decision` and a nonempty `needs` array. Start each entry with a unique `id` and a `question`. Leave unresolved details for clarification instead of guessing.

| Field | How the agent derives it |
| --- | --- |
| `owner` | Identify who can decide the meaning of the result. |
| `subject` | Name the base concept at which the facts must be attributable. A report grouped by SKU can start at `OrderLine`. |
| `requires` | Map each required business term to `lookup`, `sum`, `count` or `list`. For units by SKU, use `{"sku":"lookup","units":"sum"}`. |
| `rule` | Record the reviewed population, exclusions, time window and calculation assumptions. This text guides review. It does not filter the rows. |

### Available data

Set `apiVersion` to `oes.inventory/v1`. Each entry in `sources` describes one source at a particular revision.

| Field | What to record |
| --- | --- |
| `id`, `concept`, `domain`, `source` | A unique source ID, what a row represents, who owns its meaning and a traceable snapshot locator. |
| `key` | An ordered list of identifying columns. Include every component that scopes identity, such as `["tenant_id","order_id"]`. |
| `fields` | Map business terms to local columns, such as `{"settledRefundAmount":"amount"}`. Confirm from the source definition that these rows are already settled. |
| `references` | Optional declarations from the source schema. Each gives the parent source ID in `to` and child `columns` in the order of the full parent key. |
| `rows`, `available` | Supply an array of authorized sample objects. For an inaccessible source, set `available` to `false` and supply `rows: []`. |

Minimize input data and preserve key relationships when redacting. Check permissions before exporting a sample. Record how the sample was selected, the cutoff and the refresh delay. A field named `date` might mean request time, settlement time or ingestion time. Resolve the distinction against the source owner. The synthetic shop assumes aligned month-end snapshots and a single currency.

## Read the evidence behind the choice

Both tenants have order 42. In the first tenant two refunds point to that order. Neither refund identifies a line. The second tenant has no matching refund in the sample. A child reference points to one parent, while following it from the parent can return many children.

| Need | Decision supported by this sample |
| --- | --- |
| Retained amount by order | Connect Sales orders to Finance refunds. Total refunds by the full order key before subtracting them once. Preserve orders with no match. Confirm refund coverage before treating an absent match as zero. |
| Units by SKU | The paid lines already supply SKU and quantity. Keep the view within Sales and omit the refund records. |
| Refund amount by SKU | Defer line attribution. Joining the first order's two lines to its two refunds would yield four combinations. No record identifies which line should absorb either amount. |

**What would change the choice?** If Finance supplies reviewed line allocations, inspect their references to both refunds and lines. Check that allocations sum to each refund within the tenant and currency. Add the allocated amount as a distinct term and rerun the product question against the revised inventory.

Sample counts describe the supplied rows. A clean sample cannot prove that every production key is unique or that the sources agree on meaning. Before adopting a recommendation, test missing matches, duplicated identifiers and late records with the view owner. Follow the [evidence policy](evidence-policy.md) for instance assertions.

After mapping the selected concepts and directed relations to [template definitions](template-contracts.md), express the reviewed paths in a [topology brief](topology-strategy.md) and run `plan-topology`. Traversing a foreign key backwards does not create an inverse assertion in a graph.

## Selection rules

1. Profile the supplied rows. Match composite keys in order and preserve value types. Empty samples, inaccessible sources, duplicate or missing identities, and incomplete or unmatched references cannot support a recommendation through that route. A required column must be populated throughout its sample. A sum requires numeric values.
2. Explore paths from each available source representing the requested subject. Follow declared references towards a parent or its children. A lookup needs at most one match. A list can collect children. Count and sum cannot repeat a parent's measure across child rows. Reject paths that try to allocate between siblings through a shared parent.
3. Combine routes for **all** required terms. Count shared steps once. Prefer fewer steps that can multiply rows, then fewer domain crossings, then fewer total steps. This order prioritizes preserving the unit of analysis. Aggregate each child measure independently before combining it with other measures. Keep unmatched root records visible.
4. If the best designs tie, ask which source or role is authoritative. If no design works, identify the missing reference or data. Matching values under same-named key columns can suggest a question for the owner. Only a reviewed reference can make that path eligible.
5. Keep the review bounded. Search simple paths without revisiting a source, up to 512 paths per root and 512 combined designs per question. If the limit is exceeded, narrow the source set and rerun. A self-reference or recursive hierarchy requires separate review.

## Read the JSON result

The report includes sample counts and source metadata. It omits raw rows. Keep sensitive details out of identifiers and authored questions as well.

- `recommendation.topology` contains the selected sources and child-to-parent links, each traced to the views that need it. Independent questions do not create joins.
- `profiles` and `references` describe the supplied inventory, including unused sources. Reference counts distinguish matched child rows, distinct matched parents, missing keys, unmatched keys and maximum observed children. These counts describe the sample only.
- `views` gives each question a status. A `recommended` view includes its root, routes, cost, safeguards and alternatives. Each step records the traversal direction and a zero-based index into `references`. A `clarify` view needs a decision or narrower scope. A `deferred` view lacks a usable route. Look at `rejected`, `questions` and any unconfirmed `leads`.
- Exit 0 means the assessment ran. Check each status before using a design. Malformed contracts exit 1. Invocation and file errors exit 2.

The sample checker cannot determine whether two sources use the same definition, whether a snapshot is complete or whether an allocation is legitimate. The agent and source owners must resolve those points before relying on the recommendation.

# Choosing a semantic topology

**A topology is the set of concepts and directed relationships a question needs, grouped by the domains responsible for their meaning.** The glossary defines each term. Together they let a reviewer trace a proposed answer back to the records that could support it.

A topology decision can precede data access. A team can agree that a task assignment needs a stable person ID while it still lacks permission to read the directory. Record that gap before publishing a view.

If you have a goal and available data, start with [discovery and recommendation](topology-discovery.md). Use this guide to evaluate the proposed topology and check its paths against registered ontology terms.

## Start at the view and work back to the sources

1. **State the decision.** Who acts on the answer? Which distinction would change that action? Write one question and one misleading answer the design must prevent.
2. **Fix the grain.** Describe one result, its time window and its population. Decide how to handle repeated matches, missing data and zero denominators with the view owner.
3. **Locate authority.** For each term identify its domain, definition, source revision, key scope and access boundary. Record conflicts even when two tables use the same column name.
4. **Choose the path.** Walk from the root concept through named relations in their declared direction. For each step name the evidence that would support an instance. Remove the step and ask which part of the answer becomes impossible. If nothing changes, leave it out.
5. **Challenge the choice.** Try a missing match, two matches, a false match and a contrary source. Record the rejected alternative, the residual risk, who can resolve it and the event that should reopen the decision.

| Situation | Choice | What to publish |
| --- | --- | --- |
| One domain can answer | Bounded | A view scoped to its own terms, even if records come from several tables |
| Separate questions can be answered locally | Independent | Separate views with their own keys and no join between them |
| One answer needs a connection between domains | Bridged | A directed path with identities, evidence requirements and a rule for repeated rows |
| Authority, identity, permission or meaning is unresolved | Deferred | An owner, an explicit gap and a condition for resuming |

Choose independently for each question. A dashboard with three cards does not imply a join between all their sources. A shared vocabulary can support several independent views.

## Warehouse example

Take a single shop snapshot at the reporting cutoff, with all amounts in the same currency. It contains one paid order worth 100 with two order lines and two settled refunds worth 10 and 5. Finance needs the amount retained for the paid order as of the reporting cutoff. A product manager needs units sold by SKU.

| Warehouse records | OES interpretation | View decision |
| --- | --- | --- |
| `orders(tenant_id, order_id, paid_amount)` | Sales owns Order. The key is tenant plus order ID. | Count the payment once per order. |
| `order_lines(tenant_id, order_id, line_id, sku, quantity)` | Sales owns OrderLine. Each line belongs to one order. | Units by SKU can use the lines alone when the population is already restricted to paid orders. |
| `refunds(tenant_id, refund_id, order_id, state, amount)` | Finance owns Refund. Each refund references an order within the same tenant. Several refunds can reference the same order. | Sum settled refunds through the cutoff at order grain before subtracting. |

The Finance view needs the Order–Refund connection. Joining both child tables directly would produce four rows and count each refund twice. Under the stated rule, Finance expects **100 − (10 + 5) = 85**. Exclude OrderLine from this view. Keep the SKU view independent.

A new request for **retained amount by SKU** changes the decision. The order-level refund has no line allocation. Defer that view until Finance supplies a reviewed allocation rule or a refund-to-line record. A shorter path through the order ID cannot establish that allocation.

The [shop example](topology-discovery.md) runs this discovery against tabular samples without a template. To validate a subsequent ontology brief, [define the retail vocabulary](template-authoring.md) and its evidence rules in your own registry. The release example below uses the bundled templates.

## Run a release review

With Node.js 20+ from the repository root, run

```sh
node bin/oes.mjs plan-topology examples/change-trace.topology.json
node bin/oes.mjs plan-topology examples/change-trace.topology.json --json
```

The [brief](../examples/change-trace.topology.json) describes four questions about [one synthetic snapshot](../examples/sources/cross-domain.md). The decisions below explain why the paths differ.

| View | Required scope | Counterexample or limit |
| --- | --- | --- |
| Commit inventory | Engineering owns Commit. An empty path selects only that type. | Starting from ticket declarations would drop unlinked commits from the denominator. |
| Ticket coverage | Engineering and Planning share the `implementsTicket` bridge. Count each commit once. | C1 makes a declaration at [L29](../examples/sources/cross-domain.md#L29). C2 only mentions a ticket at [L33](../examples/sources/cross-domain.md#L33). The fixture gives **1 of 2**. This measures declarations. |
| Task assignees | Follow the declared ticket to its tracked task, then to the person assigned. | Two people share a name. Only the stable ID in the [assignment](../examples/sources/cross-domain.md#L21) identifies the assignee. |
| Production deployments | Operations must supply a release observation tied to the deployed revision. | A commit changing a service leaves the production answer unknown. No deployment count is reported. |

The [fixture tests](../tests/topology-example.test.mjs) demonstrate the consumer's expected results, including a duplicate assertion and a missing bridge. The planner itself reads only the brief and template registry.

## Author a brief

Use `apiVersion: "oes.topology/v1"` in a JSON object. Fields are required unless marked optional. Use nonempty strings without surrounding whitespace for text. Field names are case sensitive.

| Field | Contract |
| --- | --- |
| `decision`, `revisitWhen` | State what action depends on the answer and what will reopen the design. |
| `concepts` | Map each entity type to `domain`, `source` and `key`. Domain is the business boundary. Give a versioned source locator and the identity scope. |
| `links` | Map each relation name to concrete `from` and `to` concept names and a `basis` describing acceptable evidence. Use an empty object when no links are needed. |
| `views` | Nonempty list. Each view has a unique `id`, an `owner` and a `question`. |
| Planned view | Add `root`, `path` (ordered relation names), `grain` and `rule`. Use `[]` for a root alone. Optionally name a covering `template` explicitly. |
| Deferred view | Supply only `gap` alongside the three common fields. Describe the missing input and how to resolve it. |

The planner checks that selected terms and their parent types have descriptions and consistent definitions across views. Each brief uses one binding per concept and relation name and one forward path per planned view. Use separate briefs for conflicting meanings. Split multi-path analyses into separately reviewable paths and document their reconciliation in the consuming view. The planner cannot check that reconciliation.

## How to read the plan

- OES compiles the registry and finds templates containing all types and relations used by a view. It drops descendants when a parent already covers the path. For unrelated candidates, review the meanings and set `template` explicitly. Missing vocabulary requires a reviewed [template change](template-authoring.md) or a deferred question.
- OES checks path continuity and the compiled domain and range, including subtypes. It never inserts a reverse edge. The projected `glossary` and `steps` include only selected terms. Inheriting a broader schema does not authorize a broader query.
- The authored domains determine `bounded` or `bridged`. Each cross-domain step has `bridge: true`. A `fanOut` flag marks a step that allows multiple targets. Check that the grain survives that step. Independent views stay separate, even if a compiled template contains links between them.
- A valid report has `passed: true` and a `plan`. Inspect each view's `status`. A `deferred` entry has no executable path. Exit 1 signals a brief validation error and suppresses the plan. Exit 2 signals an invocation, file, JSON or compilation error.
- Only the selected paths are checked against templates. Source references, keys, evidence criteria, grain and metric rules are descriptive. Review them with their owners. The CLI does not read a warehouse, discover a path from prose, verify permissions or calculate a metric.

Commit the brief with the selected registry revision. Review changes in ownership, identity, population, relationship meaning or cardinality with the affected view owners. Test representative records before rollout. A changed formula can stay in a semantic view when its terms and path still hold.

When actual assertions are needed, use [graph validation and exact source checks](evidence-checking.md). An instance still needs its own evidence. A planner's `basis` field cannot serve as an evidence ID or as proof of a real-world outcome.

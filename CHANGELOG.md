# Changelog

## Unreleased — evidence-backed mentions

- Add an optional [mentions template and local view](docs/mentions.md) with exact span checks, reverse links, literal alias suggestions and a separate queue for competing identity assertions.
- Filter by source revision and line cutoff before traversal, preserve individual citations on grouped links and support reversible, snapshot-bound review choices. Existing templates and graph versions stay unchanged.

## Unreleased — deep initialization

- Add a read-only interview respondent as the thirteenth skill. The interviewer asks for evidence, keeps unsupported decisions open and can follow up on data gaps.
- Add `init-topology` for [deep discovery](docs/deep-init.md). Bind answers to the input snapshot, check cited lines and hashes, compare source outage scenarios and write an optional new baseline.
- Include a replayable synthetic interview. The existing recommendation and template planning commands remain available independently.

## Unreleased — semantic topology strategy

- Investigate the intended use and the available data with `ontology-discover`. Use `ontology-select` to generate and compare designs before writing a topology brief.
- Add [recommend-topology](docs/topology-discovery.md) for structured usage needs and local tabular samples. Profile scoped keys, evaluate paths and propose only the connections each decision needs. Surface ties, rejected alternatives and missing evidence.
- Add optional `oes.topology/v1` briefs and `oes plan-topology` for template selection, path checks, projected glossaries, domain boundaries and row multiplication risks.
- Include the synthetic release review and test its view rules against the existing cross-domain snapshot. `check-all` now checks bundled topology briefs alongside templates and graphs.

Graph and template formats, plugin identities and version numbers are unchanged. Existing consumers need no migration.

## Unreleased — semantic foundation

- Define the meaning of all 48 existing relations while retaining their names, endpoints and cardinalities.
- Add the shared `agents` template for Actor and Person, fixing the workflow/people composition collision without relaxing the compiler.
- Add six evidence-bearing relations: `representsPerson`, `statedIn`, `decidedBy`, `realizedAsTask`, `tracksTask`, `motivatesPolicy`.
- Declare optional string Source metadata `sha256`, `version` and `retrievedAt`; document the distinction between string validation and source/hash integrity.
- Add a static synthetic cross-domain fixture and bounded competency-question tests, including negative attribution, identity and missing-link controls.
- Document semantic contracts, downstream compatibility, upgrade and rollback. Existing relation renames, required-name changes, reasoning and a Product Graph importer are not part of this update.

Core and the five existing template metadata versions become `0.2.0`; the new agents template starts at `0.1.0`. Package/plugin version and wire-format versions are unchanged. See [compatibility and migration notes](docs/semantic-foundation-compatibility.md), especially copied definitions and previously untyped Source metadata.

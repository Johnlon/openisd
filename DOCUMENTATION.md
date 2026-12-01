# Documentation index

## Start here

| Document                                                           | What it covers                                                                   |
|--------------------------------------------------------------------|----------------------------------------------------------------------------------|
| [README.md](README.md)                                             | What OpenISD is, and how to run it                                               |
| [ARCHITECTURE.md](ARCHITECTURE.md)                                 | Layers, domain model, solving, state, formats, coupling rules, testing, WinISD comparison |
| [RESEARCH.md](RESEARCH.md)                                         | The theory, what WinISD is built on, WinISD's measured behaviour, probing and goldens |
| [OPENISD_WINISD_GAPS_AND_BUGS.md](OPENISD_WINISD_GAPS_AND_BUGS.md) | Open behaviour differences from WinISD                                           |
| [FEATURES.md](FEATURES.md)                                         | What ships, and what is planned                                                  |
| [BACKLOG.md](BACKLOG.md)                                           | Agreed work not yet started                                                      |
| [bugs/](bugs/)                                                     | Known open bugs                                                                  |
| [TESTING_STRATEGY.md](TESTING_STRATEGY.md)                         | How the app is tested                                                            |
| [CONTRIBUTING.md](CONTRIBUTING.md)                                 | How to contribute                                                                |
| [RELEASES.md](RELEASES.md)                                         | Every release: stamp, date, commit, links, notes                                 |
| [RELEASING.md](RELEASING.md)                                       | How a snapshot build, a release and a rollback happen                            |

The decision ledger is the one inbox, `/home/john/work/winisd/questions.yml` (openisd's items are the QO ones),
outside every repo. `inbox.py` reads and writes it.

## Specifications

| Document                                             | What it covers                                                          |
|------------------------------------------------------|-------------------------------------------------------------------------|
| [docs/spec/SPEC_ENGINE.md](docs/spec/SPEC_ENGINE.md) | What the engine computes, and its formulas                              |
| [docs/spec/SPEC_UI.md](docs/spec/SPEC_UI.md)         | What the UI presents                                                    |
| [docs/FIELD_REFERENCE.md](docs/FIELD_REFERENCE.md)   | Every field: meaning, unit, and the source of its definition            |

## Design

| Document                                                                     | What it covers                                           |
|------------------------------------------------------------------------------|-----------------------------------------------------------|
| [docs/design/WINISD_SCHEMA.md](docs/design/WINISD_SCHEMA.md)                 | The `.wdr` and `.wpr` formats, reverse-engineered        |
| [docs/design/CLAUDE_REVIEW.md](docs/design/CLAUDE_REVIEW.md)                 | Claude reviews every pull request and its baseline pictures; advisory; how to switch it off |
| [docs/design/WDR_LOGIC.md](docs/design/WDR_LOGIC.md)                         | How `.wdr` files are loaded and saved                    |
| [docs/design/STATE_MODEL.md](docs/design/STATE_MODEL.md)                     | Dialog drafts, commit and cancel rules                   |
| [docs/design/REACTIVITY.md](docs/design/REACTIVITY.md)                       | How domain changes reach Vue                             |
| [docs/design/BROWSER_STORAGE_KEYS.md](docs/design/BROWSER_STORAGE_KEYS.md)   | Every browser storage key                                 |
| [docs/design/PERSISTENCE_NAMING_AND_PLACEMENT.md](docs/design/PERSISTENCE_NAMING_AND_PLACEMENT.md) | Repository naming and placement rules      |
| [docs/design/MY_DRIVERS_STORAGE_FAILURES.md](docs/design/MY_DRIVERS_STORAGE_FAILURES.md) | How a corrupt My Drivers entry is handled  |

Other files in [docs/design/](docs/design/) record individual rulings and proposals.
Superseded ones are in [docs/design/_archive/](docs/design/_archive/).

## Research

| Document                                                                           | What it covers                                            |
|------------------------------------------------------------------------------------|-------------------------------------------------------------|
| [docs/research/REFERENCES.md](docs/research/REFERENCES.md)                         | Literature, oracles and cross-check tools                 |
| [docs/research/VENTED_ALIGNMENT_FORMULAS.md](docs/research/VENTED_ALIGNMENT_FORMULAS.md) | WinISD's vented alignments, recovered and validated  |
| [docs/research/CHART_REVIEW_WINISD_VS_OPENISD.md](docs/research/CHART_REVIEW_WINISD_VS_OPENISD.md) | The chart review: every chart, WinISD against OpenISD. Refresh it after every calculation change |
| [docs/research/WINISD_PARITY.md](docs/research/WINISD_PARITY.md)                   | Field-by-field UI parity, part 2 verified 2026-08-13; superseded by the gap list |
| [docs/research/COMPETITIVE_LANDSCAPE.md](docs/research/COMPETITIVE_LANDSCAPE.md)   | Other tools in this space                                 |
| [docs/winisd_helpfiles/](docs/winisd_helpfiles/)                                   | WinISD's own help                                         |
| [docs/images/winisd/](docs/images/winisd/)                               | WinISD's screens                                          |
| [docs/samples/](docs/samples/)                                                     | Sample `.wdr`/`.wpr` files WinISD wrote                    |

The WinISD reverse-engineering work lives in the sibling `winisd_research` repository; see
[RESEARCH.md](RESEARCH.md#winisd-behaviour-research).

## Images

- Images live in `docs/images/<topic>/`, named in kebab-case after what they show
  (`docs/images/winisd/filters-tab-edit-highpass.png`). README images: `docs/images/` and
  `docs/images/app/`. WinISD's captures: `docs/images/winisd/`. WinISD's own help files keep their
  images beside the HTML in `docs/winisd_helpfiles/`.
- An image no doc or code mentions is deleted, not kept.
- Tests never write images into the tracked tree. Screenshot recorders live in `scripts/research/`
  and write to `build/`.

## Plans

Plans are in [docs/plans/](docs/plans/). Finished or superseded plans are deleted, not archived.

| Plan | Purpose |
|------|---------|
| [PLAN_20261010_HIGH_FIDELITY_EXTRACTION.md](docs/plans/PLAN_20261010_HIGH_FIDELITY_EXTRACTION.md) | High-fidelity driver extraction and a strict transfer file |
| [PLAN_MULTI_BOX.md](docs/plans/PLAN_MULTI_BOX.md) | A project holds a collection of boxes |
| [PLAN_20261115_DRIVER_SEARCH.md](docs/plans/PLAN_20261115_DRIVER_SEARCH.md) | Driver library search: size, sort, brand, impedance, enclosure (#516) |
| [PLAN_20261116_PASSIVE_RADIATOR_EDITOR.md](docs/plans/PLAN_20261116_PASSIVE_RADIATOR_EDITOR.md) | Passive radiator Select / Info / Edit as the driver's; one editor, both skins (T840, QO946.c115-c120) |
| [PLAN_20261118_SAVE_AND_UNDO.md](docs/plans/PLAN_20261118_SAVE_AND_UNDO.md) | Save, sync and undo: sync the whole project, Save as a shared checkpoint, then undo history and snapshots (QO946.c248-c249) |
| [PLAN_20261201_SINGLE_ROUTE_DRIVER_FIGURES.md](docs/plans/PLAN_20261201_SINGLE_ROUTE_DRIVER_FIGURES.md) | One calculation route for drivers: starting set, strict route order, moving red dots, What-if opening state (QO2260, QO2259) |
| [PLAN_20261009_APP_WORK.md](docs/plans/PLAN_20261009_APP_WORK.md) | Outstanding app work |
| [PLAN_20261009_CONSOLIDATED.md](docs/plans/PLAN_20261009_CONSOLIDATED.md) | Consolidated plan for all agents |

## Records

- [bugs/](bugs/): one file per defect, with symptom, evidence, cause, fix and verification.
  Closed records are in [bugs/archive/](bugs/archive/).
- [docs/LOG.md](docs/LOG.md): change log.
- [docs/handover/](docs/handover/): session handovers. Superseded ones are in
  [docs/handover/_archive/](docs/handover/_archive/).
- [docs/_archive/](docs/_archive/): superseded documents, including the previous architecture
  document, old code-review notes and the retired `openspec` tree.

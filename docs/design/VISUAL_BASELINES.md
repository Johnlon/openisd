# Visual baselines

The visual browser spec compares screenshots against the PNGs in its snapshot
directory. Screen definitions live in `packages/ui/test/visual/screens.ts`.
Playwright compares every pixel, disables animations and hides the caret at
capture time. The browser and fonts used to generate a baseline must match the
environment that compares it.

Run `bash scripts/visual/local-retake.sh <new evidence directory>` in the
working checkout to refresh references locally. Use a durable directory
outside the checkout. To verify pictures already reviewed, pass their
directory as the second argument. The runner keeps the existing references
in Git intact and runs all screenshot comparisons with zero pixel tolerance
against the proposed references. Skipped tests fail verification.

On success, `pictures/` contains the changed PNGs stamped with the local
run ID. The evidence directory also contains the exact source commit, source
and image hashes, and the test logs. Copy the approved PNGs into the
reference directory with their reasons and record the approved picture
hashes. The redraw check below still applies.

## A redrawn picture is listed and approved

`node scripts/visual/redraw-check.mjs --base <rev> --head <rev> --reasons packages/ui/test/visual/redraws.txt --approved <approved list>`
fails for every picture in a `*-snapshots/` folder that is added, changed or deleted in the range unless:

- it has exactly one line in `packages/ui/test/visual/redraws.txt`, committed in the same range:
  `<picture path><TAB><reason>`;
- the approved screen-change list has a line for that picture with the sha256 of the committed bytes (`deleted` for a
  removed picture): `<picture path><TAB><sha256><TAB><what changed on screen>`. A missing list counts as empty.

The check compares committed bytes, not pixels. `scripts/test/redraw-check.test.sh` proves each refusal.

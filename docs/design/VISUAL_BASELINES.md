# Visual baselines

The visual browser spec compares screenshots against the PNGs in its snapshot
directory. Screen definitions live in `packages/ui/test/visual/screens.ts`.
Playwright compares every pixel, disables animations and hides the caret at
capture time. The browser and fonts used to generate a baseline must match the
environment that compares it.

The visual-retake workflow draws the baselines, runs the spec again to verify
they are reproducible, and returns the changed PNGs. It stamps each image with
the run ID in a PNG text chunk. The artifact includes hashes for the returned
images and for the source paths listed in `scripts/visual/sources.txt`.

## A redrawn picture is listed and approved

`node scripts/visual/redraw-check.mjs --base <rev> --head <rev> --reasons packages/ui/test/visual/redraws.txt --approved <approved list>`
fails for every picture in a `*-snapshots/` folder that is added, changed or deleted in the range unless:

- it has exactly one line in `packages/ui/test/visual/redraws.txt`, committed in the same range:
  `<picture path><TAB><reason>`;
- the approved screen-change list has a line for that picture with the sha256 of the committed bytes (`deleted` for a
  removed picture): `<picture path><TAB><sha256><TAB><what changed on screen>`. A missing list counts as empty.

The check compares committed bytes, not pixels. `scripts/test/redraw-check.test.sh` proves each refusal.

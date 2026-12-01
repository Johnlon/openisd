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

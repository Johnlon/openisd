/** The storage layout: ONE integer that alone decides whether a build can read the browser store.
 *
 *  Layout 1 is `main` before T055. Layout 2: in-store records no longer carry their own version. Layout 3: every stored project text carries its own durable id. Layout 4: stored projects, drivers and passive radiators carry `schemaVersion`. Layout 5: stored projects, drivers and passive radiators are in the slim model (no readings, origin, quality or sku grounds; QO395). Layout 6: stored projects are at data version 5 (a project's `wiring` is the wiring of its driver's coils, QO941).
 *  Layout 7 stores schema-version-7 records with separate excursion convention fields.
 *  Layout 8 stores a driver's calculated Mmd (moving mass without air load), marked C.
 *  Bump this when a loader would read or write a stored record
 *  differently; the bump comes with a migration step in `repos/layoutSteps.ts` and a new
 *  golden dump per case (`test/goldens`). Swapping between builds of one layout is silent. */
export const STORAGE_LAYOUT = 8;

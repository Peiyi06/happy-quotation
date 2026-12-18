# Hotel Library rollout

## Behavior

- Staff can search by partial hotel name, city or stored media alias and explicitly select the property. All hotel details and up to five existing registered photos populate; Stay Nights remains untouched.
- A successful itinerary save inserts new name + city entries. Existing entries are never overwritten unless the employee selects a library record and checks **Update shared Hotel Library when saving**. Concurrent changes report a conflict; select the current record again before updating.
- Name/city identity changes are treated as a different entry. Case/whitespace-insensitive name + city keys prevent ordinary duplicates. Historical imports prefer the most complete saved record, then newest; no automatic fuzzy identity merging.
- Existing itinerary snapshots stay independent. Hotel photo matching outside the Hotel Library is now an explicit action to avoid changing a saved itinerary unintentionally. Media files remain in the established Travel Media Library; unregistered photos aren't copied to the profile and will generate a sync warning.
- All active staff may search/update the shared hotel catalogue. The backing schema is private and RPCs verify existing staff sessions. An itinerary is saved even if the separate library synchronization fails.

## Production rollout (not yet applied)

1. Review and apply `hotel-library.sql` to the quotation system's Supabase database via an approved migration. The SQL is additive and idempotent; it backfills the catalog without updating existing itineraries or travel media. Run Supabase security/performance advisors and check the private schema is inaccessible from direct Data API calls.
2. Verify catalog count and query results using a valid staff session, plus unauthorized session rejection. Check the correct project and never expose staff tokens.
3. Deploy the matching application's branch. Verify search and save in a test itinerary; check a pre-existing saved itinerary is unchanged. The original app can still run on this schema if application rollback is required.

## Isolated regression test

From the repository root: install the optional test dependency locally (no application dependency changes), then run:

```sh
npm install --no-save --package-lock=false @electric-sql/pglite@0.6.3
node scripts/test-hotel-library.mjs
npm run audit:css
npm run build
```

The database test uses synthetic in-memory tables and no production connection. Do not run fixtures on production.

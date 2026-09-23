# Continue here: penny deals and ZIP 28546

Last work: September 18–19, 2026. The owner asked to stop this pass, publish the working changes, and leave this handoff. The broader improvement goal is unfinished; resume from the current worktree rather than restarting.

## What this pass adds

- A dedicated Home Depot / all-store **1¢ Penny finds** section on the home page, sidebar shortcut, and one-cent watch link in every store directory row.
- Research-backed coverage for Home Depot, Dollar General, Dollar Tree and pOpshelf; exact-price watches for other stores. Two-cent markdowns and conditional penny promotions are not relabeled as standalone penny items.
- `/api/penny`: a small, passive exact-USD-$0.01 feed, with approved local reports, exact ZIP scoping, expiry and future-time checks, unit-price exclusions, ETags and 2-second client checks.
- Optional browser notifications while the page is open: initial baseline, fresh-observation checks, persistent and cross-tab deduplication. Email/SMS/Discord are still not connected.
- A separate community/publisher lead shelf via `/api/penny-leads`. Public-page collection preserves actual source dates, local-state/city uncertainty, attribution, failures and backoff. It does not turn community leads into confirmed retailer stock.
- A dedicated penny scanner lane, independent of heavy catalog work. Heavy-lane fallback preserves compatibility with the older production scheduler. Home Depot advertised collection remains on its existing 120-second source schedule; public community sources have independent schedules.
- Nine sourced branches near Jacksonville / ZIP **28546**, precise branch evidence matching, official store links, directions, and explicit unknown inventory.

## Local findings

Home Depot **#3655**, 479 Western Blvd, Jacksonville NC 28546, is the primary local branch. See [the official page](https://www.homedepot.com/l/Jacksonville/NC/Jacksonville/28546/3655).

No penny item was verified in stock at that branch in this pass. Two checked official product pages displayed ordinary advertised prices and did not expose selected-branch stock. Community reports in North Carolina, including Wilmington, are leads rather than Jacksonville inventory.

The live source-adapter check at **2026-09-19T02:26:57Z** extracted **53 leads**: 50 Home Depot community leads and 3 Dollar General publisher entries. This is a dated extraction count, not a promise of current stock, all-source coverage, or production population. Evidence: `audit/penny-lead-live-results.json`.

## Important files

- UI: `app/penny-section.tsx`, `app/penny-lead-shelf.tsx`, `app/penny-local-stores.tsx`, matching CSS and hooks.
- Exact observations: `lib/penny-deals.ts`, `lib/penny-api.ts`, `lib/penny-repository.ts`.
- Lead collection: `lib/penny-leads.ts`, `lib/penny-lead-sources.ts`, `lib/penny-lead-service.ts`, `lib/penny-lead-repository.ts`.
- Scanner: `app/api/scan/route.ts`, `lib/scan-lanes.ts`, `lib/scanner.ts`, `scripts/scanner.mjs`, `worker/scheduled-scanner.mjs`.
- Research: `docs/PENNY_RESEARCH.md`, `docs/PENNY_28546.md` and source access notes in `lib/penny-lead-sources.ts`.
- D1 optimization: `drizzle/0005_greedy_greymalkin.sql` adds the partial penny index. It was applied locally. The endpoint remains correct without this optional optimization, but remote application should be verified.

## Run and verify

```powershell
node scripts/run-framework.mjs dev
npm.cmd run test:penny
npm.cmd run typecheck
node tests/penny-browser.mjs
node scripts/run-framework.mjs build
```

Vinext allows one development server per checkout. Restart it if a newly created CSS file remains cached as missing. Windows sandbox account lookup may fail with `uv_os_get_passwd ENOMEM`; approved test commands outside that sandbox succeeded.

The browser harness uses synthetic responses only inside its isolated browser contexts; it does not insert fake deals into the database. Screenshots go to `audit/penny-runtime`.

## Continue next

1. Confirm the final deployment and production source status recorded below. Keep the existing owner-private audience and project ID from `.openai/hosting.json`.
2. Verify the dedicated scheduled Worker deployment. The existing heavy lane still invokes penny collection, so publication does not require disabling the old scheduler.
3. Connect reliable retailer-authorized **store + SKU price and stock** evidence for Home Depot #3655 and the other 28546-area branches. Public advertised price, a store locator match, a state-level community report, and an unavailable product response are not branch penny-stock proof.
4. Improve actual source coverage and measure source-report-to-collection-to-display-to-alert delay. Polling faster cannot expose an unpublished register-only markdown or establish employee-notification timing.
5. Review source access/redistribution terms documented with adapters. Public factual extraction is implemented; permission/licensing is not claimed. Raw downloaded articles are ignored under `.sites-runtime/penny-source-audit`.
6. Background push after closing the page and email/SMS/Discord delivery still require connected infrastructure; current penny browser alerts work only while the page remains open.
7. Continue the broader pre-existing improvements in `GOAL.md` after the penny work, without treating that historical checklist as already completed.

## Final publication and validation

This section is updated at the end of the publishing pass with the actual saved version, deployment result, and final checks.

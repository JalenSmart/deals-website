# Local branch observations — V36

The competitive audit found that exact branch evidence is more useful than adding another store name to the directory. This release adds a complete operator import, review, withdrawal and public-read workflow to the existing Sites D1 database. It does not turn mapped stores or nationwide advertisements into branch inventory.

## What shoppers see

Open **Stores near you**, then select a five-digit ZIP. **Reviewed local reports** shows only approved, unexpired observations for that exact ZIP, separately from map results and retailer offers. Each observation identifies a branch, product reference, condition, reported price and comparison price, observation/review time, optional aisle, and any membership, coupon or quantity requirements. “Reported not found” is a dated observation; it does not assert that current stock is zero.

The panel clears old results immediately when the ZIP changes, cancels stale requests, has bounded loading and error states, respects Retry-After and removes expired observations while open. It first requests ten reports and can expand to twenty. Map radius/category filters do not alter this separate ZIP scope. No fabricated reports are seeded into production. An empty result means no reviewed evidence is available in that scope.

## Storage and review rules

Three D1 tables retain immutable submitted fields, the current report for each exact retailer/product/condition/branch, and review events. Approval/rejection is allowed only from pending; withdrawal is allowed from approved. Reviewed observations expire no later than six hours after their **observedAt**, not six hours after approval. The database clock checks expiry inside the approval transaction. Original evidence remains in the private review history after public expiry.

Each operation carries a UUID for safe retry. Reusing that UUID with different normalized contents returns409. Reviews also require current report/head revisions. An atomic D1 batch updates the report, appends its review receipt and updates the branch's current report. A fresh transaction nonce prevents an identical retry from updating the branch twice. A permanent observation-time watermark prevents an older report from returning after newer evidence expires or is withdrawn. Withdrawing a superseded report does not hide its successor.

These transactions follow [Cloudflare's documented D1 batch semantics](https://developers.cloudflare.com/d1/worker-api/d1-database/): sequential execution with rollback on statement failure. The implementation has actual local workerd/D1 tests for concurrency and rollback, in addition to independent protocol and UI audits.

## Operator access

The review API uses **LOCAL_REPORT_ADMIN_TOKEN**, a separate secret of at least32 characters. Scanner tokens cannot authorize it. Store the value as a secret through Sites environment settings; never use a `NEXT_PUBLIC_` key. To use the CLI, set the matching token in the local process environment. An owner can rotate this secret in Sites when granting a new operator access. This initial workflow does not expose an administration form or accept public customer submissions.

Configure `PRICE_DEALS_URL` with the site origin and `LOCAL_REPORT_ADMIN_TOKEN` in the local process environment. The owner-private Sites gateway additionally requires authorized site access; the CLI accepts its existing `PD_SITE_BYPASS` header credential from the environment. Do not put credentials in command files, command arguments, URLs or source control.

```powershell
node scripts/local-reports.mjs list pending
node scripts/local-reports.mjs inspect REPORT_UUID
node scripts/local-reports.mjs apply observation-command.json
node scripts/local-reports.mjs apply review-command.json
```

`apply` sends one command. A retry must reuse the same file/UUID. `list` follows bounded date/ID cursors, stopping after at most1,000 observations; inspect the returned cursor to continue through the API if needed. Private evidence and review reasons appear in authenticated operator output and must not be shared as public screenshots or logs.

### Submit command

```ts
{
  action: 'submit', requestId: 'a new UUID',
  observation: {
    retailerId, productId, title,
    productUrl: 'official HTTPS product URL or null',
    condition: 'new | open-box | used | refurbished',
    branchId, branchName, address, zip: 'five-digit ZIP',
    outcome: 'found | not-found',
    priceCents: 1250, referencePriceCents: null, currency: 'USD',
    priceTerms: ['Every membership, coupon, quantity or eligibility requirement'],
    observedAt: 'actual ISO observation time',
    expiresAt: 'ISO time within six hours of observedAt',
    aisle: 'aisle or null',
    evidenceNote: 'private description of the evidence reviewed'
  }
}
```

This is a field reference, not a production example or valid executable JSON. Record a real exact product/variant and official business branch identifier. An OSM place ID alone is not proof of an official branch. Use `priceTerms:[]` only when no special price requirements are supported by the evidence. A found report requires an exact price; not-found requires null price and comparison price. A comparison price must be greater than the observed price and is labeled as reported, without a verified savings percentage. Zero cents is allowed without inferring a giveaway.

Product URLs are limited to the chosen retailer's official host, stripped of query tracking/private parameters (numeric Old Navy product ID retained), and never fetched by this API. Nearby-only directory brands can use null product URLs. No product images, logos, receipt uploads or personal contact fields are accepted.

### Review command

```ts
{
  action: 'review', requestId: 'a new UUID', reportId: 'submitted report UUID',
  expectedRevision: 1, expectedHeadRevision: 0,
  decision: 'approve | reject | withdraw',
  reason: 'private explanation of the review decision'
}
```

Fetch current revisions using `inspect` immediately before review. A409 means reload and reassess the evidence; do not manufacture a later observation time to replace newer evidence. Check that the address is a public business address, the item/variant/condition are exact, and all purchase requirements are present before approval. Text validation cannot establish that an observation is true. Approval denotes an operator review, not a merchant confirmation.

## HTTP boundaries

- Public: `GET /api/local-reports?zip=01001&limit=10`, optional `retailer`. Exact ZIP, limits1–20, no arbitrary offsets/radii. Approved current heads only; explicit public-field projection; private no-store.
- Operator: authenticated `GET /api/local-reports/admin?state=pending&limit=20`, optional paired `beforeAt`/`beforeId`, or `?id=UUID` for current state and events. List limits1–50.
- Operator write: authenticated `POST /api/local-reports/admin`, JSON only, at most12,000 bytes and a five-second streamed-body deadline. Strict schemas reject extra fields. Review traffic is capped at60 requests/minute. Public reads use hashed-IP and global request budgets, independent of retailer scanners.

No public message, email, SMS, webhook or retailer request is triggered by these routes. This feature uses the existing D1 binding explicitly; it does not change the catalog's storage selection or require Supabase service-role credentials.

## Remaining coverage work

This release supplies an evidence workflow, not a new local merchant feed. Existing authenticated runtime configuration still lacks a new merchant product feed and working customer-account configuration. Public report submissions and customer accounts remain separate follow-up work.

The V36 source audit identifies Keepa Product Offers as the most implementation-ready exact Amazon seller/condition adapter and Lowe's partner data as the better branch-clearance path, pending compatible access and real samples. Neither was activated. A future import must preserve seller/offer/variant identity, original observation times, separate shipping and rights-specific retention/history rules. Generic Carter's or Best Buy ingestion cannot be relabeled to preserve those semantics.

The earlier full comparison and retailer inventory remain in [COMPETITIVE_AUDIT_V35.md](COMPETITIVE_AUDIT_V35.md) and [COMPETITOR_STORES_V35.md](COMPETITOR_STORES_V35.md). Competitor card ages and “frequent scans” statements do not establish measured detection speed. Store names in a directory do not establish live integration coverage.

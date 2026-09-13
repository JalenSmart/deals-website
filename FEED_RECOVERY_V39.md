# Homepage feed recovery

The September 13 live catalog reproduced a feed outage: 9,031 stored listings produced an approximately 1.85 MB encoded feed snapshot, exceeding the existing 1.8 MB single-record codec limit. `/api/deals` returned 200 while `/api/feed` repeatedly returned 503. Old fixtures compressed too well to expose this threshold.

The feed now stores compressed snapshots in immutable 900,000-character parts. It publishes a small manifest after every part succeeds, then publishes the shared pointer last. Every record shares the snapshot expiry. Lease checks fence late writers; incomplete writes remain unreachable. Cold readers validate snapshot identity, part order, length, bounded size, gzip integrity and expiry before returning results. Read batches use at most four concurrent part requests, and waiting readers preserve their cancellation deadline. Single-record callers retain their original limits; the 24 MB uncompressed snapshot limit remains unchanged.

Validation: 2,183 automated checks passed and the production build succeeded. Four new high-entropy catalog tests cover full retention across cold pagination, failed writes, missing or foreign parts, and malformed manifests. Independent review additionally exercised expired leases, failed manifest publication, expiry during reads, corrupt parts and stalled reads without finding a publication blocker. The actual captured catalog is round-tripped through the multipart codec in the local validation evidence.

Runtime failures now log only a small approved error category. No request headers, search text, credentials or database details are logged. This change addresses the reproduced cache-size outage; it does not claim complete retailer access or remove bounded storage limits.

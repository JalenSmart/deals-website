# Feed snapshot storage

Large public feed snapshots can use the private BUCKET binding. D1 retains the build lease, small manifest and publication pointer; product storage and revision semantics do not change. The shared representation and query binding remain feed-v7 so existing cursors continue to work.

Deploy the additive reader, BUCKET binding and authenticated heavy/all-scan cleanup with FEED_SNAPSHOT_R2 absent or 0 first. After the deployment succeeds, set the server runtime value to 1 and deploy the same validated version to enable large-object writes. Small snapshots remain in D1. Compare actual feed_prepare_timing snapshot_write durations, storage mode and byte counts; a warm memory response does not measure persistence.

To stop new R2 writes, set FEED_SNAPSHOT_R2=0 and deploy this version. Keep BUCKET and the R2 reader available while existing two-minute cursors expire. Cleanup must remain enabled even with writes off. Do not roll straight back to a binary that cannot read gzip-base64-r2 while those cursors remain active.

Objects use feed-snapshots/v1/<13-digit-expiry>/<UUID-v4>.b64. A successful PUT precedes the D1 manifest, then the pointer, with owner-expiry checks between operations. Failed/expired writes may leave orphans; never eagerly delete an object after an uncertain publication result. The janitor removes exact-namespace objects whose expiry is at least ten minutes old, at most 400 examined objects and four delete batches per minute-gated pass. Other namespaces and malformed keys are untouched. It is owned by waitUntil on authenticated heavy/all scans, independent of the hourly database cleanup. Monitor feed_object_cleanup fixed counts/status for backlog/errors. An R2 prefix lifecycle can be an additional backup but is not configured by this change.

Cleanup checkpoints advance only after a page's deletions succeed; a broken cursor resets to the prefix start. Lease checks prevent follow-on work after a late operation settles. A delayed checkpoint write can still cause bounded rescans because the generic record API has no conditional owner update. Deletion eligibility is validated independently of that checkpoint.

Reads validate manifest, key, size, etag and metadata, then stream with a byte limit through the existing bounded gzip/base64 codec. A five-second deadline bounds waiting for GET/body reads. GET itself cannot be canceled; late-body disposal is retained with waitUntil. Missing/expired objects reset the cursor; corrupt data is a server error, never a shortened successful result.

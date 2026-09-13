export type RetainedSourceOffer<T extends {id:string}> = {offer:T;validUntil:number};
type ReceivedRow = {id:string;validUntil:number};

/** Reconcile only an accepted response for the current basket query. */
export function reconcileSourceOffers<T extends {id:string}>(
  retained: readonly RetainedSourceOffer<T>[],
  rows: readonly ReceivedRow[],
  modeled: ReadonlyMap<string,T>,
  now: number,
  complete: boolean,
): RetainedSourceOffer<T>[] {
  const received = new Map(rows.map(row=>[row.id,row]));
  const next: RetainedSourceOffer<T>[] = [];
  for (const entry of retained) {
    if (entry.validUntil <= now) continue;
    const row = received.get(entry.offer.id);
    if (!row) { if (!complete) next.push(entry); continue; }
    const offer = modeled.get(entry.offer.id);
    if (!offer || !Number.isSafeInteger(row.validUntil) || row.validUntil <= now) continue;
    // Seeing a newer response must not extend a retained selection's lifetime.
    next.push({offer,validUntil:Math.min(entry.validUntil,row.validUntil)});
  }
  return next;
}

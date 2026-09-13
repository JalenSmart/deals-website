import type {Deal} from "./catalog";

export function isCurrentOffer(deal: Pick<Deal,"availability"|"endsAt"|"validUntil">, now: number): boolean {
  return deal.availability !== "out-of-stock" && (!deal.endsAt || Date.parse(deal.endsAt) > now) && (deal.validUntil===undefined || deal.validUntil>now);
}

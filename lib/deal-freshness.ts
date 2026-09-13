import type {Deal} from "./catalog";

export function isCurrentOffer(deal: Pick<Deal,"availability"|"endsAt">, now: number): boolean {
  return deal.availability !== "out-of-stock" && (!deal.endsAt || Date.parse(deal.endsAt) > now);
}

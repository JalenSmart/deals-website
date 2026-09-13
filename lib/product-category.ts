export type ProductCategory = "home" | "appliances" | "electronics" | "cameras" | "pets";

// This is an override only. Null preserves the existing classifier/fallback;
// it does not certify that classifier's answer or infer a category from a brand.
export function primaryProductCategory(title: string): ProductCategory | null {
  const head = title.split(/[,|]/, 1)[0].split(/\s+(?:for|with|compatible|supports?|includes?)\b/i, 1)[0];
  if (/\b(lego|funko|trading cards?|dolls?|toys?|plushies?|stuffed animals?|playsets?|puzzles?|board games?|video games?|simulator|software|paperback|hardcover|audiobook|novel|book|textbook|kindle edition|blu[ .-]?ray|dvd|vinyl record|(?:repair|service|instruction|user) manual|sewing|crochet|craft kit)\b/i.test(title)) return null;
  if (/\b(baby|infant|newborn|toddler|kids|children)\b/i.test(head)) return null;

  // These are other product nouns, including themed merchandise. Audience and
  // material words such as pet, rabbit, plush and chocolate are not exclusions.
  if (/\b(?:t[\s-]?shirts?|shirts?|hoodies?|sweatshirts?|mouse[\s-]*pads?|phone\s+cases?|seeds?)\b/i.test(title)) return null;

  if (/\b(?:dog|cat|pet)\s+(?:grooming|blankets?|beds?|bed covers?|food|litter|treats?)\b/i.test(head)) return "pets";

  // Vacuum insulation describes a vessel, not a cleaning appliance. Require a
  // drinkware noun and reject competing products/accessories before falling back.
  const drinkwareHead = title.split(/\s+(?:for|with|compatible|supports?|includes?)\b/i, 1)[0];
  const drinkwareSubject = drinkwareHead.split(/[,|;]/, 1)[0];
  const drinkware = (/\b(?:mugs?|(?:water|sports?|beverage)\s+bottles?|(?:travel|coffee|tea|drinking)\s+cups?|(?:travel|straw|glass|steel|insulated|thermal)\s+tumblers?|(?:vacuum[\s-]+insulated|insulated|thermal)\s+(?:\w+[\s-]+){0,4}(?:flasks?|bottles?|cups?|glass(?:es)?|tumblers?)|(?:vacuum|insulated)\s+thermos(?:es)?)\b/i.test(drinkwareSubject)
    || /^\s*vacuum\s*[,|]\s*insulated\s+(?:glass(?:es)?|mugs?|cups?|bottles?|flasks?|tumblers?)\b/i.test(drinkwareHead))
    && !/\b(?:baby|infant|newborn|toddler|kids|children|sippy|feeding)\b/i.test(title)
    && !/\b(?:replacement|spare|accessor(?:y|ies)|lids?|caps?|covers?|sleeves?|boots?|brush(?:es)?|holders?|organizers?|racks?|carriers?|straps?|decals?|stickers?|wraps?|molds?|moulds?|templates?|transfers?|blenders?|mixers?|pumps?|filters?|dispensers?|purifiers?|coolers?|chillers?|frothers?|heaters?|warmers?|warming|heated|self[\s-]+heating|electric|machines?|press|cleaners?|detergent|solution|drink\s+mix|syrup|shots?|rock|rotary|polish(?:ing|er)?|compost|windows?|doors?|panes?|glazing|panels?|vials?|laboratory|food\s+jars?|lunch\s+(?:box|bag))\b/i.test(drinkwareHead);
  if (drinkware) return "home";

  // A comma must not turn an accessory/alternate product into a device. Keep
  // "with replacement filter" eligible, but abstain on "..., Replacement Filter".
  const separateAccessory = /(?:^|[,|;])\s*(?:(?:replacement|spare|compatible|universal|hepa)\s+){1,3}(?:filters?|bags?|brush(?:es)?|batter(?:y|ies)|chargers?|adapters?|cables?|mounts?|covers?|kits?|parts?|remotes?)\b/i.test(title)
    || /(?:^|[,|;])\s*(?:wall[\s-]+mounts?|solar\s+panels?|docking\s+stations?|storage\s+bags?|gripper\s+tape|cleaning\s+(?:detergent|solution))\b/i.test(title);
  const vacuum = /\bvacuum(?:s|\s+cleaners?)?\b/i.test(head)
    && !/\b(?:storage|seal(?:er|ing)?|bags?|leaf|blowers?|pumps?|grooming|insulat(?:ed|ion)|tubes?|brakes?|bleeders?|gauges?|filters?|replacement|spare|attachments?|parts?)\b/i.test(head)
    && !/\b(?:leaf[\s-]+blowers?|vacuum[\s-]+(?:insulat(?:ed|ion)|tubes?|brakes?|bleeders?|pumps?|seal(?:ers|ing)?|storage|bags?))\b/i.test(title)
    && !/\bvacuum(?:\s+cleaner)?s?\s*[,|;:]\s*(?:(?:vacuum|leaf)\s+)?(?:insulat(?:ed|ion)|tubes?|brakes?|bleeders?|blowers?|pumps?|seal(?:ers|ing)?|storage|bags?)\b/i.test(title);
  const airOrCarpet = /\bair\s+purifiers?\b|\bdehumidifiers?\b|\b(?:carpet|upholstery|rug)\s+cleaner\s+machines?\b/i.test(head)
    && !/\b(?:replacement|spare|filters?|bags?|cartridges?|parts?|cleaning\s+solution|detergent|shampoo)\b/i.test(head);
  if ((vacuum || airOrCarpet) && !separateAccessory) return "appliances";

  if (/\b(?:security|network|dome|turret|bullet)\s+cam(?:era)?s?\b/i.test(head)
      && !/\b(?:mounts?|stands?|brackets?|chargers?|adapters?|cables?|covers?|cases?|skins?|replacement|spare|solar\s+panels?)\b/i.test(head)
      && !separateAccessory) return "cameras";

  const screenHead = title.split(/[,]|\s+(?:for|with|compatible|supports?|includes?)\b/i, 1)[0];
  if (/\b(?:tv|television)\b/i.test(screenHead) && /(?:\d{2,3}\s*(?:["″]|inch|in\b)|\bsmart\b|\b[qu]?oled\b)/i.test(screenHead)
      && !/\b(?:remote|mount|stand|cabinet|console|charger|adapter|cable|protector|antenna|soundbar|dvd|monitor)\b/i.test(screenHead)
      && !separateAccessory) return "electronics";

  const specialBedding = /\b(?:outdoor|patio|beach|emergency|survival|swaddles?|wearable|yarn|knitting|crochet|blanket extra thick|blanket perfect phasing)\b/i.test(title)
    || /\bfire[\s-]+(?:blankets?|suppressant|safety|resistant|retardant)\b/i.test(title)
    || /\bbedding\s*(?:[,|]\s*)?(?:for\s+)?(?:rabbits?|hamsters?|guinea\s+pigs?|gerbils?|small\s+animals?|chickens?|horses?|reptiles?)\b/i.test(title)
    || /\b(?:pine|aspen|cedar|paper|wood|straw|hay)\s+(?:\w+\s+){0,2}bedding\b/i.test(title);
  if (/\b(?:rugs?|carpets?|blankets?|comforters?|duvets?|bed\s+sheets?|bedding)\b/i.test(head)
      && !/\b(?:cleaner|cleaning|shampoo|detergent|brush|grippers?|tape|patterns?|kits?|bags?|storage|vacuum|dog|cat|pet|fire)\b/i.test(head)
      && !specialBedding && !separateAccessory) {
    if (/\b(?:dog|cat|pet)\s+(?:blankets?|beds?|bed covers?)\b/i.test(title)) return "pets";
    return "home";
  }
  return null;
}

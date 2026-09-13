export function isAirConditioner(title:string) {
  return /\bair[\s-]+conditioners?\b/i.test(title);
}

export function isOutdoorLiving(title:string) {
  return /\b(?:swimming|above[\s-]+ground|in[\s-]+ground|inflatable)[\s-]+pools?\b/i.test(title)
    || /\b(?:outdoor|patio)\s+(?:(?:dining|lounge|rocking|wicker|deck|bistro|waterproof|weather[\s-]+resistant)\s+){0,2}(?:chairs?|seats?)\s+(?:pads?|cushions?)\b/i.test(title)
    || /\b(?:chairs?|seats?)\s+(?:pads?|cushions?)\s+for\s+(?:outdoor|patio)\b/i.test(title);
}

import type {Category} from './catalog';

// Last-resort product-kind evidence, after the existing classifier abstains.
// A name, brand, audience or advertised use alone does not identify a product.
export function uncategorizedProductCategory(title:string):Category|null{
  const head=title.split(/\s+(?:for|with|compatible|includes?|featuring)\b/i,1)[0];
  if(/\b(?:paperbacks?|hardcovers?|audiobooks?|novels?|textbooks?|kindle edition|blu[ .-]?ray|dvd|training manual|repair manual)\b/i.test(title))return 'books';
  if(/\b(?:cross[ -]stitch|diamond painting|diamond art)\s+kits?\b|\b(?:acrylic|glitter|paint)\s+(?:\w+\s+){0,3}(?:markers?|pens?)\b/i.test(head))return 'arts';
  if(/\b(?:toys?|dolls?|playsets?|puzzles?|action figures?)\b/i.test(title))return 'toys';
  // Retain unknown formats and accessories rather than guessing from a theme.
  if(/\b(?:patterns?|manuals?|guides?|templates?|decals?|stickers?|posters?|costumes?|cookie\s+cutters?|molds?|moulds?|cake\s+toppers?|party\s+(?:decorations?|supplies))\b/i.test(head))return null;
  if(/\b(?:weighted|weight)\s+vests?\b|\b(?:paddleboards?|tennis (?:rackets?|racquets?|bags?|balls?)|badminton (?:rackets?|racquets?|sets?))\b/i.test(head)
    ||/\bpaddle\s+boards?\b/i.test(head)&&/\b(?:inflatable|stand\s+up|sup|pumps?)\b/i.test(head)&&! /\b(?:sorority|greek|decor|wood(?:en)?)\b/i.test(head))return 'sports';
  if(/\b(?:breast\s+pumps?|breastfeeding|carseats?|bed\s+bumpers?)\b/i.test(head)||/\b(?:babies|toddlers)\b/i.test(head))return 'kids';
  if(/\b(?:sweatshirts?|blouses?|skirts?|skorts?|bralettes?|camisoles?|tank[ -]tops?|pajamas?|sleepwear|underwear|boxer briefs?|turtlenecks?|joggers?|shapewear|cardigans?|swimwear|raincoats?)\b/i.test(head))return 'clothing';
  if(/\bvests?\b/i.test(head)&&! /\b(?:safety|tactical|ballistic|bulletproof|life|flotation|reflective|dog|cat|pet)\b/i.test(title))return 'clothing';
  if(/\b(?:men|women|mens|womens|unisex)\b/i.test(head)&&/\b(?:tees?|jean)\b/i.test(head))return 'clothing';
  const garment=/\b(?:clothing|shirts?|tees?|tops?|hoodies?|sweatshirts?|skirts?|dress|pants|vests?|aprons?)\b/i.test(head);
  if(garment)return null;
  if(/\b(?:digital|wifi|wi-fi)\s+(?:\w+\s+){0,3}(?:photo|picture)\s+frames?\b/i.test(head))return 'electronics';
  const deviceSubject=title.split(/\s+(?:with|includes?|featuring|supports?)\b/i,1)[0];
  if(/\b(?:galaxy\s+tab|kindle\s+(?:paperwhite|colorsoft|scribe)|fire\s+tablets?)\b/i.test(deviceSubject))return 'computers';
  if(/\b(?:galaxy\s+(?:s\d{1,3}|a\d{1,3}|z[ -]*(?:fold|flip)[ -]*\d{0,2})|pixel\s+\d{1,2}|cell\s+phones?|phone\s+(?:cases?|holders?|stands?))\b/i.test(deviceSubject))return 'phones';
  if(/\b(?:ink cartridges|toner\s+(?:\w+[ -]+){0,4}cartridges?|file\s+folders?|hanging files|paper shredders|printers|scanners)\b/i.test(head))return 'office';
  if(/\b(?:curtains|pillows|towels|door[ -]?mats?|dish\s+drying\s+mats?|cutting\s+boards?|tablecloths?|tapestries|tapestry|candle\s+warmer(?:\s+lamps?)?|window\s+privacy\s+film)\b/i.test(head))return 'home';
  if(/\b(?:range\s+(?:vent\s+)?hoods?|(?:ceiling|tower|pedestal)\s+fans?|frying\s+pans?|skillets?|saucepans?|clothes?\s+steamers?|garment\s+steamers?|steam\s+irons?)\b/i.test(head))return 'appliances';
  if(/\b(?:body(?:\s+fat)?\s+scales?|heating\s+pads?|(?:eye|shoulder)\s+massagers?|massage\s+guns?|dental\s+floss|creatine\s+monohydrate)\b/i.test(head))return 'health';
  if(/\b(?:car\s+(?:trunk\s+)?organizers?|car\s+covers?|car\s+mounts?|car\s+speakers|wiring\s+harness)\b/i.test(head)||/\b(?:carplay|android\s+auto)\b/i.test(title)&&/\b(?:receivers?|car|vehicle)\b/i.test(title))return 'automotive';
  if(/\b(?:bird\s+feeders?|drip\s+irrigation|watering\s+cans?)\b/i.test(head))return 'garden';
  if(/\b(?:speakers|microphones?)\b/i.test(head)||/\b(?:aa|aaa|9v|9 volt|d cell|c cell)\s+(?:\w+[ -]+){0,3}batteries\b/i.test(head)||/\b(?:type[ -]?c).{0,30}\bcables?\b/i.test(head)||/\b(?:hdtv|amplified)\s+(?:\w+[ -]+){0,5}antennas?\b/i.test(head))return 'electronics';
  if(/\b(?:cross[ -]stitch)\b/i.test(head))return 'arts';
  return null;
}

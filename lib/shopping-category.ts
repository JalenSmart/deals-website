import type {Category} from './catalog';

// Resolve explicit product kinds that can be obscured by a brand, audience or
// marketing phrase. Ambiguous titles still use the general classifier.
export function shoppingProductCategory(title:string):Category|null{
  const head=title.split(/\s+(?:for|with|compatible|includes?|featuring)\b/i,1)[0];
  const merchandise=/\b(?:t[ -]?shirts?|shirts?|hoodies?|sweatshirts?|crop tops?|blouses?|shorts|pants?|backpacks?|shoes?|sneakers?|boots?|sandals?|mules|clogs|phone cases?|mouse[ -]?pads?)\b/i.test(head);
  if(/\b(?:surface book|galaxy book)\s*\d+\b/i.test(head)&&!merchandise)return 'computers';
  if(/\b(?:notebooks?|journals?)\b/i.test(head)&&/\b(?:hardcover|paperback|ruled|lined|spiral|paper|pages?|stationery)\b/i.test(head)
    &&! /\b(?:laptop|computer|ram|ssd|processor|intel|amd|macbook)\b/i.test(head))return 'office';
  const media=/\b(?:paperback|hardcover|audiobook|kindle edition|blu[ .-]?ray|dvd|cookbooks?|memoirs?|poems|boardbooks|(?:training|repair|service|instruction) manuals?)\b/i.test(title)
    || /\bbook\s+\d+\b|\b(?:mystery|romance|thriller) book\b|\bbook about books\b/i.test(title);
  if(media&&!merchandise&&!/\b(?:shelves|shelf|bookcase|bookends?|book (?:covers?|lights?|stands?)|(?:dvd|blu[ .-]?ray) (?:players?|drives?|cases?))\b/i.test(head))return 'books';
  if(/\b(?:trading cards?|funko|lego|toys?|dolls?|plush|playsets?|puzzles?|board games?|sewing|crochet|knitting|craft kits?)\b/i.test(title))return null;
  if(/\b(?:playstation\s*[345]|xbox (?:one|series|360)|nintendo switch)\b/i.test(title)
    &&!merchandise&&!/\b(?:consoles?|controllers?|headsets?|headphones?|earbuds?|chargers?|cables?|adapters?|docks?|stands?|mounts?|cases?|covers?|skins?|decals?|batter(?:y|ies)|replacement|storage|chairs?|monitors?|televisions?|tv|capture card|figurines?|statues?|posters?|keyboards?|mouse|caps?|hats?|blankets?)\b/i.test(title))return 'gaming';
  if(!merchandise&&/\b(?:apple watch|smartwatch|galaxy watch|pixel watch)\b/i.test(title)&&/\b(?:bands?|straps?)\b/i.test(title))return 'phones';
  if(/\b(?:watch|wristwatch)\b/i.test(head)&&!merchandise&&!/\b(?:smart|apple|galaxy|fitness|monitor|baby|kids|children)\b/i.test(head))return 'jewelry';
  if(/\b(?:dog|cat|pet)\b/i.test(head)){
    if(/\b(?:fences?|gates?|grooming|beds?|food|litter|treats?|toys?)\b/i.test(head))return 'pets';
    return null;
  }
  if(/\b(?:baby|infant|newborn|toddler|kids|children|boys|girls|youth|sippy|feeding)\b/i.test(head))return null;
  if(merchandise){
    if(/\b(?:mules|clogs)\b/i.test(head))return 'shoes';
    if(/\bcrop tops?\b/i.test(head))return 'clothing';
    return null;
  }
  if(/\b(?:wifi|wi-fi|wi fi)\s+(?:extenders?|repeaters?|systems?|sy\b)|\b(?:mesh|orbi)\b.*\b(?:wifi|wi-fi|wi fi)\b|\b(?:ethernet|network) switches?\b/i.test(head))return 'computers';
  if(/\bstylus\b/i.test(head)&&! /\b(?:turntable|record player|cartridge)\b/i.test(head))return 'computers';
  if(/\bgalaxy note\s*\d+\b/i.test(head))return 'phones';
  if(/\b(?:digital|touchscreen) calendar\b/i.test(head))return 'electronics';
  if(/\b(?:led|light therapy)\b/i.test(head)&&/\b(?:face|light therapy) masks?\b/i.test(head))return 'beauty';
  if(/\bmassage chairs?\b/i.test(head))return 'home';
  if(/\b(?:(?:foot|neck|back|shiatsu) massagers?|ear[ -]?plugs?|collagen peptides)\b/i.test(head))return 'health';
  if(/\b(?:ice (?:makers?|machines?)|espresso(?: and coffee)? machines?|coffee (?:machines?|brewers?)|steam (?:mops?|cleaners?)|(?:sparkling water|soda) makers?|cooktops?)\b/i.test(head))return 'appliances';
  if(/\b(?:outdoor|patio|garden) (?:\w+\s+){0,3}(?:tables?|chairs?|benches?|sofas?)\b/i.test(head))return 'garden';
  if(/\b(?:pool cleaners?|storage sheds?|adirondack chairs?|(?:outdoor|patio|garden|camping|folding) (?:\w+\s+){0,2}chairs?)\b/i.test(head))return /\bcamping\b/i.test(head)?'sports':'garden';
  if(/\b(?:standing|office|computer) desks?\b|\b(?:office|desk|ergonomic) chairs?\b/i.test(head))return 'office';
  if(/\b(?:dining|accent|bean bag|upholstered|rocking) chairs?\b|\b(?:ottomans?|end tables?|coffee tables?|storage bins?|wood(?:en)? frame mirrors?|(?:wood|metal|iron|lighted|light up) (?:frame )?mirrors?)\b/i.test(head))return 'home';
  if(/\b(?:led (?:string|shop) lights?|insect traps?)\b/i.test(head))return 'home';
  if(/\b(?:jumpsuits?|sweaters?|pullovers?|hoody|swim shorts?)\b/i.test(head))return 'clothing';
  if(/\b(?:automatic )?gate openers?\b/i.test(head))return 'tools';
  const food=/\b(?:turkey breast|chicken (?:breast|nuggets?|piccata)|(?:four[ -]cheese|frozen) pizza|(?:coffee|macchiato) creamer|k[ -]cup(?:[®™])? pods?|(?:raw|manuka) honey|greek saffron|protein shakes?)\b/i.test(head);
  if(food&&!/\b(?:scented|candles?|soap|shampoo|serum|moisturizer|cream|masks?|toys?|costumes?|printed|molds?|moulds?|dispensers?|holders?|organizers?|racks?|storage|blenders?|mixers?|brewers?|makers?|machines?)\b/i.test(head))return 'grocery';
  return null;
}

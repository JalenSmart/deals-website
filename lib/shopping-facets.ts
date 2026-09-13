/** Source-mentioned shopping attributes. These never assert selectable stock or size availability. */
export const shoppingFacetOptions = {
  productType: [
    {id:'shirts',label:'Shirts & tops'},{id:'pants',label:'Pants & shorts'},{id:'jeans',label:'Jeans'},
    {id:'dresses',label:'Dresses & skirts'},{id:'outerwear',label:'Jackets & outerwear'},
    {id:'underwear',label:'Underwear & socks'},{id:'activewear',label:'Activewear'},
    {id:'sleepwear',label:'Sleepwear'},{id:'shoes',label:'Shoes'},{id:'accessories',label:'Clothing accessories'},
    {id:'diapers',label:'Diapers & changing'},{id:'feeding',label:'Baby feeding'},
    {id:'strollers',label:'Strollers'},{id:'car-seats',label:'Child car seats'},
    {id:'nursery',label:'Nursery'},{id:'toys',label:'Toys'},
  ],
  ageRange: [
    {id:'0-3m',label:'0–3 months'},{id:'3-6m',label:'3–6 months'},{id:'6-12m',label:'6–12 months'},
    {id:'12-24m',label:'12–24 months'},{id:'2-4y',label:'2–4 years'},
    {id:'5-7y',label:'5–7 years'},{id:'8-12y',label:'8–12 years'},{id:'teens',label:'13–17 years'},
  ],
  clothingSize: [
    {id:'xxs',label:'XXS'},{id:'xs',label:'XS'},{id:'s',label:'S'},{id:'m',label:'M'},
    {id:'l',label:'L'},{id:'xl',label:'XL'},{id:'2xl',label:'2XL'},{id:'3xl',label:'3XL'},
    {id:'4xl',label:'4XL'},{id:'5xl',label:'5XL'},
    {id:'waist-28',label:'Waist 28'},{id:'waist-30',label:'Waist 30'},
    {id:'waist-32',label:'Waist 32'},{id:'waist-34',label:'Waist 34'},
    {id:'waist-36',label:'Waist 36'},{id:'waist-38',label:'Waist 38'},
    {id:'waist-40',label:'Waist 40'},{id:'waist-42',label:'Waist 42'},
    {id:'waist-44',label:'Waist 44'},{id:'waist-46',label:'Waist 46'},
    {id:'waist-48',label:'Waist 48'},
  ],
  audience: [
    {id:'women',label:'Women'},{id:'men',label:'Men'},{id:'unisex',label:'Unisex'},
    {id:'baby',label:'Baby & toddler'},{id:'kids',label:'Kids & teens'},
  ],
} as const;

export type ShoppingFacetKey = keyof typeof shoppingFacetOptions;
export type ShoppingFacetFilters = { [K in ShoppingFacetKey]?: readonly string[] };
export type ShoppingFacetId<K extends ShoppingFacetKey> = typeof shoppingFacetOptions[K][number]['id'];
export type ShoppingFacetEvidence = {source:'title'|'note';text:string};
export type ShoppingFacetMatch<K extends ShoppingFacetKey = ShoppingFacetKey> = {
  id:ShoppingFacetId<K>;label:string;evidence:ShoppingFacetEvidence[];
};
export type ShoppingSizeDetail = {
  kind:'baby-size'|'waist'|'shoe-size';label:string;evidence:ShoppingFacetEvidence[];
};
export type ShoppingFacets = {
  [K in ShoppingFacetKey]: ShoppingFacetMatch<K>[];
} & {sizeDetails:ShoppingSizeDetail[]};
export type ShoppingFacetInput = {title:string;note?:string|null;category?:string};
export const SHOPPING_FACET_DISCLOSURE = 'Sizes and ages are mentioned in the source description. Selectable sizes, fit and stock need checking at the retailer.';

const keys = ['productType','ageRange','clothingSize','audience'] as const;
const alphaIds = shoppingFacetOptions.clothingSize.filter(o=>!o.id.startsWith('waist-')).map(o=>o.id);
const textLimit = 2400;
const alphaPattern = '(?:XXS|XS|X{1,4}L|[2-5]XL|[SML]|(?:extra[ -]){1,4}large|extra[ -](?:extra[ -])?small|small|medium|large)';
const alphaAliases:Record<string,string> = {
  xxs:'xxs',xs:'xs',s:'s',m:'m',l:'l',xl:'xl',xxl:'2xl',xxxl:'3xl',xxxxl:'4xl',
  '2xl':'2xl','3xl':'3xl','4xl':'4xl','5xl':'5xl',small:'s',medium:'m',large:'l',
  extrasmall:'xs',extraextrasmall:'xxs',extralarge:'xl',extraextralarge:'2xl',
  extraextraextralarge:'3xl',extraextraextraextralarge:'4xl',
};
const ageBands = [
  ['0-3m',0,3],['3-6m',3,6],['6-12m',6,12],['12-24m',12,24],
  ['2-4y',24,60],['5-7y',60,96],['8-12y',96,156],['teens',156,216],
] as const;

function clean(value:unknown,max:number):string {
  return typeof value==='string'?value.slice(0,max).replace(/[\u0000-\u001f\u007f]/g,' ').replace(/[\u2010-\u2015\u2212]/g,'-').replace(/[\u2018\u2019]/g,"'"):'';
}
function evidence(source:'title'|'note',text:string):ShoppingFacetEvidence {
  return {source,text:text.trim().replace(/\s+/g,' ').slice(0,180)};
}
function empty():ShoppingFacets {return {productType:[],ageRange:[],clothingSize:[],audience:[],sizeDetails:[]};}
function add(out:ShoppingFacets,key:ShoppingFacetKey,id:string,e:ShoppingFacetEvidence) {
  const option=shoppingFacetOptions[key].find(o=>o.id===id);
  if(!option||!e.text)return;
  const items=out[key] as ShoppingFacetMatch[];
  const existing=items.find(o=>o.id===id);
  if(existing){if(existing.evidence.length<3&&!existing.evidence.some(x=>x.source===e.source&&x.text===e.text))existing.evidence.push(e);}
  else items.push({id:option.id,label:option.label,evidence:[e]});
}
function detail(out:ShoppingFacets,kind:ShoppingSizeDetail['kind'],label:string,e:ShoppingFacetEvidence) {
  if(out.sizeDetails.length>=16||out.sizeDetails.some(x=>x.kind===kind&&x.label===label))return;
  out.sizeDetails.push({kind,label:label.slice(0,80),evidence:[e]});
}
function addAge(out:ShoppingFacets,low:number,high:number,e:ShoppingFacetEvidence,point=false) {
  if(!Number.isFinite(low)||!Number.isFinite(high)||low<0||high<low||high>240||(!point&&low===high))return;
  for(const [id,start,end] of ageBands)if(point?low>=start&&low<end:low<end&&high>start)add(out,'ageRange',id,e);
}
function alpha(raw:string):string|null {return alphaAliases[raw.toLowerCase().replace(/[ -]/g,'')]??null;}
function durationContext(text:string,m:RegExpMatchArray):boolean {
  const before=text.slice(Math.max(0,m.index!-50),m.index!),after=text.slice(m.index!+m[0].length,m.index!+m[0].length+50);
  return /(?:warranty|guarantee|subscription|battery life|protection plan|shelf life)\W*$/i.test(before)
    ||/(?:used|owned|worn|covered|stored|kept|lasts?|lasted|lasting|valid|available|delivered|returned|rented)\W*(?:it\W*)?$/i.test(before)
    ||/^\W*(?:(?:by|under|of)\s+)?(?:warranty|guarantee|subscription|battery life|protection plan|shelf life|use|ownership|storage)\b/i.test(after);
}

/** OR within a group; AND across groups. Missing/unknown evidence cannot satisfy a selected facet. */
export function matchesShoppingFacets(facets:ShoppingFacets|ShoppingFacetFilters,filters:ShoppingFacetFilters={}):boolean {
  for(const key of keys){
    const selected=filters[key];
    if(selected===undefined)continue;
    if(!Array.isArray(selected)||selected.length>32)return false;
    if(!selected.length)continue;
    const valid=new Set(shoppingFacetOptions[key].map(o=>o.id as string));
    if(selected.some(id=>typeof id!=='string'||!valid.has(id)))return false;
    const got=facets[key];
    if(!Array.isArray(got)||!selected.some(id=>got.some(x=>typeof x==='string'?x===id:x?.id===id)))return false;
  }
  return true;
}

/** Compact, stable option IDs for cached feed metadata; detail evidence need not be persisted there. */
export function shoppingFacetIds(facets:ShoppingFacets):Record<ShoppingFacetKey,string[]> {
  return Object.fromEntries(keys.map(key=>[key,facets[key].map(row=>row.id)])) as Record<ShoppingFacetKey,string[]>;
}

export function extractShoppingFacets(input:ShoppingFacetInput):ShoppingFacets {
  const out=empty();
  const title=clean(input?.title,1000),note=clean(input?.note,textLimit);
  if(!title)return out;
  const sources=[{source:'title' as const,text:title},{source:'note' as const,text:note}];
  // Product nouns in compatibility clauses and gift-recipient marketing do not change the item being sold.
  const head=title.split(/\b(?:compatible with|replacement for|for use with|inspired by)\b/i)[0];
  const media=/\b(?:book|novel|dvd|blu[ -]?ray|sewing pattern|crochet pattern|knitting pattern|costume pattern|digital pattern)\b/i.test(head);
  const pet=/\b(?:dog|puppy|cat|kitten|pet)\s+(?:clothes|clothing|shirt|sweater|(?:life\s+)?jacket|coat|hoodie|dress|pajamas|shoes|boots|diapers|stroller|shampoo)\b|\b(?:clothes|clothing|strollers?|shampoos?|jackets?)\b[^|,;]{0,35}\bfor\s+(?:dogs?|cats?|pets?|puppies)\b/i.test(head);
  const dollClothes=/\b(?:doll|teddy bear|stuffed animal)\s+(?:clothes|clothing|dress|shirt|outfit|shoes|accessories)\b|\b(?:clothes|clothing|dress|outfit|shoes)\s+for\s+(?:\d+[ -]inch\s+)?(?:dolls?|barbie)\b/i.test(head);
  const garmentAccessory=/\b(?:shirt|coat|dress|pants|trouser|clothes|shoes?)\s+(?:hanger|rack|organizer|cover|bag|brush|steamer|cleaner|polish)s?\b|\b(?:cake|cupcake)\s+toppers?\b/i.test(head);
  const clothingAllowed=!media&&!pet&&!dollClothes&&!garmentAccessory;
  const typeRules:[string,RegExp][]=[
    ['jeans',/\bjeans\b/i],
    ['shoes',/\b(?:shoes?|sneakers?|sandals?|slippers?|loafers?|(?:high|low|kitten|block|stiletto) heels|ankle boots?|work boots?|hiking boots?|rain boots?|snow boots?|chelsea boots?|combat boots?|walking boots?)\b/i],
    ['sleepwear',/\b(?:pajamas?|pyjamas?|sleepwear|nightgowns?|nightshirts?|sleep shirts?|(?:baby|infant|toddler) sleepers?|sleep sets?)\b/i],
    ['underwear',/\b(?:underwear|underpants|underpants|panties|briefs|boxers|bras?|bralettes?|socks?|hosiery|tights|undershirts?)\b/i],
    ['outerwear',/\b(?:jackets?|coats?|parkas?|windbreakers?|anoraks?|raincoats?|puffer vests?)\b/i],
    ['activewear',/\b(?:activewear|sports bras?|workout (?:tops?|shirts?|pants|shorts|sets?)|yoga (?:pants|leggings)|running (?:shorts|tights)|compression (?:shirts?|pants|shorts|leggings)|tracksuits?)\b/i],
    ['dresses',/\b(?:dresses|dress(?!\s+(?:shoes?|shirts?|pants|socks?|boots?|code|rehearsal|watches?|diamond|jewelry))|skirts?)\b/i],
    ['pants',/\b(?:pants|trousers|shorts|chinos|joggers|leggings|sweatpants)\b/i],
    ['shirts',/\b(?:t[ -]?shirts?|shirts?|blouses?|polos?|hoodies?|sweatshirts?|sweaters?|cardigans?|(?:tank|tube|crop(?:ped)?|halter|knit|maternity|henley|tunic|scrub|v[ -]?neck|crewneck|shoulder|sleeve) tops?|bodysuits?|onesies?)\b/i],
    ['accessories',/\b(?:scarves|scarfs?|beanies?|mittens?|neckties?|bow ties?|cufflinks|baseball caps?|bucket hats?|sun hats?|fedoras?|suspenders|belts|wallets|purses|handbags|tote bags)\b/i],
  ];
  if(clothingAllowed){
    // A set can name more than one garment. Under/sleep/active subtypes win over their generic noun.
    for(const [id,re] of typeRules){
      const text=id==='outerwear'?head.replace(/\b(?:top|base|clear|silky|shiny|protective|gel)\s+coats?\b|\bcoat of arms\b/gi,' '):head;
      const m=re.exec(text);if(m)add(out,'productType',id,evidence('title',m[0]));
    }
    const qualifiedTop=/\b(?:women(?:'s|s)?|men(?:'s|s)?|ladies|girls?(?:'s)?|boys?(?:'s)?)\s+(?:[\w'-]+\s+){0,5}tops?\b/i.exec(head);
    if(qualifiedTop&&!/\b(?:stove|counter|table|drawer|litter|desk|curtain|blanket|sheet|canopy|bottle|cover|rack|laptop|screen)\b/i.test(qualifiedTop[0]))add(out,'productType','shirts',evidence('title',qualifiedTop[0]));
    const ids=new Set(out.productType.map(x=>x.id));
    if(ids.has('underwear')||ids.has('sleepwear')||ids.has('activewear')){
      out.productType=out.productType.filter(x=>!['shirts','pants'].includes(x.id));
    }
    if(ids.has('shoes'))out.productType=out.productType.filter(x=>x.id!=='dresses');
  }
  const babyContext=/\b(?:baby|babies|infant|newborn|toddler|nursery|breast[ -]?milk|breast[ -]?feeding|breast pumps?)\b/i.test(head);
  const babyRules:[string,RegExp][]=[
    ['diapers',/\b(?:diapers|nappies|(?:baby|cloth|disposable) diaper|baby wipes|diaper (?:pails?|changing (?:pads?|mats?)|cream))\b/i],
    ['feeding',/\b(?:baby bottles?|bottle (?:warmers?|sterili[sz]ers?)|breast pumps?|breast[ -]?milk (?:storage|bags?|containers?)|nursing pillows?|high chairs?|infant formula|baby formula|baby food|bibs?|sippy cups?)\b/i],
    ['strollers',/\b(?:strollers?|pushchairs?|prams?)\b(?!\s+(?:covers?|fans?|hooks?|organizers?|bags?|adapters?|cup holders?|liners?|toys?))/i],
    ['car-seats',/\b(?:(?:infant|baby|toddler|child|convertible|all[ -]in[ -]one|rear[ -]facing|forward[ -]facing)\s+car seats?|booster seats?)\b(?!\s+(?:covers?|protectors?|adapters?|bags?|mats?))/i],
    ['nursery',/\b(?:cribs?(?!\s+(?:shoes?|sneakers?))|bassinets?|cot beds?|baby monitors?|changing tables?|crib (?:sheets?|mattress(?:es)?|mobiles?)|baby (?:bedding|blankets?|sleep sacks?|swaddles?))\b/i],
  ];
  if(!media&&!pet&&!dollClothes)for(const [id,re] of babyRules){
    const m=re.exec(head);if(!m)continue;
    if(id==='diapers'&&/\b(?:diaper bags?|adult diapers?|incontinence)\b/i.test(head))continue;
    if(id==='car-seats'&&/\b(?:office|dining|dog|pet)\b/i.test(head))continue;
    add(out,'productType',id,evidence('title',m[0]));
  }
  const toy=/\b(?:toys?|dolls?|action figures?|building blocks?|building sets?|playsets?|plush (?:toys?|dolls?|animals?|figures?)|stuffed animals?|rattles?|teethers?|board games?|jigsaw puzzles?)\b/i.exec(head);
  if(toy&&!media&&!pet){
    if(dollClothes)out.productType=[];
    add(out,'productType','toys',evidence('title',toy[0]));
  }
  const wearable=out.productType.some(x=>['shirts','pants','jeans','dresses','outerwear','underwear','activewear','sleepwear','shoes','accessories'].includes(x.id));
  const garment=out.productType.some(x=>['shirts','pants','jeans','dresses','outerwear','underwear','activewear','sleepwear'].includes(x.id));
  const childProduct=out.productType.some(x=>['diapers','feeding','strollers','car-seats','nursery','toys'].includes(x.id));
  const explicitBabyProduct=/\b(?:baby|babies|infant|newborn|toddler)\b/i.test(head)&&!media&&!pet&&!dollClothes;
  if(wearable||childProduct||explicitBabyProduct){
    const audiences:[string,RegExp][]=[['women',/\b(?:women(?:'s|s)?|ladies(?:')?|female)\b/i],['men',/\b(?:men(?:'s|s)?|male)\b/i],['unisex',/\bunisex\b/i],['baby',/\b(?:baby|babies|infants?|newborns?|toddlers?)\b/i],['kids',/\b(?:kids?(?:'s)?|children(?:'s)?|boys?(?:'s)?|girls?(?:'s)?|youth|teens?|teenage(?:rs?)?)\b/i]];
    for(const [id,re] of audiences){const m=re.exec(head);if(m)add(out,'audience',id,evidence('title',m[0]));}
  }
  // Ages need an explicit age phrase, or baby garment sizing context. Numeric model/count/volume fields do not qualify.
  if(wearable||childProduct||explicitBabyProduct){
    for(const {source,text} of sources){
      const ageRange=/\b(?:(?:ages?|aged|for)\s+)?(\d{1,2})\s*(?:-|to)\s*(\d{1,2})\s*(months?|mos?\.?|years?|yrs?\.?)\b(?:\s+old)?/gi;
      for(const m of text.matchAll(ageRange)){
        const prefix=text.slice(Math.max(0,m.index!-25),m.index!);
        if(durationContext(text,m))continue;
        const explicit=/^(?:ages?|aged|for)\s/i.test(m[0])||/old\b/i.test(m[0])||/\b(?:age|sizing|size|fits?)\W*$/i.test(prefix);
        if(!explicit&&!babyContext)continue;
        const low=Number(m[1]),high=Number(m[2]);if(low>high)continue;
        const years=/^(?:y|yr)/i.test(m[3]);
        addAge(out,low*(years?12:1),(high+(years?1:0))*(years?12:1),evidence(source,m[0]),low===high);
      }
      const ageSingle=/\b(?:ages?|aged|for)\s+(\d{1,2})\s*(months?|mos?\.?|years?|yrs?\.?)\b(?:\s+old)?|\b(\d{1,2})[ -](months?|years?)[ -]olds?\b/gi;
      for(const m of text.matchAll(ageSingle)){
        if(durationContext(text,m))continue;
        const number=Number(m[1]??m[3]),unit=m[2]??m[4],months=number*(/^y/i.test(unit)?12:1);
        addAge(out,months,months,evidence(source,m[0]),true);
      }
      // "Ages 8+" has no supported upper bound; retain unknown instead of inventing a teen/adult ceiling.
      if(garment&&babyContext){
        for(const m of text.matchAll(/\b(\d{1,2})\s*(?:-|to)\s*(\d{1,2})\s*M\b/gi)){
          const lo=Number(m[1]),hi=Number(m[2]);if(lo<=hi&&hi<=24){detail(out,'baby-size',`${lo}–${hi}M`,evidence(source,m[0]));addAge(out,lo,hi,evidence(source,m[0]));}
        }
        for(const m of text.matchAll(/\b([2-5])T\s*(?:-|to)\s*([2-5])T\b/gi)){
          const lo=Number(m[1]),hi=Number(m[2]);if(lo<=hi){detail(out,'baby-size',`${lo}T–${hi}T`,evidence(source,m[0]));addAge(out,lo*12,(hi+1)*12,evidence(source,m[0]));}
        }
        for(const m of text.matchAll(/\b(?:[2-5]T|(?:[1-9]|1[0-9]|2[0-4])M|newborn|preemie)\b/gi)){
          detail(out,'baby-size',m[0].toUpperCase(),evidence(source,m[0]));
          if(/T$/i.test(m[0]))addAge(out,Number(m[0][0])*12,Number(m[0][0])*12,evidence(source,m[0]),true);
        }
      }
    }
  }
  const childAudience=out.audience.some(x=>x.id==='baby'||x.id==='kids');
  // Adult alpha sizes are a separate facet. Children's "M" and shoe widths never become adult medium.
  if(garment&&!childAudience){
    for(const {source,text} of sources){
      const marked=new RegExp(`\\b(?:sizes?|sizing)\\b\\s*:?\\s*(${alphaPattern})(?![A-Za-z0-9])(?:\\s*(?:-|to|through)\\s*(${alphaPattern})(?![A-Za-z0-9]))?`,'gi');
      const suffix=new RegExp(`(?:^|[,;(]\\s*)(${alphaPattern})(?![A-Za-z0-9])(?=\\s*(?:[),;]|$))`,'gi');
      const bareRange=new RegExp(`\\b(${alphaPattern})(?![A-Za-z0-9])\\s*(?:-|to|through)\\s*(${alphaPattern})(?![A-Za-z0-9])(?=\\s*(?:[,);|]|$))`,'gi');
      for(const re of [marked,suffix,bareRange])for(const m of text.matchAll(re)){
        const first=alpha(m[1]),last=m[2]?alpha(m[2]):null;if(!first)continue;
        if(last){const a=alphaIds.indexOf(first as typeof alphaIds[number]),b=alphaIds.indexOf(last as typeof alphaIds[number]);if(a>b)continue;for(let i=a;i<=b;i++)add(out,'clothingSize',alphaIds[i],evidence(source,m[0]));}
        else add(out,'clothingSize',first,evidence(source,m[0]));
      }
    }
  }
  if(garment)for(const {source,text} of sources){
    if(out.productType.some(x=>['pants','jeans','activewear'].includes(x.id)))for(const m of text.matchAll(/\b(\d{2})\s*W\s*(?:x|\u00d7|\/)\s*(\d{2})\s*L\b|\bwaist\s*(?:sizes?\s*)?:?\s*(\d{2})(?:\s*(?:-|to|through)\s*(\d{2}))?(?:\s*(inches|inch|in\b|"|cm\b|centimeters?))?(?![\dA-Za-z])/gi)){
      const waist=Number(m[1]??m[3]);if(waist<20||waist>70)continue;
      const end=m[4]?Number(m[4]):waist;if(end<waist||end>70)continue;
      const cm=/^(?:cm|centimeter)/i.test(m[5]??'');
      const unit=cm?' cm':m[5]?' in':' (unit unspecified)';
      detail(out,'waist',m[2]?`W${waist} / L${Number(m[2])}`:`Waist ${waist}${m[4]?'–'+end:''}${unit}`,evidence(source,m[0]));
      if(!childAudience&&!cm)for(let value=waist;value<=end;value++)add(out,'clothingSize',`waist-${value}`,evidence(source,m[0]));
    }
  }
  if(out.productType.some(x=>x.id==='shoes'))for(const {source,text} of sources){
    for(const m of text.matchAll(/\b(?:shoe\s+)?size\s*:?\s*(?:(US|UK|EU)\s*)?(\d{1,2}(?:\.5)?)(?:\s*(US|UK|EU))?(?![.\dA-Za-z])/gi)){
      const number=Number(m[2]),system=(m[1]??m[3])?.toUpperCase();if(number<=0||number>(system==='EU'?55:22))continue;
      detail(out,'shoe-size',`${system?system+' ':''}${number}${system?'':' (system unspecified)'}`,evidence(source,m[0]));
    }
  }
  for(const key of keys){const order=shoppingFacetOptions[key].map(o=>o.id as string);(out[key] as ShoppingFacetMatch[]).sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id));}
  return out;
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const path=process.env.SHOPPING_FACETS_MODULE;
const {extractShoppingFacets:extract,shoppingFacetIds:ids,matchesShoppingFacets:matches,shoppingFacetOptions:options}=await import(path?pathToFileURL(path).href:new URL('../lib/shopping-facets.ts',import.meta.url).href);
const facet=(title,note)=>ids(extract({title,note}));
for(const [title,group,expected] of [
  ["Carter's Baby Bodysuit 0-3 Months",'ageRange',['0-3m']],
  ["Baby Cotton Onesies, Size 3–6 Months",'ageRange',['3-6m']],
  ["Baby Bodysuit, 6-12 months",'ageRange',['6-12m']],
  ["Infant Shirts, Size 12-24 months",'ageRange',['12-24m']],
  ["Toddler Pajamas, Ages 2-4 years",'ageRange',['2-4y']],
  ["Kids Building Blocks for ages 5-7 years",'ageRange',['5-7y']],
  ["Kids Board Game Ages 8-12 Years",'ageRange',['8-12y']],
  ["Teen Shirts for ages 13-17 years",'ageRange',['teens']],
  ["Baby Bodysuit, Size 3-12 Months",'ageRange',['3-6m','6-12m']],
  ["Kids Toys, ages 4-6 years",'ageRange',['2-4y','5-7y']],
  ["Kids Toys for age 6 years",'ageRange',['5-7y']],
  ["Baby Toys for 6-month-olds",'ageRange',['6-12m']],
  ["Baby Onesies 3-6M",'ageRange',['3-6m']],
  ["Toddler Shirts 4T-5T",'ageRange',['2-4y','5-7y']],
  ["Toddler Shirts 2T",'ageRange',['2-4y']],
  ["Baby Onesie 6M",'ageRange',[]],
  ["Baby Onesies, Newborn",'ageRange',[]],
  ["Building Toy Ages 8+",'ageRange',[]],
  ["Infant Bodysuits with 3-6 month warranty",'ageRange',[]],
  ["Baby Monitor with 2-3 year warranty",'ageRange',[]],
  ["Baby Formula, 12 month shelf life",'ageRange',[]],
  ["Baby Bodysuit 24-12 Months",'ageRange',[]],
  ["Baby Clothing 240-300 Months",'ageRange',[]],
  ["Samsung Galaxy S24 Ultra M15 XL Case 6-12 months warranty",'clothingSize',[]],
  ["Men's T-Shirt, Size XXL",'clothingSize',['2xl']],
  ["Women's Dress, Size XXS",'clothingSize',['xxs']],
  ["Unisex Hoodies, Sizes XS-XL",'clothingSize',['xs','s','m','l','xl']],
  ["Men's Shirt, Small",'clothingSize',['s']],
  ["Men's Shirt (Extra Large)",'clothingSize',['xl']],
  ["Men's Jacket, Size 3XL",'clothingSize',['3xl']],
  ["Women's Pants, Size 5XL",'clothingSize',['5xl']],
  ["Kids T-Shirt, Size M",'clothingSize',[]],
  ["Baby Bodysuit, Size 6M",'clothingSize',[]],
  ["Men's Running Shoes, Size 10 M",'clothingSize',[]],
  ["Men's T-Shirt, Model S24",'clothingSize',[]],
  ["Women's Dress, MPN XL500",'clothingSize',[]],
  ["Twin XL Sheets, Size XL",'clothingSize',[]],
  ["Adult Diapers, Size Large",'clothingSize',[]],
  ["Men's Jeans, 32W x 30L",'clothingSize',['waist-32']],
  ["Women's Pants, Waist 28 inches",'clothingSize',['waist-28']],
  ["Men's Jeans 501 32 30",'clothingSize',[]],
  ["Men's Jeans, Waist 33 inches",'clothingSize',[]],
  ["Men's Jeans, Waist 28-36 inches",'clothingSize',['waist-28','waist-30','waist-32','waist-34','waist-36']],
  ["Women's Pants, Waist 32cm",'clothingSize',[]],
  ["Women's Pants, Waist 38-28 inches",'clothingSize',[]],
  ["Men's Shirt, Sizes Fit32A-42DDD",'clothingSize',[]],
  ["Men's Shirts S-3XL",'clothingSize',['s','m','l','xl','2xl','3xl']],
  ["Boys Jeans, Waist 28 inches",'clothingSize',[]],
  ["Men's Dress Shoes",'productType',['shoes']],
  ["Women's Dress Shirt",'productType',['shirts']],
  ["Men's Dress Pants",'productType',['pants']],
  ["Women's Yoga Pants",'productType',['activewear']],
  ["Men's Cotton Undershirts",'productType',['underwear']],
  ["Women's Sleep Shirt",'productType',['sleepwear']],
  ["Men's Shirt and Shorts Set",'productType',['shirts','pants']],
  ["Baby Diaper Bag Backpack",'productType',[]],
  ["Baby Disposable Diapers, Size 3, 128 Count",'productType',['diapers']],
  ["Baby Bottle Warmer",'productType',['feeding']],
  ["Baby Stroller",'productType',['strollers']],
  ["Infant Car Seat",'productType',['car-seats']],
  ["Baby Crib Mattress",'productType',['nursery']],
  ["Baby Rattle Toy",'productType',['toys']],
  ["Stroller Fan for Baby",'productType',[]],
  ["Infant Car Seat Cover",'productType',[]],
  ["Dog Booster Seat",'productType',[]],
  ["Doll Clothes, Size M",'productType',['toys']],
  ["Dog Shirt, Size XL",'productType',[]],
  ["Dog Life Jacket, Size M",'clothingSize',[]],
  ["Shoe Rack, 3-Tier Bamboo Stackable Shelf Storage Organizer",'productType',[]],
  ["GdnWings Pet Stroller for Small Dogs Cats",'productType',[]],
  ["PAWFUME Deshedding Dog Shampoo for Silky Coats",'productType',[]],
  ["High Heels Cupcake Topper",'productType',[]],
  ["Gel Nail Kit with Base Coat and Top Coat",'productType',[]],
  ["Men's Wool Coat, Size XL",'productType',['outerwear']],
  ["Dress Sewing Pattern, Sizes XS-XL",'productType',[]],
  ["Women's T-Shirt",'audience',['women']],
  ["Men's T-Shirt",'audience',['men']],
  ["Unisex Adult Hoodie",'audience',['unisex']],
  ["Boys' T-Shirt",'audience',['kids']],
  ["Baby Bodysuit",'audience',['baby']],
  ["Men's Women’s Unisex Socks",'audience',['women','men','unisex']],
  ["Area Rug, Kids Pet Friendly Nursery Teen Dorm",'audience',[]],
  ["NYZE Stove Top Cover for Electric/Glass Stove Wood Color Flat Top Cooktop Protector, Electric Cooktop Cover, Extra Counter Space for Kitchen",'productType',[]],
  ["COMFEE' 18 Inch Built-in Dishwasher, Energy Star & NSF, Stainless Steel Tub | 8 Place Settings, 6 Washing Cycles, Heated Dry & Adjustable Top Rack, 52dB Quiet for Apartments, Small Kitchens, White",'productType',[]],
  ["Bedsure GentleSoft Sherpa Fleece Throw Blanket for Couch, Non-Heated, Thick and Warm Throw for Women and Men, Soft Fuzzy Plush Weight Blanket for Winter, Navy, 50x60 Inches",'productType',[]],
  ["NNQ 79\" Sofa Bed, Convertible Futon Sofa, Boneless Couches for Living Room | 6-In-1 Boneless Convertible Sofa Bed,Corduroy Futon Sleeper Sofa,Modular Pull Out Couches for Bedroom,No Assembly Black Couch",'productType',[]],
  ["OLEVS Womens Watch Fashion Dress Diamond Female Watches for Ladies Analog Stainless Steel Waterproof Luminous Day Date Two Tone Wristwatch",'productType',[]],
  ["Uruses Urea Cream 60% plus Salicylic Acid 2% Urea Foot Care Stick, Foot Cream for Foot Callus Remover, Feet Moisturizer Stick for Dry Cracked Heels, Hands, Knees, Hydrating Heel Balm, Easy To Use",'productType',[]],
  ["Gulicola Natural Glass Baby Bottle for Breastfeeding Babies, Newborn Anti-Colic Bottle Set with Slow Flow Nipple, 0-3 Months, 5 oz, 2 Pack - Pink",'ageRange',['0-3m']],
  ["Philips Avent Ultra Air Nighttime Baby Pacifier, 0-6 Months, BPA-Free | Glow-in-the-Dark Cap, Food-Grade Silicone, Narrow-Neck Nipple, Extra-Large Airholes, 2 Sterilizing Cases, 4-Pack, SCF376/35",'ageRange',['0-3m','3-6m']],
  ["Philips Avent My Grippy Spout Sippy Cup, Soft Spout, 10 oz, BPA-Free | Ages 9-24 Months, Leak-Proof Design, Soft Silicone Spout, Anti-Slip Grip, Easy to Clean, Blue/Green, 2-Pack, SCF801/21",'ageRange',['6-12m','12-24m']],
  ["QBK 2T/3T/4T/5T to Youth Toddler Boys Baseball Pants Girl Softball Pants Kids Tee Ball Pants",'ageRange',['2-4y','5-7y']],
  ["RuffleButts Toddler Girls Top Long Sleeve Ruffle Layering Tee - Red 3T | 95% Cotton 5% Spandex, Stretch Knit Fabric, Lightweight Breathable, Regular Fit, Round Collar, Machine Wash",'ageRange',['2-4y']],
  ["FKEEP Women (S) Cropped Tops Zcoral Pink",'clothingSize',['s']],
  ["Levi's Women (XS) Vegan Coat Chocolate Brown",'clothingSize',['xs']],
  ["Newborn Swaddles with Zippers, 3pk Baby Swaddle (Bumble Bear, 0-3M) | Organic Cotton Swaddles for Newborn, Baby Swaddle 0-3 Months, Infant, Baby Girls, Boys, Soft & Durable, Easy Diaper Change",'productType',['nursery']],
]) test(`explicit evidence: ${title} / ${group}`,()=>assert.deepEqual(facet(title)[group],expected));

test('source notes provide size/age evidence only in relevant product context',()=>{
  const f=extract({title:"Men's Jeans",note:'Size: XL. Waist: 34 inches.'});
  assert.deepEqual(ids(f).clothingSize,['xl','waist-34']);
  assert.equal(f.clothingSize[0].evidence[0].source,'note');
  assert.equal(f.clothingSize[0].evidence[0].text,'Size: XL');
  assert.deepEqual(facet('Building Toy','Recommended for ages 8-12 years.').ageRange,['8-12y']);
  assert.deepEqual(facet('S24 Smartphone','Size: XL').clothingSize,[]);
});
test('numeric shoe and baby labels remain separate from adult alpha filters',()=>{
  const shoe=extract({title:"Women's Shoes, Size US 8.5"});
  assert.deepEqual(shoe.clothingSize,[]);
  assert.equal(shoe.sizeDetails[0].label,'US 8.5');
  assert.equal(extract({title:'Baby Bodysuit 6M'}).sizeDetails[0].label,'6M');
  assert.deepEqual(extract({title:'Baby Diapers Size 6'}).sizeDetails,[]);
});
test('ownership duration and warranty are not intended ages',()=>{
  assert.deepEqual(facet('Infant sleeper','Used for 6 months. Returned in good condition.').ageRange,[]);
  assert.deepEqual(facet('Baby Monitor','Covered for 3 years by warranty.').ageRange,[]);
  assert.deepEqual(facet('Infant Sleeper','Recommended for 6 months old.').ageRange,['6-12m']);
});
test('OR within group, AND across groups; compact metadata matches exactly',()=>{
  const f=extract({title:"Women's Jeans, Size XL, Waist 32 inches"});
  const filters={productType:['pants','jeans'],clothingSize:['m','waist-32'],audience:['women']};
  assert.equal(matches(f,filters),true); assert.equal(matches(ids(f),filters),true);
  assert.equal(matches(f,{...filters,audience:['men']}),false);
  assert.equal(matches(extract({title:'Unspecified product'}),{clothingSize:['m']}),false);
  assert.equal(matches(f,{}),true); assert.equal(matches(f,{ageRange:[]}),true);
  assert.equal(matches(f,{clothingSize:['bogus','xl']}),false);
});
test('options, evidence and output are stable, bounded and do not imply availability',()=>{
  for(const rows of Object.values(options))assert.equal(new Set(rows.map(x=>x.id)).size,rows.length);
  const input={title:"Women's Shirt, Size XL",note:'Size: XL. '.repeat(10000)};
  const before=JSON.stringify(input),a=extract(input),b=extract(input);
  assert.deepEqual(a,b);assert.equal(JSON.stringify(input),before);
  assert.equal(a.clothingSize[0].evidence.length<=3,true);
  assert.equal(Object.hasOwn(a,'availableSizes'),false);
  assert.deepEqual(ids(extract({title:null})),{productType:[],ageRange:[],clothingSize:[],audience:[]});
});

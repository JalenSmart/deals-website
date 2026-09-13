import test from 'node:test';
import assert from 'node:assert/strict';
import {primaryProductCategory} from '../lib/product-category';
import {classify, retailCategory} from '../lib/retailer-core';

test('reported Amazon area rug stays home despite plush, kids and pet marketing words',()=>{
  const title='Area Rugs for Living Room, 7x10 Fluffy Beige and White Modern Bedroom Rug | Geometric Soft Thick Kids Pet Friendly Indoor Shaggy Cozy Plush Non-Slip Floor Carpet for Nursery Teen Dorm Home Office Decor';
  assert.equal(classify(title),'home');
  assert.equal(retailCategory({source:'amazon',url:'https://www.amazon.com/dp/B0CLLL4S5S',title,category:'toys'}),'home');
});

// Null means the narrow primary-product override abstains. It does not prove
// that the existing general classifier/fallback knows the correct category.
const holdouts = [
  ['Vacuum Insulated Travel Mug','home','The explicit mug identifies home drinkware before the vacuum fallback.'],
  ['Vacuum Tube Guitar Amplifier',null,'An audio/music product, not a cleaning appliance.'],
  ['Vacuum Brake Bleeder Kit',null,'Automotive service equipment, not a cleaning appliance.'],
  ['Blanket Flower Seeds',null,'Garden seeds; blanket is part of the plant name.'],
  ['Blanket Hoodie Sweatshirt',null,'A wearable garment, not ordinary bedding.'],
  ['Carpet Rug Mouse Pad',null,'A computer accessory themed as a carpet.'],
  ['Security Camera Printed T-Shirt',null,'Clothing featuring a camera design.'],
  ['Blanket, Emergency Fire Suppressant',null,'Protected product kind remains protected after a comma.'],
  ['Blanket, Swaddle for Newborn',null,'A swaddle remains baby gear after a comma.'],
  ['Rug, Outdoor Patio',null,'An explicit outdoor rug should retain its existing garden fallback.'],
  ['Vacuum, Leaf Blower Combo',null,'Outdoor cleanup equipment; qualifier after comma still matters.'],
  ['Pine Bedding for Rabbits',null,'Animal bedding, not bed linen.'],
  ['Olympia Tools Vacuum Insulated Glass','home','Actual saved-corpus drinkware title must not fall through to appliances.'],
  ['Mr. Sandman Weighted Blanket for Adults, Queen Size 20 lbs','home','Bedding despite an audience/size qualifier.'],
  ['Mickey Mouse Fleece Blanket','home','Character theme does not make it a computer mouse.'],
  ['Faux Rabbit Fur Throw Blanket','home','Rabbit describes faux material, not pet bedding.'],
  ['Plush Fluffy Comforter Set, Queen Size','home','Plush describes texture, not a stuffed toy.'],
  ['Robot Vacuum Cleaner with Pet Hair Brush','appliances','Cleaning appliance; pet hair is its use case.'],
  ['Air Purifier for Bedroom with Pet Dander Filter','appliances','Pet qualifier does not make it a pet product.'],
  ['65 Inch Gaming Smart TV with Dolby Audio','electronics','Television even when gaming is advertised.'],
  ['Pet Grooming Vacuum Kit','pets','The actual product is pet grooming equipment.'],
  ['Dog Bed Replacement Cover','pets','Pet bed accessory belongs with the pet product.'],
  ['Miniature Dollhouse Toy Vacuum Cleaner',null,'Toy qualifier must prevent an appliance override.'],
  ['Crochet Blanket Pattern Book',null,'A craft/media product, not a finished blanket.'],
  ['65 Inch Smart TV Wall Mount',null,'Explicit mount remains outside the TV-device override.'],
  ['Vacuum Cleaner Replacement Filter',null,'An accessory is not a complete cleaning device.'],
  ['Robot Vacuum, Replacement HEPA Filter',null,'An accessory clause remains visible after a comma.'],
  ['Air Purifier Replacement Filter',null,'An accessory is not a complete air purifier.'],
  ['Air Purifier, HEPA Replacement Filter',null,'The filter is still the product after reordering its adjectives.'],
  ['Security Camera Solar Panel',null,'An accessory is not a complete camera.'],
  ['Security Camera, Replacement Battery',null,'A battery accessory after the comma.'],
  ['Security Camera, Printed T-Shirt',null,'A themed garment after the comma.'],
  ['Blanket | Emergency Fire Suppressant',null,'Pipe-separated safety qualifier.'],
  ['Rug | Outdoor Patio',null,'Pipe-separated outdoor qualifier.'],
  ['Vacuum | Leaf Blower Combo',null,'Pipe-separated outdoor equipment qualifier.'],
  ['Blanket, Wearable Hoodie',null,'Explicit wearable garment after a comma.'],
  ['Vacuum, Insulated Glass','home','Explicit insulated drinkware after a comma.'],
  ['65 Inch Smart TV, Replacement Remote Control',null,'Remote accessory after a comma.'],
  ['Robot Vacuum, Docking Station',null,'Separate docking-station listing.'],
  ['Blanket, Storage Bag',null,'Storage accessory rather than a finished blanket.'],
  ['Rug, Gripper Tape',null,'Rug accessory rather than a finished rug.'],
  ['Bed Sheets, Cleaning Detergent',null,'Detergent rather than bedding.'],
  ['Robot Vacuum Cleaner with Replacement HEPA Filter','appliances','Included accessory does not change the main device.'],
  ['Security Camera with Solar Panel','cameras','Included solar panel does not change the main device.'],
  ['Security Camera, Battery Powered','cameras','Power type is not a standalone battery accessory.'],
  ['HIKVISION ECT-T32V2 2MP Manual Varifocal Turret Camera','cameras','Manual describes camera focusing rather than a book.'],
  ['Security Camera Training DVD',null,'A training disc must not become a camera.'],
  ['Blanket Making Blu-Ray',null,'A video about a product is not the product.'],
  ['Robot Vacuum Repair Kindle Edition',null,'Electronic reading format must prevent a device override.'],
  ['Rug Design Trading Cards',null,'Collectible cards must prevent a household-product override.'],
] as const;
for (const [title, expected, reason] of holdouts) {
  test('primary product: ' + title, () => assert.equal(primaryProductCategory(title), expected, reason));
}

const preserved = [
  ['Vacuum Tube Guitar Amplifier', 'music'],
  ['Vacuum Brake Bleeder Automotive Kit', 'automotive'],
  ['Blanket Hoodie Sweatshirt', 'clothing'],
  ['Carpet Rug Mouse Pad', 'computers'],
  ['Security Camera Printed T-Shirt', 'clothing'],
  ['Blanket, Swaddle for Newborn Baby', 'kids'],
  ['Rug, Outdoor Patio', 'garden'],
  ['Vacuum, Leaf Blower Combo', 'garden'],
  ['Robot Vacuum Simulator Video Game', 'gaming'],
  ['Robot Vacuum Repair Paperback Manual', 'books'],
  ['Blanket, Crochet Kit', 'arts'],
  ['Blanket Making Blu-Ray', 'books'],
  ['Robot Vacuum Repair Kindle Edition', 'books'],
  ['Rug Design Trading Cards', 'collectibles'],
] as const;
for (const [title, expected] of preserved) {
  test('classify preserves non-primary product: ' + title, () => {
    assert.equal(primaryProductCategory(title), null);
    assert.equal(classify(title), expected);
  });
}

const primaryCases = [
  ['Disney Mickey Mouse Tapestry Blanket', 'home'],
  ['Plush Fluffy Comforter Set, Queen Size', 'home'],
  ['Bedsure Throw Blanket, Chocolate Brown', 'home'],
  ['Robot Vacuum Cleaner with Pet Hair Brush', 'appliances'],
  ['Air Purifier for Bedroom with Pet Dander Filter', 'appliances'],
  ['65 Inch Gaming Smart TV with Dolby Audio', 'electronics'],
  ['Security Camera, Pet Motion Detection', 'cameras'],
] as const;
for (const [title, expected] of primaryCases) {
  test('classify follows primary product rather than audience or material: ' + title, () => {
    assert.equal(classify(title), expected);
    assert.equal(retailCategory({source: 'woot', url: 'https://tools.woot.com/offers/fixture', title, category: 'tools'}), expected);
  });
}

test('game aggregators preserve explicit gaming categories', () => {
  for (const source of ['steam', 'cheapshark', 'gamerpower']) {
    assert.equal(retailCategory({source, url: 'https://example.invalid/', title: 'Robot Vacuum Cleaner', category: 'gaming'}), 'gaming');
  }
});
test('unknown product preserves fallback without inferring a category from its brand', () => {
  assert.equal(primaryProductCategory('TURBRO Mystery Product'), null);
  assert.equal(classify('TURBRO Mystery Product', 'tools'), 'tools');
});

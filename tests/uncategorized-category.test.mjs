import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
const site=process.env.PRICE_DEALS_SITE||fileURLToPath(new URL('../',import.meta.url));
const {classify,retailCategory}=await import(pathToFileURL(process.env.CATEGORY_CORE_MODULE||site+'/lib/retailer-core.ts'));
const evidence=JSON.parse(fs.readFileSync(new URL('./fixtures/category-v33.json',import.meta.url),'utf8'));
for(const row of evidence.cases)test('V33 observed noun: '+row.id,()=>{
  assert.equal(classify(row.title),row.expected,row.title);
  assert.equal(retailCategory({source:'walmart',url:'https://www.walmart.com/ip/123',title:row.title,category:'other'}),row.expected,'Walmart uses the same explicit title evidence');
});
const controls=[
 ['Yokilly Half Moon Light for Nail Desk: 23" Foldable Nail Light for Desk | AB Diamonds Arch Nail Tech Light with Phone Holder for Beginner - 3 Color Modes & 10 Brightness for Manicure Salon-White','other'],
 ['KINREX Sorority Greek Wood Paddle Board -','other'],
 ['Willow Tree Angel of Prayer','other'],['Willow Tree Messenger','other'],['Great Expectations','other'],
 ['Amazon Essentials Men (M) Pack Navy Blue','other'],['Skechers Women On-The-Go Flex Adapt Relaxed (Open Box)','other'],
 ['TANGO4 SCOPE, 6-24X50MM, 30MM, BLACK','other'],['Unspecified Set of 3','other'],
 ['Bird Feeder Cookie Cutter','other'],['Sweatshirt Cookie Cutter','other'],['Galaxy S25 Gift Guide','other'],
 ['Pajama Party Decorations','other'],['Microphone Costume','other'],['Digital Picture Frame Template','other'],
 ['Tactical Vest','other'],['Reflective Safety Vest','other'],['Life Vest','other'],
 ['Lamps with Phone Holders','other'],['Nail Lamp with Galaxy S25 Holder','other'],['Display Case for Microphones','other'],
 ['Round Cutting Board Cake Topper','other'],['Skillets Pattern','other'],['Body Scales Repair Manual','books'],
 ['Galaxy S25 Repair Paperback','books'],['Apple Watch Band, Baby Blue','phones'],
 ['Robot Vacuum Cleaner with Pet Hair Brush','appliances'],['Robot Vacuum Repair Paperback Manual','books'],
 ['Digital Picture Frame T-Shirt','clothing'],['Toy Microphone','toys'],['Galaxy S25 Plush Toy','toys'],
 ['Paddle Board Simulator Video Game','gaming'],['Paddle Board Electric Pump','sports'],
 ['Vacuum, Insulated Glass','home'],['Coffee Brewer for K-Cup Pods','appliances'],
 ['SpongeBob SquarePants: Battle for Bikini Bottom - Nintendo Switch','gaming'],
 ['Plush Fluffy Comforter Set, Queen Size','home'],['Blank Hardcover Ruled Journal, 200 Pages','office'],
 ['Surface Book 3 Laptop','computers'],['Galaxy Book 4','computers'],
 ['Dog Food with Peanut Butter','pets'],['Mens Safety Harness','industrial'],
];
for(const [title,expected] of controls)test('V33 collision/abstention: '+title,()=>assert.equal(classify(title),expected));
test('Fallback helper does not replace explicit aggregator categories or unsupported storefront titles',()=>{
  for(const source of ['steam','cheapshark','gamerpower'])assert.equal(retailCategory({source,url:'https://example.test/',title:'Ceiling Fans',category:'gaming'}),'gaming');
  assert.equal(classify('Unspecified Set of 3','tools'),'tools');
  assert.equal(retailCategory({source:'woot',url:'https://sports.woot.com/offers/unknown',title:'Unspecified Item',category:'other'}),'sports');
});

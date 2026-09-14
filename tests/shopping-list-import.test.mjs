import test from 'node:test';
import assert from 'node:assert/strict';
import {load} from './plain-cart-harness.mjs';
const {emptyCart,normalize,restore}=load('lib/cart-state.ts');
const {parseShoppingList,parseImportMoney,prepareShoppingListAppend,IMPORT_LIMITS}=load('lib/shopping-list-import.ts');
const header='Name,Unit price,Qty';
const one='Apple,1.25,2';
const stored=(index,quantity=1)=>({key:'key-'+index,title:'Item '+index,itemId:null,sellerId:null,variantId:null,unitPriceCents:100,quantity,entrySource:'manual',checkedAt:null,referenceIds:[]});
const cart=(count,qty=1)=>({version:1,retailer:'walmart',items:Array.from({length:count},(_,i)=>stored(i,qty))});
const codes=result=>result.errors.map(error=>error.code);

test('Name-only CSV imports unknown prices and quantity one without ambiguous separator failure',()=>{
 for(const options of [{},{delimiter:','},{delimiter:'\t'},{delimiter:'|'}]){
  const p=parseShoppingList('Name\nMilk\nEggs',options);assert.equal(p.ok,true);assert.equal(p.rows.length,2);assert.equal(p.totalUnits,2);assert.equal(p.unknownPriceRows,2);assert(p.rows.every(row=>row.quantity===1&&row.unitPriceCents===null));
 }
});

test('Name plus Qty works across CSV, TSV and pipe without any price header',()=>{
 for(const delimiter of [',','\t','|']){
  const p=parseShoppingList(['Name','Qty'].join(delimiter)+'\n'+['Milk','3'].join(delimiter));assert.equal(p.ok,true);assert.equal(p.delimiter,delimiter);assert.equal(p.rows[0].quantity,3);assert.equal(p.rows[0].unitPriceCents,null);assert.equal(p.totalUnits,3);
 }
});

test('omitted Qty defaults to one but explicit malformed Qty remains an error',()=>{
 const priced=parseShoppingList('Name,Unit price\nMilk,2.59');assert.equal(priced.ok,true);assert.equal(priced.rows[0].quantity,1);assert.equal(priced.rows[0].unitPriceCents,259);
 for(const qty of ['', '0', '2.5', 'many'])assert(codes(parseShoppingList('Name,Qty\nMilk,'+qty)).includes('invalid_quantity'));
 assert.equal(parseShoppingList('Name,Unit price\nMilk,oops').ok,false);
});

test('single-column names keep quoted delimiters and reject genuinely different auto interpretations',()=>{
 const quoted=parseShoppingList('Name\n"Milk, whole"\n"Towels | large"');assert.equal(quoted.ok,true);assert.deepEqual(quoted.rows.map(row=>row.title),['Milk, whole','Towels | large']);
 const ambiguous='Name\nMilk, whole';assert(codes(parseShoppingList(ambiguous)).includes('ambiguous_delimiter'));
 assert(codes(parseShoppingList(ambiguous,{delimiter:','})).includes('column_count'));
 const literal=parseShoppingList(ambiguous,{delimiter:'|'});assert.equal(literal.ok,true);assert.equal(literal.rows[0].title,'Milk, whole');
 assert.equal(parseShoppingList('Name\n"Unclosed').ok,false);
});

test('identity-only optional columns still check mismatches without requiring prices',()=>{
 const valid=parseShoppingList('Name,Item ID\nMilk,12345');assert.equal(valid.ok,true);assert.equal(valid.rows[0].itemId,'12345');assert.equal(valid.rows[0].unitPriceCents,null);assert.equal(valid.rows[0].quantity,1);
 assert(codes(parseShoppingList('Name,URL,Item ID\nMilk,https://www.walmart.com/ip/12345,54321')).includes('identity_mismatch'));
});

test('Name-only append retains capacity and manual provenance checks',()=>{
 const next=prepareShoppingListAppend('Name\nMilk\nEggs',emptyCart());assert.equal(next.ok,true);assert(next.cart.items.every(row=>row.unitPriceCents===null&&row.quantity===1&&row.entrySource==='manual'&&row.checkedAt===null&&row.itemId===null));
 assert.equal(prepareShoppingListAppend('Name\nMilk\nEggs',cart(49)).ok,false);
 assert.equal(parseShoppingList('Name,Qty\nMilk,2',{existingUnits:499}).ok,false);
});

test('CSV / TSV / pipe are detected from required headers, with no line-total guessing',()=>{
 for(const d of [',','\t','|']){const p=parseShoppingList(['Name','Unit price','Qty'].join(d)+'\n'+['Apple','1.25','2'].join(d));assert.equal(p.ok,true);assert.equal(p.delimiter,d);assert.equal(p.totalUnits,2);assert.deepEqual(p.rows,[{rowNumber:2,title:'Apple',unitPriceCents:125,quantity:2,itemId:null,productUrl:null}]);}
 assert.equal(parseShoppingList('Walmart cart\nApple $2.50 for 2').ok,false);
 assert(codes(parseShoppingList('Name,Total,Qty\nApple,2.50,2')).includes('unknown_header'));
});

test('quoted delimiters and escaped quotes remain one literal field',()=>{
 const p=parseShoppingList('Name,Unit price,Qty\n"Large, ""Red"" Apples","$1,234.56",2');
 assert.equal(p.ok,true);assert.equal(p.rows[0].title,'Large, "Red" Apples');assert.equal(p.rows[0].unitPriceCents,123456);
 const pipe=parseShoppingList('Name|Unit price|Qty\n"A | B"|0.99|1');assert.equal(pipe.rows[0].title,'A | B');
 const tab=parseShoppingList('Name\tUnit price\tQty\n"A, B | C"\t2.99\t1');assert.equal(tab.ok,true);
});

test('UTF-8 BOM, CRLF, trailing newline and blank physical lines preserve row numbers',()=>{
 const p=parseShoppingList('\uFEFF\r\nName,Unit price,Qty\r\n\r\nApple,1.25,2\r\n');assert.equal(p.ok,true);assert.equal(p.rows[0].rowNumber,4);assert.equal(p.rows.length,1);
});

test('closed multiline fields are tokenized but forbidden title controls get the starting row number',()=>{
 const p=parseShoppingList(header+'\n"Line one\nLine two",1,1\nApple,2,1');assert.equal(p.ok,false);assert(p.errors.some(e=>e.rowNumber===2&&e.field==='Name'));assert.equal(p.rows[0].rowNumber,4);
});

test('unclosed/stray quotes and text after closing quote reject the batch with actionable rows',()=>{
 for(const body of ['"Unclosed,1,1','Unquoted"quote,1,1','"Closed"oops,1,1']){const p=parseShoppingList(header+'\n'+one+'\n'+body);assert.equal(p.ok,false);assert(p.errors.some(e=>e.code==='invalid_delimited_row'&&e.rowNumber===3));assert.equal(p.rows.length,1);}
});

test('unknown/missing/repeated headers and alias collisions fail before row interpretation',()=>{
 for(const first of ['Name,Price,Qty','Name,Unit price,Quantity','Name,Unit price,Qty,Tax','Name,Unit price,Qty,qty','Name,Unit price,Qty,URL,Walmart URL','Name,Unit price,Qty,__proto__','Name,Unit price,Qty,constructor'])assert.equal(parseShoppingList(first+'\nA,1,1').ok,false);
 assert.equal(parseShoppingList('Unit price,Qty\n1,1').ok,false);assert.equal(parseShoppingList('"Name\n",Unit price,Qty\nA,1,1').ok,false);
});

test('money is integer-cent arithmetic with exact grammar and bounded amount',()=>{
 for(const [text,cents] of [['0',0],['0.1',10],['0.01',1],['12.34',1234],['$12.34',1234],['1,234.56',123456],['$1,000,000.00',100000000],[' 12.3 ',1230]])assert.equal(parseImportMoney(text),cents,text);
 for(const text of ['-1','+1','1e3','12.345','1,23.45','01.25','1.','USD 1.00','1,00','1 000.00','NaN','Infinity','=2+2','$1,000,000.01','12\n','\t12'])assert.equal(parseImportMoney(text),undefined,text);
 const unknown=parseShoppingList(header+'\nApple,,2');assert.equal(unknown.ok,true);assert.equal(unknown.rows[0].unitPriceCents,null);assert.equal(unknown.unknownPriceRows,1);
});

test('quantities are required whole numbers 1–99, never inferred from total prices',()=>{
 for(const qty of ['','0','100','1.0','1e1','-1','+1','01','two'])assert(codes(parseShoppingList(header+'\nA,1,'+qty)).includes('invalid_quantity'));
 assert.equal(parseShoppingList(header+'\nA,1,99').ok,true);
});

test('exact row widths reject unquoted thousands, extra columns, and explicit empty records',()=>{
 for(const row of ['A,$1,234.56,2','A,1,1,extra','A,1',',,'])assert.equal(parseShoppingList(header+'\n'+row).ok,false);
});

test('Walmart link or ID supplies canonical identity; tracking and hashes are removed',()=>{
 const p=parseShoppingList('Name,Unit price,Qty,Walmart URL,Item ID\nApple,1,1,https://www.walmart.com/ip/apples/12345?athbdg=x#test,12345');assert.equal(p.ok,true);assert.equal(p.rows[0].itemId,'12345');assert.equal(p.rows[0].productUrl,'https://www.walmart.com/ip/12345');
 assert.equal(parseShoppingList('Name|Unit price|Qty|itemId\nA|1|1|98765432101234567890').rows[0].itemId,'98765432101234567890');
 const mismatch=parseShoppingList('Name,Unit price,Qty,URL,Item ID\nA,1,1,https://www.walmart.com/ip/12345,99999');assert(codes(mismatch).includes('identity_mismatch'));
});

test('unsafe URLs, wrong domains, normalized traversal and nonnumeric IDs are rejected',()=>{
 for(const url of ['http://www.walmart.com/ip/123','https://www.walmart.com.evil.test/ip/123','https://name@www.walmart.com/ip/123','https://www.walmart.com:443/ip/123','https://www.walmart.com:444/ip/123','https://www.walmart.com/ip/../ip/123','https://www.walmart.com/ip/%2e%2e/ip/123','https://www.walmart.com/ip/a%2fb/123','https://www.walmart.com/cart','javascript:alert(1)','12345'])assert.equal(parseShoppingList('Name|Unit price|Qty|URL\nA|1|1|'+url).ok,false,url);
 for(const id of ['0','0123','1e12','123.0','-123','123456789012345678901'])assert.equal(parseShoppingList('Name,Unit price,Qty,Item ID\nA,1,1,'+id).ok,false,id);
});

test('formula-like and markup names remain literal text through actual cart normalization/storage round trip',()=>{
 const text=header+'\n=2+2,1,1\n@SUM(A1:A9),2,1\n<img src=x onerror=alert(1)>,3,1';
 const next=prepareShoppingListAppend(text,emptyCart());assert.equal(next.ok,true);assert.deepEqual(next.cart.items.map(i=>i.title),['=2+2','@SUM(A1:A9)','<img src=x onerror=alert(1)>']);
 assert.equal(restore(JSON.stringify(next.cart)).ok,true);assert(next.cart.items.every(i=>i.entrySource==='manual'&&i.checkedAt===null&&i.sellerId===null&&i.variantId===null&&i.referenceIds.length===0));
});

test('byte and row caps apply before commit, including multibyte input',()=>{
 assert(codes(parseShoppingList('A'.repeat(IMPORT_LIMITS.maxBytes+1))).includes('file_too_large'));
 assert(codes(parseShoppingList('é'.repeat(IMPORT_LIMITS.maxBytes/2+1))).includes('file_too_large'));
 const fifty=header+'\n'+Array.from({length:50},(_,i)=>`A${i},1,1`).join('\n');assert.equal(parseShoppingList(fifty).ok,true);
 assert.equal(parseShoppingList(fifty+'\nextra,1,1').ok,false);
 assert.equal(parseShoppingList(header+'\n'+Array.from({length:7},()=>`A,1,99`).join('\n')).ok,false);
});

test('existing basket capacity is revalidated at append and original state stays untouched on failure',()=>{
 const original=cart(49);const next=prepareShoppingListAppend(header+'\nA,1,1\nB,1,1',original);assert.equal(next.ok,false);assert.equal(original.items.length,49);
 const fullUnits=cart(5,99);assert.equal(prepareShoppingListAppend(header+'\nA,1,6',fullUnits).ok,false);assert.equal(prepareShoppingListAppend(header+'\nA,1,5',fullUnits).ok,true);
 const preview=parseShoppingList(header+'\nA,1,1');assert.equal(preview.ok,true);assert.equal(prepareShoppingListAppend(header+'\nA,1,1',cart(50)).ok,false);
});

test('committing valid input generates fresh UUIDs; unknown identity duplicates never merge',()=>{
 const text='Name,Unit price,Qty,Item ID\nA,1,1,12345\nA,1,1,12345';
 const a=prepareShoppingListAppend(text,emptyCart()),b=prepareShoppingListAppend(text,emptyCart());assert.equal(a.ok,true);assert.equal(b.ok,true);assert.equal(a.cart.items.length,2);assert.equal(new Set([...a.cart.items,...b.cart.items].map(i=>i.key)).size,4);
 assert(a.cart.items.every(i=>/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(i.key)));assert.equal(normalize(a.cart).ok,true);
});

test('invalid preview is never partially appended or assigned keys; duplicate key factories are rejected',()=>{
 let calls=0;const next=prepareShoppingListAppend(header+'\nA,1,1\nB,NaN,1',emptyCart(),{keyFactory:()=>{calls++;return 'same';}});assert.equal(next.ok,false);assert.equal(calls,0);
 const duplicate=prepareShoppingListAppend(header+'\nA,1,1\nB,2,1',emptyCart(),{keyFactory:()=> 'same'});assert.equal(duplicate.ok,false);
});

test('delimiters and declared current limits are validated instead of coerced',()=>{
 assert.equal(parseShoppingList(header+'\n'+one,{delimiter:';'}).ok,false);assert.equal(parseShoppingList(header+'\n'+one,{existingLines:-1}).ok,false);assert.equal(parseShoppingList(header+'\n'+one,{existingUnits:501}).ok,false);
 assert.equal(parseShoppingList(header+'\n'+one,{delimiter:'|'}).ok,false);
});

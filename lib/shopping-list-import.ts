import {CART_SCHEMA,normalize,parseWalmartProduct,type CartLine,type CartState} from './cart-state';

export const IMPORT_LIMITS=Object.freeze({maxBytes:128000,maxRows:CART_SCHEMA.maxLines,maxErrors:100});
export type ImportDelimiter=','|'\t'|'|'|'lines';
export type ImportOptions={delimiter?:ImportDelimiter|'auto';existingLines?:number;existingUnits?:number};
export type ImportIssue={rowNumber:number;field:string;code:string;message:string};
export type ImportPreviewRow={rowNumber:number;title:string;unitPriceCents:number|null;quantity:number;itemId:string|null;productUrl:string|null};
export type ImportPreview={ok:boolean;delimiter:ImportDelimiter|null;rows:ImportPreviewRow[];errors:ImportIssue[];totalUnits:number;unknownPriceRows:number};
type RecordRow={rowNumber:number;cells:string[]};
type Column='name'|'price'|'qty'|'url'|'itemId';
const aliases:Record<string,Column>={'name':'name','unit price':'price','qty':'qty','url':'url','walmart url':'url','item id':'itemId','itemid':'itemId'};
const required:Column[]=['name'];
const issue=(rowNumber:number,field:string,code:string,message:string):ImportIssue=>({rowNumber,field,code,message});
const controls=/[\u0000-\u001f\u007f]/;
const blank=():ImportPreview=>({ok:false,delimiter:null,rows:[],errors:[],totalUnits:0,unknownPriceRows:0});

function tokenize(text:string,delimiter:ImportDelimiter):{records:RecordRow[];errors:ImportIssue[]}{
  const records:RecordRow[]=[],errors:ImportIssue[]=[];
  let cells:string[]=[],field='',mode:'start'|'plain'|'quoted'|'closed'='start',line=1,rowNumber=1,touched=false;
  const fail=(message:string)=>errors.push(issue(rowNumber,'row','invalid_delimited_row',message));
  const finishField=()=>{cells.push(field);field='';mode='start';};
  const finishRow=()=>{
    finishField();
    if(touched||cells.length>1||cells[0].trim())records.push({rowNumber,cells});
    cells=[];touched=false;rowNumber=line+1;
  };
  for(let i=0;i<text.length;i++){
    const c=text[i],newline=c==='\n'||c==='\r';
    if(mode==='quoted'){
      if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else mode='closed';}
      else if(newline){field+='\n';line++;if(c==='\r'&&text[i+1]==='\n')i++;}
      else field+=c;
      continue;
    }
    if(c===delimiter){finishField();touched=true;continue;}
    if(newline){finishRow();line++;if(c==='\r'&&text[i+1]==='\n')i++;
      if(records.length>IMPORT_LIMITS.maxRows+1){fail(`Keep at most ${IMPORT_LIMITS.maxRows} product rows.`);break;}continue;}
    if(mode==='closed'){
      if(c===' ')continue;
      fail('After a closing quote, use a delimiter or a new row. Escape a quote inside a field as two double quotes.');break;
    }
    if(c==='"'){
      if(mode!=='start'){fail('Put the whole field in double quotes when it contains quotes or delimiters; escape each inner quote as "".');break;}
      mode='quoted';touched=true;continue;
    }
    field+=c;mode='plain';
  }
  if(!errors.length){
    if(mode==='quoted')fail('This quoted field is not closed. Add its closing double quote.');
    else if(field.length||cells.length||touched)finishRow();
  }
  return {records,errors};
}

function headers(record:RecordRow|undefined):{columns:(Column|null)[];errors:ImportIssue[];score:number}{
  if(!record)return {columns:[],errors:[issue(1,'header','missing_header','Start with a Name header. Unit price, Qty, URL and Item ID columns are optional.')],score:0};
  const seen=new Set<Column>(),errors:ImportIssue[]=[],columns=record.cells.map(value=>{
    const name=value.trim().toLowerCase().replace(/ +/g,' '),column=!controls.test(value)&&Object.hasOwn(aliases,name)?aliases[name]:null;
    if(!column)errors.push(issue(record.rowNumber,'header','unknown_header',`Unknown header “${value.slice(0,70)}”. Use Name, Unit price, Qty, URL/Walmart URL, or Item ID/itemId.`));
    else if(seen.has(column))errors.push(issue(record.rowNumber,'header','duplicate_header',`The ${value.trim()} column appears more than once.`));
    else seen.add(column);
    return column;
  });
  for(const key of required)if(!seen.has(key))errors.push(issue(record.rowNumber,'header','missing_header',`The Name header is required. Unit price and Qty columns are optional.`));
  return {columns,errors,score:required.filter(key=>seen.has(key)).length};
}

export function parseImportMoney(raw:string):number|null|undefined{
  if(controls.test(raw))return undefined;
  const value=raw.trim();if(value==='')return null;
  const match=/^\$?((?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+))(?:\.(\d{1,2}))?$/.exec(value);
  if(!match)return undefined;
  const dollars=Number(match[1].replaceAll(',','')),cents=dollars*100+Number((match[2]||'').padEnd(2,'0'));
  return Number.isSafeInteger(cents)&&cents>=0&&cents<=CART_SCHEMA.maxUnitPriceCents?cents:undefined;
}

export function parseShoppingList(input:unknown,options:ImportOptions={}):ImportPreview{
  const result=blank();
  const add=(error:ImportIssue)=>{if(result.errors.length<IMPORT_LIMITS.maxErrors)result.errors.push(error);};
  if(typeof input!=='string'||input.length>IMPORT_LIMITS.maxBytes||new TextEncoder().encode(input).byteLength>IMPORT_LIMITS.maxBytes){add(issue(1,'file','file_too_large',`Use plain text up to ${IMPORT_LIMITS.maxBytes.toLocaleString('en-US')} UTF-8 bytes.`));return result;}
  const text=input.replace(/^\uFEFF/,'');
  const existingLines=options.existingLines??0,existingUnits=options.existingUnits??0;
  if(!Number.isSafeInteger(existingLines)||existingLines<0||existingLines>CART_SCHEMA.maxLines||!Number.isSafeInteger(existingUnits)||existingUnits<0||existingUnits>CART_SCHEMA.maxUnits){add(issue(1,'cart','invalid_cart_limits','Refresh the current basket before importing.'));return result;}
  if(options.delimiter!==undefined&&!['auto',',','\t','|','lines'].includes(options.delimiter)){add(issue(1,'delimiter','invalid_delimiter','Choose a plain list, comma, tab or pipe format.'));return result;}
  if(options.delimiter==='lines'){
    result.delimiter='lines';
    for(const [index,raw] of text.split(/\r\n|\n|\r/).entries()){
      if(!raw.trim())continue;
      let title=raw.trim().replace(/^(?:[-*•]|\d+[.)])(?:\s+|$)/,'').replace(/^\[[ xX]\]\s*/,'').trim();
      let itemId:string|null=null,productUrl:string|null=null;
      if(/^https?:/i.test(title)){
        const product=parseWalmartProduct(title);
        if(!product.ok){add(issue(index+1,'URL','invalid_product_url','Use a complete HTTPS Walmart product link, or enter the item name instead.'));continue;}
        itemId=product.value.itemId;productUrl=product.value.url;title=`Walmart item ${itemId}`;
      }
      if(!title||title.length>CART_SCHEMA.maxTitleLength||controls.test(raw)){add(issue(index+1,'Name','invalid_name',`Enter one item name per line, up to ${CART_SCHEMA.maxTitleLength} characters. Use spreadsheet mode for tab-separated columns.`));continue;}
      if(result.rows.length>=IMPORT_LIMITS.maxRows){add(issue(index+1,'row','row_limit',`Keep at most ${IMPORT_LIMITS.maxRows} product rows.`));break;}
      result.rows.push({rowNumber:index+1,title,unitPriceCents:null,quantity:1,itemId,productUrl});
    }
    result.totalUnits=result.rows.length;result.unknownPriceRows=result.rows.length;
    if(!result.rows.length&&!result.errors.length)add(issue(1,'row','missing_rows','Add at least one item name.'));
    if(existingLines+result.rows.length>CART_SCHEMA.maxLines)add(issue(0,'cart','line_limit',`This list would exceed ${CART_SCHEMA.maxLines} basket lines. Import fewer items.`));
    if(existingUnits+result.totalUnits>CART_SCHEMA.maxUnits)add(issue(0,'cart','unit_limit',`This list would exceed ${CART_SCHEMA.maxUnits} units. Import fewer items.`));
    result.ok=result.rows.length>0&&!result.errors.length;return result;
  }
  const delimiters:ImportDelimiter[]=!options.delimiter||options.delimiter==='auto'?[',','\t','|']:[options.delimiter];
  const candidates=delimiters.map(delimiter=>{const parsed=tokenize(text,delimiter);return {delimiter,...parsed,header:headers(parsed.records[0])};});
  const valid=candidates.filter(candidate=>!candidate.header.errors.length);
  let candidate=valid[0];
  if(valid.length>1){
    // A one-column Name sheet needs no separator. Accept ties only when every
    // candidate preserves the exact same records and parse errors.
    const interpretation=(value:typeof valid[number])=>JSON.stringify({records:value.records,errors:value.errors});
    if(!valid.every(value=>interpretation(value)===interpretation(candidate))){add(issue(1,'delimiter','ambiguous_delimiter','Choose a delimiter explicitly; this sheet has more than one interpretation. Quote names containing the selected delimiter.'));return result;}
  }
  if(!candidate){
    const highest=Math.max(...candidates.map(item=>item.header.score));const best=candidates.filter(item=>item.header.score===highest);
    candidate=best[0];
    if(highest===0&&delimiters.length>1){add(issue(1,'header','missing_header','Use a Name header with optional Unit price, Qty, URL or Item ID columns, separated by commas, tabs or pipes. Full cart-page text and line totals are not supported.'));return result;}
  }
  result.delimiter=candidate.delimiter;
  candidate.header.errors.forEach(add);candidate.errors.forEach(add);
  if(candidate.header.errors.length)return result;
  const rows=candidate.records.slice(1);
  if(!rows.length&&!result.errors.length)add(issue(candidate.records[0].rowNumber+1,'row','missing_rows','Add at least one product row under the header.'));
  if(rows.length>IMPORT_LIMITS.maxRows)add(issue(rows[IMPORT_LIMITS.maxRows].rowNumber,'row','row_limit',`Keep at most ${IMPORT_LIMITS.maxRows} product rows.`));
  for(const record of rows.slice(0,IMPORT_LIMITS.maxRows)){
    const before=result.errors.length;let validRow=true;
    const rowError=(field:string,code:string,message:string)=>{validRow=false;add(issue(record.rowNumber,field,code,message));};
    if(record.cells.length!==candidate.header.columns.length){rowError('row','column_count',`Expected ${candidate.header.columns.length} columns, received ${record.cells.length}. Quote fields containing the delimiter.`);continue;}
    const fields:Partial<Record<Column,string>>={};candidate.header.columns.forEach((column,index)=>{if(column)fields[column]=record.cells[index];});
    const title=fields.name!.trim();
    if(!title||title.length>CART_SCHEMA.maxTitleLength||controls.test(fields.name!))rowError('Name','invalid_name',`Enter a name of 1–${CART_SCHEMA.maxTitleLength} characters without tabs or newlines.`);
    const unitPriceCents=parseImportMoney(fields.price??'');
    if(unitPriceCents===undefined)rowError('Unit price','invalid_money','Enter a nonnegative unit price such as 12.34 or $12.34 (up to $1,000,000.00), or leave it blank for unknown. Ranges, formulas and line totals are not supported.');
    const rawQty=fields.qty??'1',qty=rawQty.trim();const quantity=!controls.test(rawQty)&&/^[1-9]\d?$/.test(qty)?Number(qty):0;
    if(quantity<1||quantity>CART_SCHEMA.maxQuantity)rowError('Qty','invalid_quantity','Enter a whole quantity from 1 to 99.');
    let itemId:string|null=null,productUrl:string|null=null;
    const suppliedId=fields.itemId?.trim()||'',suppliedUrl=fields.url?.trim()||'';
    if(suppliedId){
      if(controls.test(fields.itemId!)||!/^[1-9]\d{0,19}$/.test(suppliedId))rowError('Item ID','invalid_item_id','Enter a positive Walmart item number of up to 20 digits; do not use scientific notation.');
      else{itemId=suppliedId;productUrl=`https://www.walmart.com/ip/${suppliedId}`;}
    }
    if(suppliedUrl){
      // The URL column is deliberately a URL, even though the shared manual helper also accepts IDs.
      const parsed=!controls.test(fields.url!)&&/^https:\/\//i.test(suppliedUrl)?parseWalmartProduct(suppliedUrl):null;
      if(!parsed?.ok)rowError('URL','invalid_product_url','Use a direct Walmart HTTPS /ip/ product URL, or leave URL blank and supply Item ID.');
      else if(itemId&&itemId!==parsed.value.itemId)rowError('Item ID','identity_mismatch','The URL and Item ID identify different products. Correct one of them.');
      else{itemId=parsed.value.itemId;productUrl=parsed.value.url;}
    }
    if(!validRow||result.errors.length!==before)continue;
    result.rows.push({rowNumber:record.rowNumber,title,unitPriceCents:unitPriceCents!,quantity,itemId,productUrl});
    result.totalUnits+=quantity;if(unitPriceCents===null)result.unknownPriceRows++;
    if(existingLines+result.rows.length>CART_SCHEMA.maxLines)rowError('cart','line_limit',`This import would exceed ${CART_SCHEMA.maxLines} basket lines. Remove an existing item or import fewer rows.`);
    if(existingUnits+result.totalUnits>CART_SCHEMA.maxUnits)rowError('Qty','unit_limit',`This row would take the basket above ${CART_SCHEMA.maxUnits} units. Reduce quantities or remove items.`);
  }
  if(result.errors.length===IMPORT_LIMITS.maxErrors)result.errors[IMPORT_LIMITS.maxErrors-1]=issue(0,'file','error_limit','Additional errors may be omitted. Fix the listed rows and preview again.');
  result.ok=result.errors.length===0&&result.rows.length>0;
  return result;
}

export function prepareShoppingListAppend(text:string,current:CartState,options:{delimiter?:ImportDelimiter|'auto';keyFactory?:()=>string}={}):
  {ok:true;preview:ImportPreview;cart:CartState}|{ok:false;preview:ImportPreview}{
  const checked=normalize(current);
  if(!checked.ok){const preview=blank();preview.errors=[issue(0,'cart','invalid_current_cart','The current basket must be valid before importing.')];return {ok:false,preview};}
  const preview=parseShoppingList(text,{delimiter:options.delimiter,existingLines:checked.value.items.length,existingUnits:checked.value.items.reduce((sum,item)=>sum+item.quantity,0)});
  if(!preview.ok)return {ok:false,preview};
  try{
    const keyFactory=options.keyFactory??(()=>crypto.randomUUID());
    const lines:CartLine[]=preview.rows.map(row=>({key:keyFactory(),title:row.title,itemId:row.itemId,sellerId:null,variantId:null,listingOfferId:null,unitPriceCents:row.unitPriceCents,quantity:row.quantity,entrySource:'manual',checkedAt:null,referenceIds:[]}));
    const next=normalize({...checked.value,items:[...checked.value.items,...lines]});
    if(!next.ok){preview.ok=false;preview.errors=next.errors.map(error=>issue(0,'cart',error.code,error.message));return {ok:false,preview};}
    return {ok:true,preview,cart:next.value};
  }catch{preview.ok=false;preview.errors=[issue(0,'cart','commit_preparation_failed','The import could not be prepared. Preview again before adding it.')];return {ok:false,preview};}
}

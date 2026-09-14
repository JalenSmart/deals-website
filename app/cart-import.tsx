"use client";

import {useEffect,useMemo,useRef,useState,type ChangeEvent} from 'react';
import {Check,ChevronDown,FileInput,Minus,Upload} from 'lucide-react';
import {IMPORT_LIMITS,parseShoppingList,type ImportDelimiter} from '../lib/shopping-list-import';
import './cart-import.css';

type Props={existingLines:number;existingUnits:number;onImport:(text:string,delimiter:ImportDelimiter|'auto')=>void};
const example='Oat milk\nEggs\nPaper towels';
const spreadsheetExample='Name,Qty\nOat milk,2\nPaper towels,1';
const usd=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);

export default function CartImport(props:Props){
  const [open,setOpen]=useState(false),button=useRef<HTMLButtonElement>(null);
  const close=()=>{setOpen(false);requestAnimationFrame(()=>button.current?.focus());};
  return <div className="wcp-import-wrap">
    <button className="wcp-add-manual" ref={button} aria-expanded={open} aria-controls="wcp-import-form" onClick={()=>setOpen(!open)}><span><FileInput size={18}/> Import a shopping list</span>{open?<Minus size={16}/>:<ChevronDown size={16}/>}</button>
    {open&&<ShoppingListForm {...props} onClose={close}/>}
  </div>;
}

function ShoppingListForm({existingLines,existingUnits,onImport,onClose}:Props&{onClose:()=>void}){
  const [text,setText]=useState(''),[delimiter,setDelimiter]=useState<ImportDelimiter|'auto'>('lines');
  const [showPreview,setShowPreview]=useState(false),[error,setError]=useState(''),[reading,setReading]=useState(false);
  const fileGeneration=useRef(0),previewHeading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>()=>{fileGeneration.current++;},[]);
  const preview=useMemo(()=>showPreview?parseShoppingList(text,{delimiter,existingLines,existingUnits}):null,[showPreview,text,delimiter,existingLines,existingUnits]);
  const changeText=(value:string)=>{
    fileGeneration.current++;setReading(false);setShowPreview(false);
    if(value.length>IMPORT_LIMITS.maxBytes||new TextEncoder().encode(value).byteLength>IMPORT_LIMITS.maxBytes){setText('');setError('The pasted list exceeds 128 KB. Nothing was kept or added; paste a smaller list.');return;}
    setText(value);setError('');
  };
  async function readFile(event:ChangeEvent<HTMLInputElement>){
    const file=event.target.files?.[0];event.target.value='';if(!file)return;
    const generation=++fileGeneration.current;setReading(false);setText('');setError('');setShowPreview(false);
    if(file.size>IMPORT_LIMITS.maxBytes){setError('Choose a plain-text file up to 128 KB.');return;}
    if(!/\.(csv|tsv|txt)$/i.test(file.name)){setError('Choose a .csv, .tsv or .txt file.');return;}
    setReading(true);
    try{
      const bytes=await file.arrayBuffer();
      if(fileGeneration.current!==generation)return;
      if(bytes.byteLength>IMPORT_LIMITS.maxBytes)throw new Error('File is too large.');
      const decoded=new TextDecoder('utf-8',{fatal:true}).decode(bytes);setText(decoded);if(/\.csv$/i.test(file.name))setDelimiter('auto');else if(/\.tsv$/i.test(file.name))setDelimiter('\t');else setDelimiter('lines');
    }catch{if(fileGeneration.current===generation)setError('This file could not be read. Save it as UTF-8 CSV or paste its plain text below.');}
    finally{if(fileGeneration.current===generation)setReading(false);}
  }
  function add(){
    if(!preview?.ok||reading)return;
    try{onImport(text,delimiter);onClose();}catch(value){setError(value instanceof Error?value.message:'The list could not be added. Review it and try again.');}
  }
  return <form id="wcp-import-form" className="wcp-entry-form wcp-import" onSubmit={event=>{event.preventDefault();setError('');setShowPreview(true);requestAnimationFrame(()=>previewHeading.current?.focus());}}>
    <div><h3>Bring your whole list.</h3><p className="wcp-form-note">Paste one item name or Walmart product link per line, or upload a plain text list. No prices or headers needed. After adding it, choose a Walmart match for each item to look for saved coupons.</p></div>
    <details className="wcp-import-help"><summary>Format and example</summary><p>For a plain list, write one product per line. Each starts at quantity 1 with an unknown price. Bullet points are optional. Walmart HTTPS product links keep their exact item number; prices stay unknown until matched. For spreadsheets, choose a separator below and start with a <strong>Name</strong> header. <strong>Unit price</strong> and <strong>Qty</strong> columns are optional; omitted quantities start at 1. Add an optional <strong>URL</strong> or <strong>Item ID</strong> column for exact Walmart product matching. Prices are USD per unit; leave a price blank if unknown.</p><pre>{delimiter==='lines'?example:spreadsheetExample}</pre><p>Comma, tab and pipe separators work. Quote names containing commas. Up to 50 basket lines and 500 units in total; 99 units per line. Full cart-page text and line totals need editing into this format first.</p></details>
    <div className="wcp-import-source"><label className="wcp-import-file"><Upload size={16}/><span>{reading?'Reading file…':'Choose a text file'}</span><input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" onChange={event=>void readFile(event)} aria-label="Choose a shopping list file"/></label><label className="wcp-import-delimiter">List format<select value={delimiter} disabled={reading} onChange={event=>{setDelimiter(event.target.value as ImportDelimiter|'auto');setShowPreview(false);setError('');}}><option value="lines">Plain list — one item per line</option><option value="auto">Spreadsheet — detect separator</option><option value=",">Comma (CSV)</option><option value={'\t'}>Tab (spreadsheet)</option><option value="|">Pipe (|)</option></select></label></div>
    <label>Shopping list text<textarea value={text} onChange={event=>changeText(event.target.value)} placeholder={delimiter==='lines'?example:spreadsheetExample} rows={6} spellCheck={false} autoComplete="off" aria-describedby="wcp-import-privacy"/></label>
    <p id="wcp-import-privacy" className="wcp-form-note">The file and pasted text stay in this tab. Only items you add are saved on this browser. Plain-list prices stay unknown until you choose a product match or enter a price.</p>
    {error&&<p className="wcp-error" role="alert">{error}</p>}
    {preview&&<section className="wcp-import-preview" aria-labelledby="wcp-import-preview-title">
      <h3 id="wcp-import-preview-title" ref={previewHeading} tabIndex={-1}>{preview.ok?'Ready to review':'Fix the list before adding'}</h3>
      {!!preview.errors.length&&<ul className="wcp-import-errors" aria-label="Import errors">{preview.errors.map((issue,index)=><li key={index}><strong>{issue.rowNumber?`Row ${issue.rowNumber}`:'Basket'}:</strong> {issue.message}</li>)}</ul>}
      {!!preview.rows.length&&<><p className="wcp-form-note">{preview.rows.length} {preview.rows.length===1?'line':'lines'} · {preview.totalUnits} {preview.totalUnits===1?'unit':'units'}{preview.unknownPriceRows?` · ${preview.unknownPriceRows} with unknown prices`:''}{!preview.ok?' · Nothing has been added.':''}</p><div className="wcp-import-rows" tabIndex={0} role="region" aria-label="Shopping list preview"><ul>{preview.rows.map(row=><li key={row.rowNumber}><div><strong>{row.title}</strong><span>Row {row.rowNumber}{row.itemId?` · Walmart item ${row.itemId}`:' · Choose a Walmart match after adding'}</span></div><div><strong>{row.unitPriceCents===null?'Unknown price':usd(row.unitPriceCents)}</strong><span>each × {row.quantity}</span></div></li>)}</ul></div></>}
    </section>}
    <div className="wcp-form-actions"><button type="submit" className="wcp-secondary-button" disabled={reading||!text.trim()}>Preview list</button>{preview?.ok&&<button type="button" className="wcp-secondary-button" onClick={add} disabled={reading}><Check size={16}/> Add {preview.rows.length} {preview.rows.length===1?'line':'lines'} to basket</button>}<button type="button" className="wcp-text-button" onClick={onClose}>Cancel import</button></div>
  </form>;
}

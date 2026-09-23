export type ScanLane = "all" | "penny" | "fast" | "heavy";
export function validScanLane(value:string):value is ScanLane {
  return value==="all"||value==="penny"||value==="fast"||value==="heavy";
}
export function parseScanLane(params: URLSearchParams): ScanLane | null {
  const values=params.getAll("lane");
  if(values.length===0)return "all";
  if(values.length!==1)return null;
  return validScanLane(values[0])?values[0]:null;
}
// Priority only changes queue placement. Each source keeps its own due time,
// lease and backoff; a priority source is never proof of a local penny price.
export function pennySource(id:string):boolean {
  return ["homedepot","dollargeneral","lowes"].includes(id);
}
export function fastSource(id:string, hasKeepa:boolean, hasBestBuy=false):boolean {
  return ["steam","cheapshark","gamerpower"].includes(id)||(id==="bestbuy"&&hasBestBuy)||(id==="amazon"&&hasKeepa);
}

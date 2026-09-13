export type ScanLane = "all" | "fast" | "heavy";
export function parseScanLane(params: URLSearchParams): ScanLane | null {
  const values=params.getAll("lane");
  if(values.length===0)return "all";
  if(values.length!==1)return null;
  return values[0]==="all"||values[0]==="fast"||values[0]==="heavy"?values[0]:null;
}
export function fastSource(id:string, hasKeepa:boolean, hasBestBuy=false):boolean {
  return ["steam","cheapshark","gamerpower"].includes(id)||(id==="bestbuy"&&hasBestBuy)||(id==="amazon"&&hasKeepa);
}

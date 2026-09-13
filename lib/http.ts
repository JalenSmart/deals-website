// GET cache validators use weak comparison; a CDN may add W/ during compression.
export function matchesEtag(header:string|null,etag:string){
  return !!header&&header.split(",").some(value=>value.trim()==="*"||value.trim().replace(/^W\//,"")===etag.replace(/^W\//,""));
}

export type SourceFreshness={
  asOf:number;total:number;known:number;unknown:number;
  within15Minutes:number;overOneHour:number;
  medianAgeMs:number|null;p95AgeMs:number|null;oldestAgeMs:number|null;
};

/** Listing observation ages, never source-event detection latency. */
export function createSourceFreshness(now:number){
  if(!Number.isSafeInteger(now)||now<=0||now>8_640_000_000_000_000)throw new TypeError('Invalid freshness time');
  const groups=new Map<string,{ages:number[];unknown:number;within:number;older:number}>();
  function record(source:string,lastChecked:string){
    let group=groups.get(source);if(!group){group={ages:[],unknown:0,within:0,older:0};groups.set(source,group);}
    const checked=Date.parse(lastChecked);
    if(!Number.isSafeInteger(checked)||checked<=0||checked>now){group.unknown++;return;}
    const age=now-checked;group.ages.push(age);
    if(age<=15*60000)group.within++;if(age>3600000)group.older++;
  }
  function summarize(source:string):SourceFreshness{
    const group=groups.get(source),ages=group?.ages??[],known=ages.length,unknown=group?.unknown??0;
    const sorted=[...ages].sort((a,b)=>a-b),middle=Math.floor(known/2);
    return {asOf:now,total:known+unknown,known,unknown,within15Minutes:group?.within??0,overOneHour:group?.older??0,
      medianAgeMs:known?(known%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2):null,
      p95AgeMs:known?sorted[Math.ceil(known*.95)-1]:null,oldestAgeMs:known?sorted[known-1]:null};
  }
  return {record,summarize};
}

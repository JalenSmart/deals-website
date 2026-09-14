const months=['january','february','march','april','may','june','july','august','september','october','november','december'];
const date=(year:string,month:string,day:string)=>`${year}-${month.padStart(2,'0')}-${day.padStart(2,'0')}`;

/** Keep published rewards separate from checkout discounts and from account eligibility. */
export function walgreensRewardEvidence(title:string,terms:string[]){
  if(typeof title!=='string'||!title||title.length>500||!Array.isArray(terms)||!terms.length||terms.length>20||terms.some(term=>typeof term!=='string'||!term||term.length>10000))return null;
  const text=terms.join(' ');
  if(!/Must be a myWalgreens[®™]? member(?:\.| and clip )/.test(text)||!/Walgreens Cash rewards good on future purchases\./.test(text)||/\bcode\b/i.test(title+' '+text))return null;
  const clip=/^Earn \$\d{1,4} W Cash rewards when you spend \$\d{1,4}\+$/.test(title);
  const account=/^(?:Buy [1-9]\d?\+ (?:on )?select |Spend \$[1-9]\d{0,3}\+ on select )(Pampers|Old Spice|P&G brands|Beauty items), Earn \$[1-9]\d{0,3} W Cash [Rr]eward\*$/.exec(title);
  if(!clip&&!account)return null;
  if(account&&(account[1]==='Beauty items'?!text.includes('Eligible purchases include select items in cosmetics, nails, accessories, haircare, sun care, skin care, cotton, and travel and trial.'):!text.includes(`Offer valid on select ${account[1]}.`)))return null;
  let validFromDate:string|null=null,validThroughDate:string,timingNote:string,remainder=text;
  if(clip){
    const windows=[...text.matchAll(/Single use offer valid (\d{1,2})\/(\d{1,2})\/(\d{2})-(\d{1,2})\/(\d{1,2})\/(\d{2})\./g)];
    if(windows.length!==1||!text.includes('clip offer to your myWalgreens® account to earn rewards in store and online.'))return null;
    const w=windows[0];validFromDate=date('20'+w[3],w[1],w[2]);validThroughDate=date('20'+w[6],w[4],w[5]);
    remainder=remainder.replace(w[0],'');timingNote='The store supplies calendar dates without an exact start or end time or time zone.';
  }else{
    const deadlines=[...text.matchAll(/Orders must be placed by ([A-Za-z]+) (\d{1,2})(?:st|nd|rd|th)?, (\d{4}) at 11:59 CT to qualify\./g)];
    if(deadlines.length!==1||!text.startsWith('Offer valid only on Walgreens.com.')||!text.includes('Must be logged into account at the time of checkout.')||!text.includes('Walgreens Cash rewards will be applied to your myWalgreens™ account after entire order is shipped or picked up.'))return null;
    const d=deadlines[0],month=months.indexOf(d[1].toLowerCase())+1;if(!month)return null;
    validThroughDate=date(d[3],String(month),d[2]);remainder=remainder.replace(d[0],'');
    timingNote='The source says 11:59 CT but omits AM or PM. The exact cutoff is unconfirmed; this listing uses a conservative date boundary.';
  }
  if(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d|\b\d{1,2}\/\d{1,2}\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}\b|\b(?:expires?|ends?|starts?|begins?|until|today|tomorrow|tonight|activation|vaccin\w*)\b|\bvalid\s+(?:from|between|until|through)\b/i.test(remainder))return null;
  const slug=title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');if(!slug||slug.length>350)return null;
  return {id:`walgreens:reward:${slug}:${validThroughDate}`,validFromDate,validThroughDate,timingNote,
    subtitle:clip?'Clip the offer to your myWalgreens account. Rewards are for a future purchase; single use.':'Sign in to your myWalgreens account. Rewards arrive after the entire order is shipped or picked up.',
    rewardRedemption:clip?'clip' as const:'account' as const};
}

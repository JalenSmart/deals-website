/** Only source-confirmed in-store redemption; never a code or cart discount. */
export function jcpenneyInStoreEvidence(title:string,terms:string[]){
  if(typeof title!=='string'||title.length>500||!Array.isArray(terms)||!terms.length||terms.length>20||terms.some(t=>typeof t!=='string'||!t||t.length>10000))return null;
  const text=terms.join(' '),teacher=/^TEACHER APPRECIATION! - EXTRA ([1-9]\d?)% OFF select apparel, shoes, accessories, fine jewelry and home purchases with valid Teacher ID$/.exec(title),salon=/^JCPenney Salon - ([1-9]\d?)% OFF \$([1-9]\d{0,3}) OR MORE select salon services new clients only$/.exec(title);
  if(teacher){
    if(!text.startsWith(`*Extra ${teacher[1]}% off select original, regular and sale-priced apparel, shoes, accessories, fine jewelry and home purchases with valid Teacher ID.`)||!text.includes('Offer good in store only, excluding taxes and shipping charges, ')||!text.includes('Valid Teacher ID must be presented with purchase.'))return null;
  }else if(salon){
    if(!text.startsWith(`*${salon[1]}% off any salon service of $${salon[2]} or more at JCPenney Salon, excluding taxes, valid `)||!text.includes('New clients only.')||!text.includes('Offer may not be available at all salons and is subject to change without notice.')||!text.includes('Cannot be combined with any other coupon or discount offer.'))return null;
  }else return null;
  if(/\bonline code\b|\b(?:expires?|ends?|starts?|begins?|until|today|tomorrow|tonight)\b|\b\d{1,2}:\d{2}\b/i.test(text))return null;
  const windows=[...text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{2})\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{2})\b/g)];
  if(windows.length!==1)return null;
  const remainder=text.replace(windows[0][0],'');
  if(/\b\d{1,2}\/\d{1,2}\b|\b\d{4}-\d{2}-\d{2}\b|\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d/.test(remainder))return null;
  const date=(m:string,d:string,y:string)=>`20${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`,w=windows[0];
  return {inStoreRedemption:teacher?'teacher-id' as const:'original-barcode' as const,
    subtitle:teacher?'In store only. Present valid Teacher ID with purchase; product exclusions apply.':`New salon clients only. A service purchase of $${salon![2]} or more is required; not available at all salons. Open the original offer for its barcode.`,
    validFromDate:date(w[1],w[2],w[3]),validThroughDate:date(w[4],w[5],w[6])};
}

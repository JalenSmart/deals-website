import publisherMerchants from './dealnews-merchants.json';
const directRetailers=[
  ['dollartree','Dollar Tree','https://www.dollartree.com/'],
  ['popshelf','pOpshelf','https://www.popshelf.com/'],
  ['harborfreight','Harbor Freight','https://go.harborfreight.com/'],
  ['jcpenney','JCPenney','https://www.jcpenney.com/m/jcpenney-coupons'],
  ['aldi','ALDI','https://www.aldi.us/store/aldi/pages/price-drops'],['lidl','Lidl','https://www.lidl.com/c/lidl-plus/'],
  ["ebay","eBay","https://www.ebay.com/deals"],["disneystore","Disney Store","https://www.disneystore.com/"],["lg","LG","https://www.lg.com/us/promotions"],["mattressfirm","Mattress Firm","https://www.mattressfirm.com/sale"],
  ["amazon","Amazon","https://www.amazon.com/deals"],["walmart","Walmart","https://www.walmart.com/shop/deals/clearance"],["bestbuy","Best Buy","https://www.bestbuy.com/"],["homedepot","The Home Depot","https://www.homedepot.com/daily-deals"],["lowes","Lowe’s","https://www.lowes.com/"],["ikea","IKEA","https://www.ikea.com/us/en/offers/"],["samsclub","Sam’s Club","https://www.samsclub.com/browse/clearance/1150109"],["costco","Costco","https://www.costco.com/o/-/warehouse-savings"],["microcenter","Micro Center","https://www.microcenter.com/site/content/clearance-outlet.aspx"],["target","Target","https://www.target.com/c/clearance/-/N-5q0ga"],["woot","Woot","https://www.woot.com/alldeals"],["newegg","Newegg","https://www.newegg.com/todays-deals"],["nike","Nike","https://www.nike.com/w/sale-3yaep"],["oldnavy","Old Navy","https://oldnavy.gap.com/shop/clearance"],["ulta","Ulta Beauty","https://www.ulta.com/promotion/sale"],["carters","Carter’s","https://www.carters.com/c/clearance"],["rei","REI","https://www.rei.com/f/scd-deals"],["bhphoto","B&H Photo","https://www.bhphotovideo.com/find/dealZone.jsp"],["adorama","Adorama","https://www.adorama.com/g/deals"],["steam","Steam","https://store.steampowered.com/"],
].map(([id,name,url])=>({id,name,url,kind:"retailer" as const}));
export const retailerDirectory=[...directRetailers,...publisherMerchants.filter(merchant=>!directRetailers.some(store=>store.id===merchant.retailerId)).map(merchant=>({id:merchant.retailerId,name:merchant.name,url:merchant.retailerUrl||'',kind:'retailer' as const}))];
export const nearbyBrands=[
  ["sephora","Sephora"],["footlocker","Foot Locker"],["dsw","DSW"],["bathbodyworks","Bath & Body Works"],["kroger","Kroger"],["mcdonalds","McDonald’s"],["chipotle","Chipotle"],["starbucks","Starbucks"],["dunkin","Dunkin’"],["tacobell","Taco Bell"],
].map(([id,name])=>({id,name,kind:"nearby" as const}));

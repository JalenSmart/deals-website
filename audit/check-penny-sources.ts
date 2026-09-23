import {writeFile} from 'node:fs/promises';
import {collectPennyLeads} from '../lib/penny-lead-sources';
const snapshot = await collectPennyLeads();
await writeFile('audit/penny-lead-live-results.json', JSON.stringify(snapshot, null, 2));
console.log(JSON.stringify({sources: snapshot.sources, total: snapshot.leads.length,
  nc: snapshot.leads.filter(lead => lead.states.includes('NC')).map(lead => ({sku: lead.productId, title: lead.title, cities: lead.cities.filter(city => city.state === 'NC'), reportedAt: lead.reportedAt}))}, null, 2));

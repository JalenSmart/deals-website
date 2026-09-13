import {env} from 'cloudflare:workers';
import {config,consumeLimit} from './storage';
import {createLocalReportRepository} from './local-report-repository';
import {createLocalReportApi} from './local-report-api';

export const localReportApi=createLocalReportApi({config,consumeLimit,repository:()=>{
  const db=(env as unknown as {DB?:D1Database}).DB;
  if(!db)throw new Error('Local evidence storage is unavailable');
  return createLocalReportRepository(db);
}});

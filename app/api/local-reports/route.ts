import {localReportApi} from '../../../lib/local-report-service';
export const dynamic='force-dynamic';
export const GET=(request:Request)=>localReportApi.publicGet(request);

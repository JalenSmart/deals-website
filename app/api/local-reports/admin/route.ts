import {localReportApi} from '../../../../lib/local-report-service';
export const dynamic='force-dynamic';
export const GET=(request:Request)=>localReportApi.adminGet(request);
export const POST=(request:Request)=>localReportApi.adminPost(request);

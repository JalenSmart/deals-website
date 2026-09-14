import {createFeedTiming} from '../lib/feed-timing.ts';
// Keep existing behavioral tests quiet while exercising the real timing wrapper.
export const feedTiming={createFeedTiming:scope=>createFeedTiming(scope,{sample:()=>1,write:()=>{}})};

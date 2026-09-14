import test from 'node:test';
import assert from 'node:assert/strict';
import {runProbes} from './public-promotion-cases.mjs';
import {validatePublicPromotions} from '../lib/public-promotions.ts';
test('independent real-fixture promotion ingress boundary matrix',async()=>{const result=await runProbes(validatePublicPromotions);assert.equal(result.total,142);assert.deepEqual(result.failed,[]);assert.equal(result.passed,result.total);});

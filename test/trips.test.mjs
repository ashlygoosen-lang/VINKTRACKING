import test from 'node:test';
import assert from 'node:assert/strict';
import {segmentTrips,kmBetween,csvForPositions} from '../web/trips.js';
const p=(minutes,lat,speed)=>({fixTime:new Date(Date.UTC(2027,0,1,0,minutes)).toISOString(),lat,lon:18.4,speedKmh:speed});
test('GPS journey segmentation splits recording gaps; distance is estimated',()=>{
 const trips=segmentTrips([p(0,-33.9,20),p(1,-33.899,20),p(30,-33.89,20),p(31,-33.889,20)]);
 assert.equal(trips.length,2);assert.equal(trips[0].points.length,2);assert.equal(trips[1].points.length,2);
 assert.ok(kmBetween(p(0,-33.9,20),p(1,-33.899,20))>0);
 assert.ok(csvForPositions(trips[0].points).includes('fixTime,lat,lon,speedKmh'));
});

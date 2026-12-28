const rad=x=>x*Math.PI/180;
export function kmBetween(a,b){
 const dlat=rad(b.lat-a.lat),dlon=rad(b.lon-a.lon);
 const h=Math.sin(dlat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dlon/2)**2;
 return 6371*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));
}
export function segmentTrips(input){
 const points=[...input].filter(p=>Number.isFinite(Date.parse(p.fixTime))&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)).sort((a,b)=>Date.parse(a.fixTime)-Date.parse(b.fixTime));
 const groups=[];let current=[],idleSince=null;
 function flush(){if(current.length>1)groups.push(current);current=[];idleSince=null}
 for(const p of points){
  if(current.length){
   const prior=current.at(-1),gap=Date.parse(p.fixTime)-Date.parse(prior.fixTime);
   if(gap>900000||gap<=0){flush()}
  }
  const moving=(p.speedKmh??0)>3||p.motion===true;
  if(!current.length){if(moving)current=[p];continue}
  current.push(p);
  if(!moving){idleSince??=Date.parse(p.fixTime);if(Date.parse(p.fixTime)-idleSince>=300000)flush()}else idleSince=null;
 }
 flush();
 return groups.map(points=>{
  let distance=0,skipped=0;
  for(let i=1;i<points.length;i++){const k=kmBetween(points[i-1],points[i]),hours=(Date.parse(points[i].fixTime)-Date.parse(points[i-1].fixTime))/3600000;if(hours>0&&k/hours<220)distance+=k;else skipped++}
  return {points,distanceKm:Math.round(distance*10)/10,start:points[0].fixTime,end:points.at(-1).fixTime,skipped};
 });
}
export function csvForPositions(points){
 const fields=['fixTime','lat','lon','speedKmh','heading','ignition','motion','voltage'];
 const cell=x=>'"'+String(x??'').replace(/"/g,'""')+'"';
 return [fields.join(','),...points.map(p=>fields.map(k=>cell(p[k])).join(','))].join('\r\n');
}

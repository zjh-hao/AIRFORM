// South China University of Technology
// December 12, 2026 21:48 Beijing Time
// Benjamin Dang

const gap = (a,b) => Math.hypot(b[0]-a[0],b[1]-a[1]);

// Measure a bow in its own chord frame. Sampling by distance keeps a pause
// at either horn from outweighing the rest of an Astra stroke.
function arc(points) {
  if (points.length < 3) return null;
  if (points.length >= 10) {
    points = points.map((p,i) => i===0 || i===points.length-1 ? p :
      p.map((v,k) => 0.5*v+0.25*(points[i-1][k]+points[i+1][k])));
  }
  const a = points[0], b = points.at(-1), span = gap(a,b);
  if (span < 0.01) return null;
  const ux = (b[0]-a[0])/span, uy = (b[1]-a[1])/span;
  const length = [0];
  for (let i=1; i<points.length; i++) length.push(length[i-1]+gap(points[i-1],points[i]));
  const total = length.at(-1);
  if (total > 3.85*span) return null;
  const path = [];
  for (let i=0,j=1; i<=12; i++) {
    const s = total*i/12;
    while (j<points.length-1 && length[j]<s) j++;
    const t = (s-length[j-1])/(length[j]-length[j-1] || 1);
    const [x,y] = points[j-1].map((v,k) => (v+(points[j][k]-v)*t-a[k])/span);
    path.push([x*ux+y*uy, y*ux-x*uy]);
  }
  const bend = (path[5][1]+path[6][1]+path[7][1])/3;
  const sign = Math.sign(bend);
  let backwards = 0, peak = 0, corners = 0;
  for (let i=1; i<12; i++) {
    const [x,y] = path[i], [x0,y0] = path[i-1], [x1,y1] = path[i+1];
    if (y*sign < -0.065) return null;
    peak = Math.max(peak,y*sign);
    const turn = sign*Math.atan2((x-x0)*(y1-y)-(y-y0)*(x1-x),(x-x0)*(x1-x)+(y-y0)*(y1-y));
    backwards += Math.max(0,turn);
    if (Math.abs(turn)>1.12) corners++;
  }
  if (peak > Math.abs(bend)*1.32+0.035 || backwards>1.05 || corners>1) return null;
  return {a,b,span,uy,bend,rounded:points.length>=5 && corners===0 &&
    Math.min(path[3][1]*sign,path[9][1]*sign) > Math.abs(bend)*0.40};
}

function crescent(first,second) {
  if (!first || !second) return false;
  const [outer,inner] = Math.abs(first.bend)>Math.abs(second.bend) ? [first,second] : [second,first];
  if (!outer.rounded || Math.abs(outer.bend)<0.24) return false;
  const same = Math.max(gap(outer.a,inner.a),gap(outer.b,inner.b));
  const reverse = Math.max(gap(outer.a,inner.b),gap(outer.b,inner.a));
  // Opposing bows form a fish's circular outline. A crescent bends the
  // same way on both strokes, regardless of which end was drawn first.
  return Math.min(same,reverse) < 0.39*outer.span &&
    inner.bend*Math.sign(outer.bend)*(same<reverse ? 1 : -1) >= -0.035;
}

export function isMoonStroke(strokes) {
  if (strokes.length<1 || strokes.length>3 || strokes.some(s=>s.length<2)) return false;
  if (strokes.length===2 && crescent(arc(strokes[0]),arc(strokes[1]))) return true;
  let line = strokes[0];
  if (strokes.length>1) {
    // A brief tracking dropout can split an otherwise continuous arc. Only
    // bridge short, consecutive gaps. Separate eyes, rays and stems stay apart.
    line = strokes.flat();
    const radius = Math.max(...line.map(p=>gap(p,line[0])));
    for (let i=1; i<strokes.length; i++) {
      if (gap(strokes[i-1].at(-1),strokes[i][0])>0.17*radius) return false;
    }
  }
  if (line.length<5) return false;
  const bow = arc(line);
  // The open shortcut is upright only. Leave a horizontal canopy for
  // the umbrella, and leave a nearly closed circle for the fish.
  if (bow?.rounded && Math.abs(bow.uy)>0.76 && Math.abs(bow.bend)>=0.24) return true;
  let tip=0;
  for (let i=1;i<line.length;i++) if (gap(line[0],line[i])>gap(line[0],line[tip])) tip=i;
  if (tip<2 || tip>line.length-3 || gap(line[0],line.at(-1))>0.42*gap(line[0],line[tip])) return false;
  return crescent(arc(line.slice(0,tip+1)),arc(line.slice(tip)));
}

// Standalone static previews do not run backend/astra/scene_sketch.py.
export function offlineMoon(strokes, viewport) {
  if (viewport) {
    const [width, height] = viewport;
    const aspect = width / height;
    strokes = strokes.map(s => s.map(([x,y]) => [
      Math.round((x / width * 2 - 1) * aspect * 1000) / 1000,
      Math.round((1 - y / height * 2) * 1000) / 1000,
    ]));
  }
  if (!isMoonStroke(strokes)) return null;
  return { recognized:true, kind:'pattern', type:'moon', label:'moon', displayName:'月亮',
    model:'geometric-moon', confidence:.9, usedFallback:false };
}

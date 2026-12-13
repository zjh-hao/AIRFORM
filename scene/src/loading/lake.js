import { ink, paper } from './paper.js';

export function lake({ layer, line, shape, oval, box, range, random, cloud, star }) {
  const blue = '#628798', light = '#b3d4d6', pine = '#2b5954', gold = '#ffbe55';
  const brown = '#795746', timber = '#d8a46d', water = '#68bdb7';

  layer(0, .74);
  line([55,237,337,238,478,236,698,238,949,235],2.8);
  // A distant ridge and the two snow caps framed by the pier.
  shape([100,211,202,142,290,115,371,164,452,107,508,150,545,145,580,107,693,152,816,94,
    888,156,906,215], '#d7e5dd', 0);
  line([363,168,423,135,451,106,467,126,478,125,508,150,525,140,546,145,581,106,628,144],1.8,blue);
  line([774,129,814,93,840,119,849,115,890,158],1.6,blue);
  shape([59,215,144,159,171,150,193,119,219,101,231,102,265,62,281,74,309,106,331,113,361,145,
    379,141,416,172,482,203,532,175,554,154,565,158,607,123,628,88,646,86,675,44,707,87,
    722,92,738,112,762,109,786,139,815,146,837,172,866,176,940,218,842,226,533,215,99,231],light,2.9);
  shape([266,64,278,74,309,106,331,113,360,145,379,142,414,172,477,202,398,191,346,166,356,184,
    317,158,327,181,286,141,294,160,257,121,247,135],'#769aaa',0);
  shape([675,46,706,87,722,92,736,113,761,110,785,141,817,147,850,185,773,168,798,190,
    710,144,739,179,683,131,668,109,640,131],'#7598a9',0);
  shape([177,145,194,121,219,102,231,103,265,63,280,75,308,107,332,114,355,141,315,119,
    332,140,287,107,283,117,265,88,252,126,241,116,218,140,223,119],paper,1.7);
  shape([580,147,607,124,629,89,646,87,675,45,706,88,723,94,738,113,761,110,778,135,
    752,122,743,132,708,104,719,126,686,94,683,109,670,78,647,118,642,105,609,142,616,125],paper,1.7);
  for (const [x,y] of [[266,102],[302,137],[330,150],[676,95],[692,125],[720,147],[761,139],[796,161]]) {
    for (let j=0; j<7; j++) {
      const a=x+j*3.6, b=y+j*2.4;
      line([a,b,a+range(5,18),b+range(12,30)],range(.9,1.8),'#3b5b6cc4');
    }
  }
  line([161,196,239,143,214,170,249,141,232,165],1.6,blue);
  line([517,205,629,141,609,166,641,138,621,172],2,blue);

  layer(.63, 1.23);
  cloud(435,69,.99);
  cloud(144,84,.67);
  cloud(826,74,.64);
  for (const [x,y,r] of [[529,86,10],[558,69,7],[573,86,5],[333,57,6]]) {
    line([x-r,y-4,x-3,y-2,x,y+2,x+5,y-4,x+r,y-5],2.4);
  }
  star(204,51,7,gold);
  star(757,39,6,gold);
  for (let i=0; i<2; i++) {
    const ridge=[];
    for (let x=68; x<941; x+=9) {
      const y=200 + i*16 + 12*Math.cos(x*.017+i) + range(-9,5);
      ridge.push(x,y);
    }
    shape([...ridge,922,230,77,230],i ? '#66998a' : '#89b8a3',0);
    line(ridge,1.4,'#406969');
  }

  function spruce(x, y, height, fill) {
    const w=height*range(.12,.21);
    line([x,y+2,x-1,y-height-4],Math.min(3,height/30),pine);
    const points=[x,y-height];
    for (const side of [-1,1]) {
      const branch=[];
      for (let i=1; i<=7; i++) {
        const a=x + side*w*(.21+i*.12)*range(.86,1.16), b=y-height+i*height*.119;
        branch.push(a,b,x+(a-x)*.38,b-height*.04);
      }
      if (side === 1) {
        for (let i=branch.length-2; i>=0; i-=2) points.push(branch[i],branch[i+1]);
      } else points.push(...branch);
    }
    shape(points,fill,height>55 ? 1.8 : 1,ink);
    if (height>55) {
      line([x,y-2,x-1,y-height*.78],1.4);
      for (let j=0; j<4; j++) {
        const b=y-height*(.25+j*.15);
        line([x-1,b-4,x-w*(.7-j*.11),b+3],1.6,'#b4cc8f');
      }
    }
  }

  layer(1.08, 1.98);
  // Shoreline and the tiny lakeside cabin.
  shape([64,229,155,206,284,213,385,229,593,226,796,203,917,219,946,235,675,236,141,237],'#9eba77',1.8);
  for(let x=86; x<940; x+=range(12,26)) {
    const scale= .26 + .76*Math.abs(x-492)/436;
    spruce(x,range(221,232),range(39,116)*scale,random()>.5 ? '#507b68' : '#38625b');
  }
  for (const x of [104,146,178,226,782,841,865,906]) {
    spruce(x,235,range(78,141),random()>.5 ? '#366758' : '#254d4c');
  }
  for (const x of [304,322,345,391,610,628,654,692,718,762]) spruce(x,234,range(44,83),'#54866a');
  box(674,194,70,36,timber);
  box(725,174,7,16,brown);
  shape([661,202,683,171,727,170,751,201],brown,2.4);
  shape([670,200,692,174,714,201,714,229,670,229],timber,2);
  line([663,201,692,168,720,201],4.8);
  box(685,205,13,24,brown);
  box(720,203,17,14,gold);
  line([728,204,728,217],1.6);
  oval(692,192,5,5,gold,1.6);
  line([729,167,723,162,724,157,733,151,733,145,728,142],2.6,'#fffaea');
  for (const x of [104,164,262,571,602,782,866]) {
    shape([x-9,237,x-6,230,x+6,226,x+16,234,x+14,237], '#829691',1.7);
  }

  layer(1.79, 2.56);
  // Broken horizontal strokes reflect the dark spruces in the water.
  for (let i=0; i<92; i++) {
    const y=range(243,392), inset=70+(y-240)*.72;
    const x=range(inset,940-inset);
    line([x,y,x+range(22,113),y+range(-2.6,2.5)],range(2,9),i%3 ? '#89d0ca78' : '#6faabd58');
  }
  for (let i=0; i<22; i++) {
    const x=range(100,884), depth=range(30,92)*Math.abs(x-506)/424;
    for (let y=242; y<242+depth; y+=range(4,9)) {
      const w=(1-(y-242)/depth)*range(9,31);
      line([x-w,y,x+w,y+range(-1,2)],range(2,5),'#2b6f7070');
    }
  }
  line([64,245,265,246,448,244,778,244,925,246],2.1,pine);
  for (let i=0; i<43; i++) {
    const x=range(114,850), y=range(251,392);
    line([x,y,x+range(5,53),y-1],range(1.3,3.9),i%3 ? paper : '#387b86');
  }
  for (const [x,y,r] of [[767,334,8],[830,302,5],[711,370,6],[167,333,6],[326,274,5]]) star(x,y,r,paper);

  layer(2.41, 3.18);
  // Planks and the bench facing the mountains.
  shape([364,278,636,278,657,318,588,318,680,408,320,408,412,318,343,318],timber,2.8);
  for (let i=0; i<7; i++) {
    const y=281+i*5.5;
    line([363-i*3.2,y,636+i*3.2,y],1.6,brown);
  }
  for (let i=0; i<9; i++) {
    const y=317+i*6.3+i*i*.6, dx=y-317;
    line([411-dx,y,589+dx,y],2);
    line([418-dx,y+3,563+dx,y+3],2.2,'#ffe7b5');
    for (let j=0; j<3; j++) {
      const x=range(425-dx,555+dx);
      line([x,y+5,x+range(7,31),y+5],1.1,brown);
    }
  }
  for (const x of [450,545]) {
    box(x,239,6,45,ink);
    line([x+3,266,x-3,284],3.4);
  }
  for (let i=0; i<3; i++) box(443,239+i*8,115,7,'#9d6846');
  box(440,265,121,6,timber,2.3);

  layer(3.01, 3.99);
  for (const side of [-1,1]) {
    const x = d => 500 + d * side;
    for (const y of [246,264]) line([x(139),y,x(66),y],4,brown);
    box(x(137)-4,206,8,78,brown);
    box(x(137)-10,186,20,24,gold);
    line([x(137),187,x(137),210],1.3);
    shape([x(152),187,x(137),175,x(122),187],ink);
    line([x(137),174,x(137),169],3.4);
    for (const d of [118,156]) line([x(d),191,x(d+Math.sign(d-137)*6),188],2.6,gold);
    for (const y of [244,268]) {
      line([x(136),y,x(155),y+27,x(86),y+27,x(171),y+98],7.3,ink);
      line([x(136),y-1,x(155),y+26,x(86),y+26,x(171),y+97],3.2,timber);
    }
    for (const [d,y,h] of [[154,264,56],[86,264,57],[122,289,69],[170,326,83]]) {
      box(x(d)-5,y,10,h,brown,2.4);
      box(x(d)-6,y-1,12,5,timber,1.6);
    }
  }
  // The red and white life ring hangs off the left rail.
  oval(353,288,18,23,'#e75a40',2.2,ink,-.21);
  oval(353,288,9,13,water,2,ink,-.21);
  for (const [x,y,a,b] of [[348,268,350,274],[359,308,357,302],[337,291,342,290],[364,285,368,284]]) {
    line([x,y,a,b],6,paper);
  }
}

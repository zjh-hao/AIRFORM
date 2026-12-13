import { ink, paper } from './paper.js';

export function town({ layer, line, shape, oval, box, range, random, cloud, star }) {
  const pink = '#f7a5ae', red = '#e34e47', steel = '#61747d', blue = '#b9dbe0';
  const dark = '#34464d', wood = '#deb585';
  function blossom(x, y, r, fill) {
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * .4;
      oval(x + Math.cos(a) * r * .59, y + Math.sin(a) * r * .59, r * .59, r * .39, fill, .85, '#ac465a', a);
    }
    oval(x,y,r*.24,r*.24,'#f9cd62',1);
  }
  function bough(x, y, rx, ry, fill) {
    const edge = [];
    for (let i = 0; i < 58; i++) {
      const a = i / 58 * Math.PI * 2, r = range(.89,1.1);
      edge.push(x + rx*r*Math.cos(a), y + ry*r*Math.sin(a));
    }
    shape(edge, fill, 0);
    line(edge.slice(0,34), 1.5, '#954357');
    line(edge.slice(43 * 2), 1.3, '#bf6173');
    for (let i = 0; i < rx * .52; i++) {
      const a = range(0,Math.PI*2), r = Math.sqrt(random());
      const u = x + rx*r*Math.cos(a), v = y + ry*r*Math.sin(a);
      const color = v < y ? '#fff2dfac' : '#d558755e';
      line([u-4,v+1,u,v-4,u-1,v+3,u+6,v-2], range(1.2,4), color);
    }
  }

  // Wires sag behind the roof of the station.
  layer(0, .57);
  line([42,313,219,310,405,312,723,310,960,313],2.3);
  line([115,318,372,316,524,318],1.2);
  line([475,35,547,72,615,100,705,121,806,134,891,134,951,128],1.3);
  line([545,34,610,63,674,84,745,99,806,105,934,105],1.4);
  line([568,38,657,73,718,88,807,99,902,98],1);
  box(803,78,7,229,wood);
  line([783,105,832,104,832,108,782,109],2.2);
  for (const x of [788,800,825]) box(x,98,3,7,paper,1.6);
  line([797,137,819,135,811,159],2);
  cloud(706,71,.83);
  cloud(891,166,.57);
  star(654,30,6,'#f3bd4d');
  star(865,60,8,'#f3bd4d');

  layer(.38, 1.01);
  for (const x of [102,173,848]) {
    box(x,249,67,58,'#f4e2c7',1.5);
    shape([x-8,253,x+4,232,x+57,231,x+74,251],blue);
    box(x+15,263,34,16,paper,1.4);
    line([x+31,263,x+32,279],1.3);
  }
  for (const x of [119,868,901]) {
    line([x,300,x-5,242,x+15,216],5,steel);
    bough(x,222,47,33,'#fac4c0');
  }
  // Dark tiled roof and the shaded side wings.
  box(335,178,478,123,'#ffe8bb',2.5);
  shape([337,180,810,182,810,211,338,198],'#c493704f',0);
  shape([306,187,350,126,786,129,838,186,837,192,307,193],steel,3);
  line([337,127,790,127],5,dark);
  for (let i=0; i<32; i++) {
    const x = 352 + i * 14;
    line([x,132,x+(x-568)*.19,184],1.5,ink);
    line([x+3,133,x+3+(x-568)*.19,180],1,'#b4c4b9');
  }
  line([308,185,839,185],3,paper);
  for (const x of [359, 420, 685, 749]) {
    box(x,216,46,49,dark);
    box(x+2,219,41,43,blue,1.2);
    line([x+3,238,x+39,221,x+28,235,x+8,247],3.5,paper);
    line([x+21,218,x+21,263],2);
    line([x+2,230,x+42,230],1.3);
    line([x-2,267,x+47,266],3);
    line([x+1,275,x+44,273],1.3,wood);
  }

  layer(.87, 1.68);
  // Entrance, ticket gates and stairs.
  box(479,185,192,115,paper,2.8);
  box(494,195,160,92,dark);
  for (const x of [498,538,578,618]) {
    box(x,200,32,74,'#91b4bc');
    line([x+2,225,x+27,209,x+14,221],4,'#ffffffb5');
    line([x+1,238,x+32,237],2.2);
  }
  box(531,236,86,42,steel,2.1);
  for (const x of [532,566,600]) {
    box(x,252,16,28,wood);
    line([x+4,256,x+11,256],3,paper);
  }
  shape([490,278,659,278,680,311,468,311],'#dcccb4',2.6);
  for (let i=0; i<5; i++) line([486-i*3,283+i*6,661+i*3,283+i*6],1.7);
  for (const x of [476,666]) {
    box(x,183,9,95,wood);
    line([x-2,212,x+11,212],2.5);
  }
  shape([446,174,574,94,703,171,687,182,574,117,461,184],dark,2.8);
  shape([463,177,574,111,687,176,684,193,464,193],wood,2.3);
  line([452,171,574,100,695,171],2,paper);
  for (let x=493; x<660; x+=8) line([x,165,x,121+Math.abs(574-x)*.55],1.1,'#976e53');
  oval(574,141,16,16,paper,2.4);
  line([574,130,574,141,582,145],2.4);
  box(464,159,221,40,paper,3);
  line([466,193,682,193],3,red);
  blossom(491,177,12,pink);
  // Hand-lettered 桜ヶ丘駅 stays the same on machines without Japanese fonts.
  const glyphs = [
    [[0,9,11,9],[6,2,6,26],[6,10,0,20],[7,12,10,16],[12,3,14,8],[17,2,18,7],[25,2,21,8],
      [10,13,26,13],[18,9,13,20,24,25],[23,13,20,21,12,26]],
    [[9,8,4,17],[7,13,23,13],[17,13,15,21,11,25]],
    [[6,23,6,6,21,2],[7,12,23,12],[17,13,17,24],[1,24,25,24]],
    [[12,3,3,3,3,17,12,17,10,26,7,25],[4,8,11,8],[4,12,11,12],[8,4,8,16],[2,20,1,24],
      [5,20,5,23],[8,20,9,22],[13,26,16,14,16,3,25,3,25,13,16,13],[20,14,22,21,26,26]]
  ];
  glyphs.forEach((glyph,i) => glyph.forEach(points => line(points.map((v,j) => v + (j%2 ? 162 : 515+i*38)),2.45)));

  layer(1.43, 2.23);
  // Low shadows, curved seat and twisting trunk.
  for (let i=0; i<32; i++) {
    const x=range(98,810), y=range(320,380);
    line([x,y,x+range(24,125),y-range(0,6)],range(1.4,6),'#95887633');
  }
  oval(283,342,132,14,'#91816b44',0);
  oval(282,329,113,18,wood);
  oval(281,322,113,17,'#f7d9b0',2.5);
  shape([240,328,255,307,263,267,231,226,171,195,151,172,198,190,227,198,247,209,220,136,
    238,132,271,207,274,146,300,136,288,222,315,186,352,157,419,145,391,168,343,189,309,230,
    288,279,287,307,301,327,272,331],'#8b6354',3.5);
  line([258,320,271,276,272,236,259,212,244,179],5,wood);
  line([266,324,282,268,299,219,333,185,372,165],3.6,dark);
  line([278,321,282,283,294,252],1.8);
  line([265,262,233,223,189,201],3);
  for (let i=0; i<14; i++) line([278-i*.6,270+i*3,289-i*.6,259+i*3],1.5,ink);
  for (const branch of [
    [209,200,153,197,110,162], [232,199,171,157,173,125], [283,169,304,115,344,83],
    [331,184,367,177,419,162,452,145], [359,165,389,130,417,114]
  ]) line(branch,4.5);

  layer(2.04, 3.1);
  // Backlit clusters, then the sunlit top and scattered individual flowers.
  for (const [x,y,rx,ry] of [[132,151,62,45],[195,155,62,43],[266,128,65,55],[362,131,70,32],[425,124,64,40]]) {
    bough(x,y,rx,ry,'#e88092');
  }
  for (const [x,y,rx,ry] of [[126,119,63,42],[195,97,81,54],[279,69,78,49],[363,90,77,42],
    [440,103,54,36],[389,121,57,28],[299,117,67,40],[205,133,60,30]]) {
    bough(x,y,rx,ry,random()>.5 ? '#ffc2c1' : pink);
  }
  for (let i=0; i<66; i++) {
    const x = range(60,484), y = 96 + Math.pow((x-280)/210,2)*40 + range(-53,53);
    oval(x,y,range(1.5,5),range(1,3.3),i%4 ? '#fff0e0' : '#e77583',0,ink,range(-2,2));
  }
  for (const [x,y,r] of [[109,139,10],[176,87,12],[249,124,9],[307,57,11],[405,110,13],[467,92,8],[207,158,8]]) {
    blossom(x,y,r,paper);
  }
  star(83,72,9,'#ffcb52');
  star(412,40,6,'#ffcb52');
  star(336,199,6,'#ffcb52');

  layer(2.96, 3.98);
  // Street clock, planter, post box and foreshortened crosswalk.
  box(739,170,7,158,dark);
  box(731,321,23,10,steel);
  oval(742,169,26,26,dark,2.8);
  oval(742,169,22,22,paper);
  for (let i=0; i<12; i++) {
    const a = i*Math.PI/6;
    line([742+19*Math.cos(a),169+19*Math.sin(a),742+16*Math.cos(a),169+16*Math.sin(a)],1.6);
  }
  line([742,155,742,169,753,173],3);
  for (let i=0; i<19; i++) {
    const x=range(735,879), y=range(295,323);
    line([x,334,x-3,y],1.7,'#446852');
    oval(x+2,321,8,3,'#8da66c',1.2,ink,-.8);
    oval(x-3,y,5,6,i%3 ? red : '#ffcf53',1.4);
  }
  shape([713,327,895,328,887,355,720,354],'#f3dcad',2.7);
  line([715,336,894,336],1.4);
  box(191,347,14,28,red,2.8);
  box(179,301,39,57,red,2.7);
  oval(199,301,23,8,'#fa6b55',2.8);
  line([186,315,211,315],5);
  line([191,325,206,325,191,325],2.8,paper);
  line([191,331,206,331,199,331,199,344],2.8,paper);
  line([213,322,213,352,205,352],3,'#922e35');
  line([94,376,912,365],2);
  for (let i=0; i<8; i++) {
    const x=308+i*52, shift=(x-540)*.36;
    shape([x,382,x+29,382,x+shift+40,409,x+shift,409],'#9bacae82',1.6,steel);
    line([x+4,384,x+shift+6,405],1.1,steel);
  }
}

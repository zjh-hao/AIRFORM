// Shared with the Astra recognizer. Coordinates are on a 100×100 pad, Y down.
import paths from './gesture-paths.json' with { type: 'json' };

export const sketchExamples = [
  ['sun','太阳','画圆，在左右两侧各加一条短射线','转为暖色白昼'],
  ['moon','月亮','竖着画 C 或反 C，不用封口。也可补一条内弧','月亮升起，灯光亮起'],
  ['star','五角星','一笔连五角，回到起点','夜空出现闪烁的星星'],
  ['cloud','云朵','画相连的圆弧，底部收拢','轻碰落雨，拖动时雨跟着云走'],
  ['lightning','闪电','对准云朵竖画闪电，中段横折，两端斜向下','雷击对准的云，重叠时按深度选择'],
  ['snowflake','雪花','画十字，再斜穿中心一笔','落点周围开始降雪'],
  ['umbrella','雨伞','画开口向下的弧，中间向下画伞柄','碰伞抖落水滴，拖到云下能弹开雨滴'],
  ['flower','重瓣樱花','画圆，再从圆底向下画花茎','轻碰飘落花瓣，吸引已有的蝴蝶'],
  ['butterfly','凤蝶','一笔横画 ∞，左右各绕一圈','拖到花旁，松手后振翅绕花飞舞'],
  ['crown','皇冠','折出三个冠尖，再封住底边','轻碰点亮宝石，金色星环从冠顶升起'],
  ['sphere','锦鲤','一笔画圆，回到起点','拖动留下细碎亮光，松手后继续巡游'],
  ['cube','和纸灯笼','画正方形，顶边保持水平','轻碰灯笼摇亮，拖动时流苏跟着摆动'],
  ['pyramid','折纸鹤','画三角形，封底后收笔','展翅飞行，靠近树时绕树盘旋'],
  ['diamond','菱形水晶','沿轮廓依次连接四个顶点','生成菱形水晶'],
  ['hexagon','六角冰晶','先画大圆，再在里面画小圆','轻碰绽开六道冰枝，冰屑向外飘散'],
  ['house','木格瓦房','一笔画尖屋顶和方形屋身，封底','轻碰短暂点亮窗灯，入夜后常亮'],
  ['tree','樱花树','画闭合三角，再从底边向下画树干','樱花树从地面生长，吸引纸鹤'],
  ['smiley','珐琅笑脸','圆内画两短竖和上扬的嘴','轻碰徽章，它会歪头眨眼'],
  ['hourglass','流金沙漏','一笔画竖沙漏，上下横边要直','轻碰翻转半圈，细沙从上方重新流下'],
].map(([key,...copy]) => {
  const lines = paths[key];
  // Show the easy outer arc. The recognition template retains the full crescent.
  if (key === 'moon') {
    const end = lines[0].reduce((best,p,i,line) => p[1]>line[best][1] ? i : best,0);
    return [key,...copy,[lines[0].slice(0,end+1)]];
  }
  return [key,...copy,lines];
});

const lakeVariants = {
  flower:['山雏菊'], butterfly:['斑蝶'], crown:['镂空王冠'],
  sphere:['虹鳟','朝湖面画，虹鳟在水面游动并带起涟漪'],
  cube:['露营灯','轻碰火苗变亮，拖动时灯身摇摆'], pyramid:['湖鸥'],
  hexagon:['六枝冰晶'],
  house:['原木小屋'], smiley:['木雕笑脸','轻碰木雕，它会歪头眨眼'],
  tree:['云杉','云杉从落点生长，吸引湖鸥','分两笔画上下堆叠的三角形，上小下大，尖朝上',
    [[[50,8],[23,50],[77,50],[50,8]],[[50,39],[10,90],[90,90],[50,39]]]],
};
export function examplesFor(style) {
  if (style !== 'lake') return sketchExamples;
  return sketchExamples.map(([kind,name,draw,result,strokes]) => {
    const [title = name, effect = result, instruction = draw, lines = strokes] = lakeVariants[kind] ?? [];
    return [kind,title,instruction,effect,lines];
  });
}

// South China University of Technology
// December 12, 2026 20:45 Beijing Time
// Benjamin Dang

import * as T from 'three';
import { part, turn } from './forms.js';
import { mulberry32 } from '../station/core/ctx.js';
import { makeTree as buildCherry, BANDS } from '../station/world/sakura/tree.js';
import { createNoise } from '../station/world/sakura/util.js';
import { buildSpruceBranches, buildSpruceCanopy, buildSpruceTrunk } from '../lake/world/forest.js';
import { makeNeedleTexture, makeSpruceBranchTexture } from '../lake/world/foliage.js';

// Reuse the lake forest's crown and bough generators. Their two needle
// maps are shared for the lifetime of the page, never owned by one tree.
let needles, shoots;
function spruce(tree, style, seed) {
  // Match a scale-1 forest instance, including its root depth below terrain.
  tree.position.y = -0.15;
  const leaves = {side:T.DoubleSide,vertexColors:true,roughness:0.95,alphaTest:0.25,alphaToCoverage:true};
  part(tree,buildSpruceTrunk(),style.finish('#604a34',{vertexColors:true,roughness:0.9}));
  part(tree,buildSpruceCanopy(seed,1,0.69,0.75),
    style.finish('#295539',{vertexColors:true,side:T.DoubleSide,roughness:0.96}));
  part(tree,buildSpruceCanopy(seed,1,0.91,0.93),style.finish('#2d573c',{...leaves,map:needles ??= makeNeedleTexture()}));
  const branches = buildSpruceBranches(seed);
  part(tree,branches,style.finish('#498556',{...leaves,map:shoots ??= makeSpruceBranchTexture()}));
  branches.computeBoundingBox();
  return branches.boundingBox.max.y + tree.position.y;
}

// Grow a smaller specimen with the town's branch, blossom surface and
// flower-card generators. Work at street-tree scale until after meshing.
const noise = createNoise(mulberry32('sakura-noise'));
const pinks = BANDS.normal.map(color => new T.Color(color));
function sakura(parent, style, seed) {
  const {bark,blob,cards} = buildCherry({
    x:0,z:0,seed,kind:'young',height:5.95,spread:2.49,vr:0.72,trunkR:0.185,
    forkH:1.76,lean:[0.18,0.08],offset:[-0.18,0.06],limbs:4,padR:0.78,
    bark:'young',lod:1,meshH:0.26,cardDensity:1.48,cardScale:0.73,rootReach:0.56,
  },{rng:mulberry32,noise,heightAt:()=>0});
  parent.scale.setScalar(0.36);
  const maps = style.sakura;
  part(parent,bark.build(false),style.finish(maps ? 'white' : '#684644',{map:maps?.barkYoung ?? null}));
  const petals = blob.build();
  // The town stores tone and shading normals in its colour and UV channels.
  // Decode tone into the same four pinks without a second shader variant.
  const colors = petals.attributes.color;
  for (let i=0;i<colors.count;i++) {
    const shade = pinks[Math.min(3, Math.floor(colors.getX(i)*4))];
    colors.setXYZ(i,shade.r,shade.g,shade.b);
  }
  part(parent,petals,style.finish('white',{vertexColors:true,emissive:'#ed819d',emissiveIntensity:0.12}));
  if (maps && cards.count) {
    part(parent,cards.build(),style.finish('white',{vertexColors:true,side:T.DoubleSide,
      map:maps.blossom,alphaTest:0.45,emissive:'#ff96a9',emissiveIntensity:0.11}),1);
  }
}

export function makeTree(style, id) {
  const root = new T.Group(), crown = new T.Group();
  root.name = style.lake ? 'Lakeshore spruce' : 'Cherry tree';
  root.add(crown);
  const spruceHeight = style.lake ? spruce(crown,style,id*31) : null;
  if (!style.lake) sakura(crown,style,id*31);
  // A low bank of moss anchors the roots even on the pier or in shallow water.
  const rock = turn([[0,-0.06],[0.52,-0.06],[0.44,0.049],[0.28,0.117],[0,0.145]],14);
  part(root,rock,style.finish(style.lake ? '#46534a' : '#759451',{roughness:0.94}));
  return {root,spruceHeight,color:style.lake ? '#9bda95' : '#ffb7d3',animate(age,night,response) {
    const growth = 0.04 + 0.96*T.MathUtils.smoothstep(age,0,1.35);
    root.scale.setScalar(growth);
    crown.rotation.z = 0.016*Math.sin(age*1.4+id)+0.102*(response?.sway??0);
  }};
}

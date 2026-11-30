// The flower normals describe a rounded tuft; both faces share its skylight.
export function springSurface(material,flower=false){
  const stepped=!new URLSearchParams(location.search).has('continuous');
  material.customProgramCacheKey=()=> 'spring-surface-'+flower+'-'+stepped;
  material.onBeforeCompile=shader=>{
    if(flower){
      shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nvec3 tuftNormal=normalize(mix(normal,mat3(viewMatrix)*vec3(0.,1.,0.),0.61)); normal=tuftNormal;');
    }
    if(stepped)shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',
      'float l=dot(outgoingLight,vec3(.2126,.7152,.0722)); float band=.74+.30*smoothstep(.10,.30,l)+.43*smoothstep(.46,.75,l); outgoingLight*=mix(1.,band/max(.045,l+.44),.23);\n#include <opaque_fragment>');
  };
  return material;
}


// The material luckyWord draws its star-mote lettering with. It lives apart
// from luckyWord so the keeper that holds its compiled shader for the whole
// visit (sharedShaders.ts) can be built from the same recipe without pulling
// all of luckyWord into the boot bundle.

import * as THREE from 'three';

/** PointsMaterial draws every star at one size, bolt upright; this shader lets
 *  each mote keep its own size and rotation. */
export function wordMaterial(map: THREE.Texture, scale: number): THREE.ShaderMaterial {
	return new THREE.ShaderMaterial({
		uniforms: {
			uMap: { value: map },
			uOpacity: { value: 0 },
			uScale: { value: scale }
		},
		vertexShader: /* glsl */ `
			attribute float aSize;
			attribute float aAngle;
			varying vec3 vColor;
			varying float vAngle;
			uniform float uScale;
			void main() {
				vColor = color;
				vAngle = aAngle;
				vec4 mv = modelViewMatrix * vec4(position, 1.0);
				gl_PointSize = aSize * uScale / -mv.z;
				gl_Position = projectionMatrix * mv;
			}
		`,
		fragmentShader: /* glsl */ `
			uniform sampler2D uMap;
			uniform float uOpacity;
			varying vec3 vColor;
			varying float vAngle;
			void main() {
				vec2 p = gl_PointCoord - 0.5;
				float s = sin(vAngle);
				float c = cos(vAngle);
				vec4 tex = texture2D(uMap, vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5);
				gl_FragColor = vec4(vColor * tex.rgb, tex.a * uOpacity);
			}
		`,
		vertexColors: true,
		transparent: true,
		blending: THREE.AdditiveBlending,
		depthWrite: false,
		depthTest: false
	});
}

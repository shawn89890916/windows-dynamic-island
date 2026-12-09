import { referenceFragment, referenceLicense } from "./referenceShader";

// Keep the reference shader in its original phone coordinate system. Only the
// native surface provides alpha compositing; the source phone assets are not bundled.
const vertex = `
attribute vec2 a_position;
uniform float u_canvasAspect;
uniform float u_frameCenterY;
varying vec2 vUv;
void main() {
	const float referenceAspect = 132.0 / 102.0;
	vec2 span = vec2(132.0, 102.0) * max(vec2(u_canvasAspect/referenceAspect,referenceAspect/u_canvasAspect),1.0);
	vUv = vec2(137.0/275.0, 1.0-u_frameCenterY/567.0) + a_position*.5*span/vec2(275.0,567.0);
	gl_Position = vec4(a_position,0.,1.);
}
`;

const fragment = `
#extension GL_OES_standard_derivatives : enable
/*
${referenceLicense}
*/
#define main referenceMain
${referenceFragment}
#undef main

uniform float u_windowOpacity;
uniform float u_hasBackdrop;
void main() {
	referenceMain();
	vec4 glass = gl_FragColor;
	if (u_hasBackdrop > .5) {
		gl_FragColor = vec4(glass.rgb,glass.a*u_windowOpacity);
		return;
	}
	// A transparent WebView does not have desktop pixels to sample. Preserve
	// the reference emission while letting the real desktop show through the
	// glass's transmissive lower half. Do not capture or replace the desktop.
	float localY = (1.0-vUv.y)*u_resolution.y-54.5;
	float yRatio = clamp((localY+41.0*.15)/(41.0*1.15),0.0,1.0);
	float transmittance = smoothstep(.18,.92,yRatio);
	float radiance = max(glass.r,max(glass.g,glass.b));
	float coverage = max(1.0-transmittance*.96,radiance);
	gl_FragColor = vec4(glass.rgb/max(.001,coverage),glass.a*coverage*u_windowOpacity);
}
`;

const floats = {
	u_introStartAmp: 0.2,
	u_bgCrossFade: 0,
	u_scaleRatio: 3.8,
	u_bezelWidth: 58,
	u_glassThickness: 31,
	u_ior: 3.05,
	u_dispersionScale: 2,
	u_surfaceCurvature: 8,
	u_absorption: 0,
	u_topMorphUp: 4.5,
	u_waveRefract: 6.3,
	u_waveDispersion: 15,
	u_waveEdgeBand: 4.5,
	u_wavePower: 1.55,
	u_bottomRimIntensity: 0.97,
	u_bottomRimWidth: 1.4,
	xScale: 1.6,
	yScale: 0.11,
	phaseDistance: -4.1,
	lineThickness: 0.056,
	pinTaper: 2.8,
	spindleWidth: 2.3,
	glowFalloff: 1.5,
	glowIntensity: 1.15,
	edgeFade: 0.42,
	hotCoreThreshold: 7.2,
	hotCoreIntensity: 3.2,
	fillOpacity: 1,
};

// Near-neutral bands add up to a white core. Their small warm/cool offsets
// are only apparent where a band separates at the edges of the source wave.
const colors = [
	0.39, 0.51, 0.78, 0.47, 0.72, 0.76, 0.79, 0.48, 0.43, 0.8, 0.64, 0.42, 0.57, 0.54, 0.58, 0.54, 0.59, 0.57,
];

export function createGlassRenderer(canvas: HTMLCanvasElement, alignTop = false) {
	const gl = canvas.getContext("webgl", {
		alpha: true,
		antialias: false,
		depth: false,
		premultipliedAlpha: false,
		stencil: false,
		powerPreference: "low-power",
	});
	if (!gl?.getExtension("OES_standard_derivatives")) return;
	const compile = (kind: number, source: string) => {
		const shader = gl.createShader(kind);
		if (!shader) return null;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
		gl.deleteShader(shader);
		return null;
	};
	const vs = compile(gl.VERTEX_SHADER, vertex);
	const fs = compile(gl.FRAGMENT_SHADER, fragment);
	const program = gl.createProgram();
	const quad = gl.createBuffer();
	const texture = gl.createTexture();
	const dispose = () => {
		gl.deleteTexture(texture);
		gl.deleteBuffer(quad);
		gl.deleteProgram(program);
		gl.deleteShader(vs);
		gl.deleteShader(fs);
	};
	if (!vs || !fs || !program || !quad || !texture) {
		dispose();
		return;
	}
	gl.attachShader(program, vs);
	gl.attachShader(program, fs);
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		dispose();
		return;
	}
	// biome-ignore lint/correctness/useHookAtTopLevel: WebGL method, not a React hook.
	gl.useProgram(program);
	gl.bindBuffer(gl.ARRAY_BUFFER, quad);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
	const position = gl.getAttribLocation(program, "a_position");
	gl.enableVertexAttribArray(position);
	gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
	const loc = (name: string) => gl.getUniformLocation(program, name);
	// The original settled dome starts at y=29.5+(41-11.5-4.5)-41=13.5.
	// Move only the viewport used in the Island, not the shader or its motion.
	gl.uniform1f(loc("u_frameCenterY"), alignTop ? 13.5 + 102 / 2 : 54.5);
	for (const [name, value] of Object.entries(floats)) gl.uniform1f(loc(name), value);
	gl.uniform2f(loc("u_resolution"), 275, 567);
	gl.uniform4f(loc("u_shapeParams"), 53, 41, 0.01, 0);
	gl.uniform3f(loc("u_glassTint"), 0.94, 0.96, 1);
	gl.uniform1i(loc("activeWaves"), 4);
	gl.uniform3fv(loc("uColors[0]"), colors);
	for (const suffix of ["", "Next"]) {
		gl.uniform2f(loc(`u_bg${suffix}Scale`), 1, 1);
		gl.uniform2f(loc(`u_bg${suffix}Offset`), 0, 0);
		gl.uniform1i(loc(`u_bgTexture${suffix}`), 0);
	}
	gl.activeTexture(gl.TEXTURE0);
	gl.bindTexture(gl.TEXTURE_2D, texture);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
	const uniforms = Object.fromEntries(
		[
			"u_canvasAspect",
			"u_progress",
			"u_time",
			"u_waveIntro",
			"u_waveFade",
			"u_windowOpacity",
			"u_hasBackdrop",
			"u_showBackground",
			"glowIntensity",
			"yScale",
		].map((name) => [name, loc(name)]),
	);
	return {
		// Affordance for in-app mock scenes/test fixtures that own their own backdrop.
		// Never capture another application or load a remote texture.
		setBackdrop(source: HTMLCanvasElement) {
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
			gl.uniform1f(uniforms.u_hasBackdrop, 1);
			gl.uniform1f(uniforms.u_showBackground, 1);
		},
		clearBackdrop() {
			gl.uniform1f(uniforms.u_hasBackdrop, 0);
			gl.uniform1f(uniforms.u_showBackground, 0);
		},
		draw(time: number, level: number, strength: number, opacity: number, waveFade = 1, waveIntro = 1, morph = 1) {
			gl.viewport(0, 0, canvas.width, canvas.height);
			gl.uniform1f(uniforms.u_canvasAspect, canvas.width / canvas.height);
			gl.uniform1f(uniforms.u_time, time);
			gl.uniform1f(uniforms.u_progress, morph);
			gl.uniform1f(uniforms.u_waveIntro, waveIntro);
			gl.uniform1f(uniforms.u_waveFade, waveFade);
			gl.uniform1f(uniforms.u_windowOpacity, opacity);
			gl.uniform1f(uniforms.glowIntensity, floats.glowIntensity * (0.35 + strength));
			gl.uniform1f(uniforms.yScale, floats.yScale * (1 + level * 0.77));
			gl.drawArrays(gl.TRIANGLES, 0, 3);
		},
		dispose,
	};
}

// Spindle envelope, layered light and white core adapted from Neel Dedkawala's
// ios-siri-animation (MIT), see docs/third-party/ios-siri-animation-MIT.txt.
// This target is transparent. It refracts its procedural light field only;
// Windows desktop pixels are not available to a WebView canvas.
const fragment = `
/*
MIT License

Copyright (c) 2026 Neel Dedkawala

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
precision highp float;
uniform vec2 u_size;
uniform float u_time, u_level, u_phase, u_strength, u_opacity;
const float PI = 3.14159265;
float lens(vec2 p) {
	vec2 q = abs(p / vec2(.87,.79));
	return 1.0 - pow(pow(q.x,2.50) + pow(q.y,2.50), .4);
}
vec3 ribbonColor(int i) {
	if (i == 0) return vec3(.24,.42,1.);
	if (i == 1) return vec3(.09,.92,.90);
	if (i == 2) return vec3(.73,.33,1.);
	return vec3(1.,.35,.29);
}
void main() {
	vec2 p = (2.0 * gl_FragCoord.xy - u_size) / u_size;
	float d = lens(p);
	float aa = max(.003, 1.55/u_size.y);
	float mask = smoothstep(-aa, aa, d);
	if (mask < .001 || u_opacity < .001) { gl_FragColor = vec4(0.); return; }
	vec2 inward = normalize(vec2(lens(p+vec2(.005,0.))-d, lens(p+vec2(0.,.005))-d)+vec2(.000001));
	float bevel = 1.0 - smoothstep(0.,.32,d);
	vec3 bend = refract(vec3(0.,0.,-1.), normalize(vec3(inward * bevel * 1.65,1.)), .61);
	vec2 throughGlass = p - bend.xy * bevel * .58;
	float lower = smoothstep(.09,.81,-p.y);
	float rim = exp(-abs(d-.023)*34.);
	float glint = rim * (.12 + pow(lower,1.4)*.82);
	glint += .17 * exp(-abs(d-.085)*31.) * lower;
	glint += .16 * rim * smoothstep(.42,.82,p.y) * (1.-smoothstep(-.69,.24,p.x));
	float edgeColor = exp(-abs(d-.046)*16.) * lower * pow(abs(p.x),.6);
	float topInk = smoothstep(-.54,.78,throughGlass.y);
	float thickness = pow(max(d,0.),.7);
	vec3 ink = mix(vec3(.12,.14,.21),vec3(.022,.025,.048),topInk);
	ink += edgeColor * mix(vec3(.19,.31,.73),vec3(.66,.28,.32),smoothstep(-.50,.48,p.x));
	float deposition = 0.;
	vec3 wave = vec3(0.);
	float thinking = step(.5,u_phase) * (1.-step(1.5,u_phase));
	float talking = step(1.5,u_phase);
	float energy = .72 + u_level * 1.12 + talking * .11;
	for (int i=0;i<4;i++) {
		float j = float(i);
		vec2 q = throughGlass + bend.xy * (j-1.5)*.10*bevel;
		float nx = clamp(q.x/(1.64-thinking*.39)+.5,0.,1.);
		float taper = pow(max(0.,sin(nx*PI)),2.35);
		float spine = -.07 + taper * energy * (1.-thinking*.48)
			* (.118 * sin(q.x * 2.18 + u_time * 2.7 + j*1.21)
				+ .043 * sin(q.x * 4.8 - u_time * 1.65 + j*1.72));
		float dist = abs(q.y - spine);
		float width = max(.002,.049 * taper * (1.+u_level*.34));
		float strand = exp(-pow(dist/width,1.52)) * taper;
		float bloom = exp(-dist/(width*4.1)) * taper;
		wave += ribbonColor(i) * (strand*.64+bloom*.18);
		deposition += strand;
	}
	float whiteCore = smoothstep(1.65,3.4,deposition) * .64;
	float luminosity = .50 + u_strength * .92;
	vec3 rgb = ink + (wave * luminosity) + vec3(.79,.87,1.) * glint + whiteCore;
	float alpha = (.35 + topInk*.30 + thickness*.13 + glint*.25 + min(.53, deposition*.23)) * mask * u_opacity;
	gl_FragColor = vec4(clamp(rgb,0.,1.),clamp(alpha,0.,1.));
}
`;

const vertex = `
attribute vec2 a_position;
void main() { gl_Position = vec4(a_position,0.,1.); }
`;

export function createGlassRenderer(canvas: HTMLCanvasElement) {
	const gl = canvas.getContext("webgl", {
		alpha: true,
		antialias: false,
		depth: false,
		premultipliedAlpha: false,
		stencil: false,
		powerPreference: "low-power",
	});
	if (!gl) return;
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
	const dispose = () => {
		gl.deleteBuffer(quad);
		gl.deleteProgram(program);
		gl.deleteShader(vs);
		gl.deleteShader(fs);
	};
	if (!vs || !fs || !program || !quad) {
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
	const uniforms = ["u_size", "u_time", "u_level", "u_phase", "u_strength", "u_opacity"].map((name) =>
		gl.getUniformLocation(program, name),
	);
	return {
		draw(time: number, level: number, phase: number, strength: number, opacity: number) {
			gl.viewport(0, 0, canvas.width, canvas.height);
			gl.uniform2f(uniforms[0], canvas.width, canvas.height);
			gl.uniform1f(uniforms[1], time);
			gl.uniform1f(uniforms[2], level);
			gl.uniform1f(uniforms[3], phase);
			gl.uniform1f(uniforms[4], strength);
			gl.uniform1f(uniforms[5], opacity);
			gl.drawArrays(gl.TRIANGLES, 0, 3);
		},
		dispose,
	};
}

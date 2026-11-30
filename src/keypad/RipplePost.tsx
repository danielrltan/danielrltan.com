import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

const PULSE_SLOTS = 5;

export interface Pulse {
  start: number;
  strength: number;
  x: number;
  y: number;
}

export interface PulseChannel {
  slots: Pulse[];
  next: number;
  lastAt: number;
}

export function createPulseChannel(): PulseChannel {
  return {
    slots: Array.from({ length: PULSE_SLOTS }, () => ({
      start: -1,
      strength: 0,
      x: 0.5,
      y: 0.5,
    })),
    next: 0,
    lastAt: 0,
  };
}

export function stampPulse(
  ch: PulseChannel,
  strength: number,
  x: number,
  y: number,
) {
  const now = performance.now();
  if (now - ch.lastAt < 70) return;
  ch.lastAt = now;
  const slot = ch.slots[ch.next]!;
  slot.start = now;
  slot.strength = strength;
  slot.x = x;
  slot.y = y;
  ch.next = (ch.next + 1) % PULSE_SLOTS;
}

const PULSE_LIFE = 1.8;

const POST_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const POST_FRAG = `
  #define N ${PULSE_SLOTS}
  precision highp float;
  uniform sampler2D uScene;
  uniform vec2 uResolution;
  uniform vec3 uPulses[N];
  uniform float uPulseStr[N];
  uniform float uToneExposure;
  varying vec2 vUv;

  vec3 RRTAndODTFit(vec3 v) {
    vec3 a = v * (v + 0.0245786) - 0.000090537;
    vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
    return a / b;
  }
  vec3 ACESFilmic(vec3 color) {
    const mat3 ACESInputMat = mat3(
      0.59719, 0.07600, 0.02840,
      0.35458, 0.90834, 0.13383,
      0.04823, 0.01566, 0.83777
    );
    const mat3 ACESOutputMat = mat3(
      1.60475, -0.10208, -0.00327,
      -0.53108, 1.10813, -0.07276,
      -0.07367, -0.00605, 1.07602
    );
    color *= uToneExposure / 0.6;
    color = ACESInputMat * color;
    color = RRTAndODTFit(color);
    color = ACESOutputMat * color;
    return clamp(color, 0.0, 1.0);
  }
  vec3 lin2srgb(vec3 c) {
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.4)) - 0.055;
    return mix(lo, hi, step(0.0031308, c));
  }

  void main() {
    float aspect = uResolution.x / max(uResolution.y, 1.0);

    vec2 disp = vec2(0.0);
    float caustic = 0.0;
    for (int i = 0; i < N; i++) {
      if (uPulses[i].x < 0.0) continue;
      float t = uPulses[i].x;
      vec2 o = vec2(uPulses[i].y, 1.0 - uPulses[i].z);
      vec2 d = (vUv - o) * vec2(aspect, 1.0);
      float r = length(d);
      vec2 dir = r > 1e-4 ? d / r : vec2(0.0);

      float front = r - 0.85 * t;
      float w = 0.11;
      float env = exp(-(front * front) / (2.0 * w * w));
      float osc = sin(front * 38.0);
      float decay = exp(-t * 1.9) / (1.0 + r * 1.7);
      float amp = 0.012 * uPulseStr[i];

      disp += dir * osc * env * decay * amp;
      caustic += env * decay * uPulseStr[i];
    }

    vec2 suv = vUv + disp;

    vec2 cdir = length(disp) > 1e-5 ? normalize(disp) : vec2(0.0);
    float camt = min(length(disp) * 0.45, 0.0024);
    vec3 hdr;
    hdr.r = texture2D(uScene, suv + cdir * camt).r;
    hdr.g = texture2D(uScene, suv).g;
    hdr.b = texture2D(uScene, suv - cdir * camt).b;
    float alpha = texture2D(uScene, suv).a;

    hdr *= 1.0 + clamp(caustic, 0.0, 1.0) * 0.06;

    vec3 col = lin2srgb(hdr);
    gl_FragColor = vec4(col, alpha);
  }
`;

interface Props {
  pulsesRef: React.MutableRefObject<PulseChannel>;
  samples?: number;
  toneExposure?: number;
}

export function RipplePost({
  pulsesRef,
  samples = 4,
  toneExposure = 1.05,
}: Props) {
  const { gl, scene, camera } = useThree();

  const pipeline = useMemo(() => {
    const rt = new THREE.WebGLRenderTarget(2, 2, {
      depthBuffer: true,
      stencilBuffer: false,
      samples,
    });
    rt.texture.minFilter = THREE.LinearFilter;
    rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.generateMipmaps = false;

    const mat = new THREE.ShaderMaterial({
      vertexShader: POST_VERT,
      fragmentShader: POST_FRAG,
      uniforms: {
        uScene: { value: rt.texture },
        uResolution: { value: new THREE.Vector2(2, 2) },
        uPulses: {
          value: Array.from(
            { length: PULSE_SLOTS },
            () => new THREE.Vector3(-1, 0.5, 0.5),
          ),
        },
        uPulseStr: { value: new Array(PULSE_SLOTS).fill(0) },
        uToneExposure: { value: toneExposure },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.NoBlending,
    });

    const quadScene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    quadScene.add(quad);
    const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    return { rt, mat, quadScene, quad, quadCam };
  }, []);

  const _buf = useMemo(() => new THREE.Vector2(), []);

  useFrame(() => {
    gl.getDrawingBufferSize(_buf);
    if (_buf.x !== pipeline.rt.width || _buf.y !== pipeline.rt.height) {
      pipeline.rt.setSize(Math.max(2, _buf.x), Math.max(2, _buf.y));
      (pipeline.mat.uniforms.uResolution.value as THREE.Vector2).copy(_buf);
    }

    const ch = pulsesRef.current;
    const uP = pipeline.mat.uniforms.uPulses.value as THREE.Vector3[];
    const uS = pipeline.mat.uniforms.uPulseStr.value as number[];
    const now = performance.now();
    for (let i = 0; i < PULSE_SLOTS; i++) {
      const p = ch?.slots[i];
      if (p && p.start > 0) {
        const age = (now - p.start) / 1000;
        if (age < PULSE_LIFE) {
          uP[i]!.set(age, p.x, p.y);
          uS[i] = p.strength;
          continue;
        }
      }
      uP[i]!.x = -1;
      uS[i] = 0;
    }

    gl.setRenderTarget(pipeline.rt);
    gl.render(scene, camera);
    gl.setRenderTarget(null);
    gl.render(pipeline.quadScene, pipeline.quadCam);
  }, 1);

  useEffect(() => {
    return () => {
      pipeline.rt.dispose();
      pipeline.mat.dispose();
      pipeline.quad.geometry.dispose();
    };
  }, [pipeline]);

  return null;
}

import React, { useEffect, useMemo, useRef, useState } from 'https://esm.sh/react@19.0.0-rc';
import { createRoot } from 'https://esm.sh/react-dom@19.0.0-rc/client';
import { Canvas, useFrame } from 'https://esm.sh/@react-three/fiber@9.0.0?external=react,react-dom,three';
import { OrbitControls, Environment, PerspectiveCamera } from 'https://esm.sh/@react-three/drei@9.103.0?external=react,react-dom,three,@react-three/fiber';
import { EffectComposer, Bloom, Vignette } from 'https://esm.sh/@react-three/postprocessing@2.16.0?external=react,react-dom,three';
import { Leva, useControls } from 'https://esm.sh/leva@0.9.47?external=react,react-dom';
import * as THREE from 'https://esm.sh/three@0.160.0';

export type TreeState = 'CHAOS' | 'FORMED';

interface ChaosFormedState {
  state: TreeState;
  setState: React.Dispatch<React.SetStateAction<TreeState>>;
  progress: number;
  progressRef: React.MutableRefObject<number>;
  autoPlay: boolean;
  setAutoPlay: React.Dispatch<React.SetStateAction<boolean>>;
}

const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

const randomInSphere = (radius: number): THREE.Vector3 => {
  const u = Math.random();
  const v = Math.random();
  const theta = 2 * Math.PI * u;
  const phi = Math.acos(2 * v - 1);
  const r = radius * Math.cbrt(Math.random());
  return new THREE.Vector3(
    r * Math.sin(phi) * Math.cos(theta),
    r * Math.sin(phi) * Math.sin(theta),
    r * Math.cos(phi)
  );
};

const randomOnCone = (height: number, baseRadius: number): THREE.Vector3 => {
  const y = Math.random() * height;
  const radiusAtY = baseRadius * (1 - y / height) * (0.6 + 0.4 * Math.random());
  const theta = Math.random() * Math.PI * 2;
  const r = radiusAtY * Math.sqrt(Math.random());
  return new THREE.Vector3(r * Math.cos(theta), y, r * Math.sin(theta));
};

const useChaosFormedState = (initial: TreeState = 'FORMED'): ChaosFormedState => {
  const [state, setState] = useState<TreeState>(initial);
  const [autoPlay, setAutoPlay] = useState<boolean>(true);
  const progressRef = useRef<number>(initial === 'FORMED' ? 1 : 0);
  const targetProgress = useRef<number>(progressRef.current);
  const [progress, setProgress] = useState<number>(progressRef.current);

  useEffect(() => {
    targetProgress.current = state === 'FORMED' ? 1 : 0;
  }, [state]);

  useEffect(() => {
    if (!autoPlay) return undefined;
    const id = window.setInterval(() => {
      setState((prev) => (prev === 'FORMED' ? 'CHAOS' : 'FORMED'));
    }, 10000);
    return () => window.clearInterval(id);
  }, [autoPlay]);

  useFrame((_, delta) => {
    const damped = THREE.MathUtils.damp(progressRef.current, targetProgress.current, 1.6, delta);
    if (Math.abs(damped - progressRef.current) > 0.0001) {
      progressRef.current = damped;
      setProgress(damped);
    }
  });

  return { state, setState, progress, progressRef, autoPlay, setAutoPlay };
};

interface DualPositionSet {
  chaos: THREE.Vector3[];
  target: THREE.Vector3[];
}

const createDualPositions = (count: number, chaosRadius: number, coneHeight: number, coneRadius: number): DualPositionSet => {
  const chaos: THREE.Vector3[] = [];
  const target: THREE.Vector3[] = [];
  for (let i = 0; i < count; i += 1) {
    chaos.push(randomInSphere(chaosRadius));
    target.push(randomOnCone(coneHeight, coneRadius));
  }
  return { chaos, target };
};

interface FoliageProps {
  count?: number;
  progressRef: React.MutableRefObject<number>;
}

const TreeFoliage: React.FC<FoliageProps> = ({ count = 2600, progressRef }) => {
  const geometry = useMemo(() => {
    const chaos = new Float32Array(count * 3);
    const target = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const c = randomInSphere(9);
      const t = randomOnCone(12, 4.5);
      c.toArray(chaos, i * 3);
      t.toArray(target, i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(chaos, 3));
    geo.setAttribute('chaosPosition', new THREE.Float32BufferAttribute(chaos, 3));
    geo.setAttribute('targetPosition', new THREE.Float32BufferAttribute(target, 3));
    const jitter = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      jitter[i] = Math.random();
    }
    geo.setAttribute('jitter', new THREE.Float32BufferAttribute(jitter, 1));
    return geo;
  }, [count]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uProgress: { value: 1 },
          uTime: { value: 0 },
        },
        vertexShader: `
          uniform float uProgress;
          uniform float uTime;
          attribute vec3 chaosPosition;
          attribute vec3 targetPosition;
          attribute float jitter;
          varying float vGlow;
          void main(){
            float eased = smoothstep(0.0,1.0,uProgress);
            vec3 pos = mix(chaosPosition, targetPosition, eased);
            float sway = sin(uTime*1.4 + jitter*6.2831)*0.05*uProgress;
            pos.xz += vec2(cos(jitter*12.0+uTime)*0.03, sin(jitter*7.0+uTime)*0.03) * uProgress;
            pos.x += sway;
            vec4 mvPosition = modelViewMatrix * vec4(pos,1.0);
            gl_Position = projectionMatrix * mvPosition;
            gl_PointSize = (2.4 + uProgress*2.0) * (1.0/ -mvPosition.z);
            vGlow = mix(0.2,1.0,uProgress) + abs(sin(uTime*1.2 + jitter*10.0))*0.1;
          }
        `,
        fragmentShader: `
          varying float vGlow;
          void main(){
            float d = length(gl_PointCoord - vec2(0.5));
            float alpha = smoothstep(0.5,0.0,d);
            vec3 emerald = vec3(0.05,0.35,0.18);
            vec3 gold = vec3(0.9,0.72,0.35);
            vec3 color = mix(emerald, gold, vGlow*0.6);
            gl_FragColor = vec4(color, alpha * vGlow);
          }
        `,
      }),
    []
  );

  useFrame((state, delta) => {
    material.uniforms.uProgress.value = progressRef.current;
    material.uniforms.uTime.value = state.clock.elapsedTime;
  });

  return <points geometry={geometry} material={material} />;
};

interface OrnamentType {
  count: number;
  color: THREE.ColorRepresentation;
  emissive: THREE.ColorRepresentation;
  size: number;
  weight: number;
  metalness?: number;
  roughness?: number;
  chaos: THREE.Vector3[];
  target: THREE.Vector3[];
}

const updateInstanced = (
  mesh: THREE.InstancedMesh,
  data: OrnamentType,
  progress: number,
  jitterScale: number
) => {
  const tempMatrix = new THREE.Matrix4();
  const tempPos = new THREE.Vector3();
  const tempQuat = new THREE.Quaternion();
  const tempScale = new THREE.Vector3();

  for (let i = 0; i < data.count; i += 1) {
    const base = easeOutCubic(Math.pow(progress, data.weight));
    const settle = Math.min(1, base * 1.2);
    tempPos.copy(data.chaos[i]).lerp(data.target[i], base);
    const bounce = Math.sin(settle * Math.PI) * 0.12 * (1 - base);
    tempPos.x += (Math.sin(i * 1.7) * 0.3 + Math.cos(i)) * (1 - base) * 0.15;
    tempPos.y += bounce * 0.6;

    const scaleValue = data.size * (1 + bounce * 0.8);
    tempQuat.setFromEuler(new THREE.Euler(
      Math.sin(i + progress * Math.PI) * 0.3,
      Math.cos(i * 0.7 + progress) * 0.5,
      Math.sin(i * 1.3) * 0.2
    ));
    tempScale.setScalar(scaleValue);
    tempMatrix.compose(tempPos, tempQuat, tempScale);
    mesh.setMatrixAt(i, tempMatrix);

    const emission = 0.35 + settle * 0.9;
    (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = emission;
  }
  mesh.instanceMatrix.needsUpdate = true;
};

const Ornaments: React.FC<{ progressRef: React.MutableRefObject<number> }> = ({ progressRef }) => {
  const gifts = useMemo<OrnamentType>(() => {
    const dual = createDualPositions(28, 12, 12, 5);
    return { count: 28, color: '#b89a4f', emissive: '#f3c775', size: 0.9, weight: 0.35, metalness: 0.7, roughness: 0.35, ...dual };
  }, []);

  const baubles = useMemo<OrnamentType>(() => {
    const dual = createDualPositions(72, 11, 12, 4.5);
    return { count: 72, color: '#c2416a', emissive: '#ff7ab5', size: 0.35, weight: 0.6, metalness: 0.8, roughness: 0.22, ...dual };
  }, []);

  const lights = useMemo<OrnamentType>(() => {
    const dual = createDualPositions(120, 10, 12, 4.8);
    return { count: 120, color: '#cddcff', emissive: '#f7f6ff', size: 0.16, weight: 0.9, metalness: 0.2, roughness: 0.1, ...dual };
  }, []);

  const giftRef = useRef<THREE.InstancedMesh>(null!);
  const baubleRef = useRef<THREE.InstancedMesh>(null!);
  const lightRef = useRef<THREE.InstancedMesh>(null!);

  useFrame(() => {
    if (giftRef.current) updateInstanced(giftRef.current, gifts, progressRef.current, 0.3);
    if (baubleRef.current) updateInstanced(baubleRef.current, baubles, progressRef.current, 0.18);
    if (lightRef.current) updateInstanced(lightRef.current, lights, progressRef.current, 0.08);
  });

  return (
    <group>
      <instancedMesh ref={giftRef} args={[undefined as unknown as THREE.BufferGeometry, undefined as unknown as THREE.Material, gifts.count]} castShadow receiveShadow>
        <boxGeometry args={[1, 0.7, 1]} />
        <meshStandardMaterial color={gifts.color} emissive={gifts.emissive} metalness={gifts.metalness} roughness={gifts.roughness} />
      </instancedMesh>
      <instancedMesh ref={baubleRef} args={[undefined as unknown as THREE.BufferGeometry, undefined as unknown as THREE.Material, baubles.count]} castShadow>
        <sphereGeometry args={[0.5, 16, 16]} />
        <meshStandardMaterial color={baubles.color} emissive={baubles.emissive} metalness={baubles.metalness} roughness={baubles.roughness} />
      </instancedMesh>
      <instancedMesh ref={lightRef} args={[undefined as unknown as THREE.BufferGeometry, undefined as unknown as THREE.Material, lights.count]}>
        <sphereGeometry args={[0.35, 10, 10]} />
        <meshStandardMaterial color={lights.color} emissive={lights.emissive} emissiveIntensity={1.6} metalness={lights.metalness} roughness={lights.roughness} />
      </instancedMesh>
    </group>
  );
};

const PalaceBackdrop: React.FC = () => (
  <group position={[0, -1.2, -6]}>
    <mesh position={[0, 6, -4]}>
      <planeGeometry args={[30, 16]} />
      <meshStandardMaterial color="#0f1b2d" metalness={0.1} roughness={0.95} />
    </mesh>
    <mesh position={[0, 3.8, -3]}>
      <torusKnotGeometry args={[6, 0.12, 150, 12]} />
      <meshStandardMaterial color="#a99054" metalness={1} roughness={0.22} />
    </mesh>
  </group>
);

const SceneContent: React.FC = () => {
  const { state, setState, progress, progressRef, autoPlay, setAutoPlay } = useChaosFormedState('FORMED');
  const [{ bloomIntensity }] = useControls(() => ({
    state: {
      value: state,
      options: ['CHAOS', 'FORMED'],
      onChange: (v: TreeState) => setState(v),
    },
    autoPlay: {
      value: autoPlay,
      onChange: (v: boolean) => setAutoPlay(v),
    },
    bloomIntensity: { value: 1.2, min: 0.4, max: 2.5, step: 0.1 },
  }), [state, autoPlay]);

  return (
    <>
      <color attach="background" args={[new THREE.Color('#0a1220')]} />
      <fog attach="fog" args={[new THREE.Color('#0a1220'), 15, 48]} />
      <PerspectiveCamera makeDefault position={[0, 4.5, 18]} fov={40} />
      <OrbitControls enablePan={false} minPolarAngle={0.9} maxPolarAngle={1.35} minDistance={12} maxDistance={22} />
      <ambientLight intensity={0.65} color="#f2d6b0" />
      <directionalLight position={[6, 12, 6]} intensity={1.2} color="#ffd89a" castShadow />
      <pointLight position={[-8, 8, 6]} intensity={0.8} color="#86c5ff" />
      <Environment preset="sunset" />
      <PalaceBackdrop />
      <group position={[0, -4, 0]}>
        <mesh position={[0, -0.6, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.5, 6.5, 60]} />
          <meshStandardMaterial color="#b89a4f" metalness={1} roughness={0.3} />
        </mesh>
        <TreeFoliage progressRef={progressRef} />
        <Ornaments progressRef={progressRef} />
      </group>
      <EffectComposer>
        <Bloom intensity={bloomIntensity} luminanceThreshold={0.8} luminanceSmoothing={0.25} radius={0.9} />
        <Vignette eskil={false} offset={0.2} darkness={0.7} />
      </EffectComposer>
      <Leva collapsed />
      <group position={[0, 7.5, 0]}>
        <points>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" count={120} array={new Float32Array(Array.from({ length: 360 }, (_, i) => {
              const radius = 6 + Math.random() * 3;
              const angle = (i / 120) * Math.PI * 2;
              return i % 3 === 0
                ? Math.cos(angle) * radius
                : i % 3 === 1
                  ? 4 + Math.random() * 2
                  : Math.sin(angle) * radius;
            }))} itemSize={3} />
          </bufferGeometry>
          <pointsMaterial size={0.15} color="#f5d372" transparent opacity={0.8} />
        </points>
      </group>
      <mesh position={[0, -5.6, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[7.5, 60]} />
        <meshStandardMaterial color="#0c141f" metalness={0.2} roughness={0.95} />
      </mesh>
    </>
  );
};

const App: React.FC = () => (
  <Canvas shadows gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}>
    <SceneContent />
  </Canvas>
);

const container = document.getElementById('grand-sultan-root');
if (container) {
  const root = createRoot(container);
  root.render(<App />);
}

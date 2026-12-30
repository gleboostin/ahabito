import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// Clay maths objects in the Ahabito palette: the hero illustration, made live.
const NAVY = '#242b47';
const CREAM = '#efe4cf';

function useClay(color, { roughness = 0.38, clearcoat = 0.6 } = {}) {
  return useMemo(() => new THREE.MeshPhysicalMaterial({
    color, roughness, metalness: 0, clearcoat, clearcoatRoughness: 0.3,
  }), [color, roughness, clearcoat]);
}

/** Studio reflections without a network fetch (RoomEnvironment is procedural). */
function Environment() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const texture = pmrem.fromScene(room, 0.04).texture;
    scene.environment = texture;
    scene.environmentIntensity = 0.32;
    return () => { scene.environment = null; texture.dispose(); room.dispose?.(); pmrem.dispose(); };
  }, [gl, scene]);
  return null;
}

/** A body that bobs on its own phase and drifts slowly. */
function Float({ children, speed = 1, amplitude = 0.12, spin = [0.15, 0.25, 0], phase = 0, ...props }) {
  const ref = useRef();
  const base = useRef(null);
  useFrame(({ clock }, delta) => {
    const node = ref.current;
    if (!node) return;
    if (!base.current) base.current = node.position.y;
    const t = clock.elapsedTime * speed + phase;
    node.position.y = base.current + Math.sin(t) * amplitude;
    node.rotation.x += delta * spin[0];
    node.rotation.y += delta * spin[1];
    node.rotation.z += delta * spin[2];
  });
  return <group ref={ref} {...props}>{children}</group>;
}

function Plus({ material }) {
  const bar = useMemo(() => new RoundedBoxGeometry(0.95, 0.3, 0.3, 4, 0.12), []);
  return <group>
    <mesh geometry={bar} material={material} castShadow />
    <mesh geometry={bar} material={material} rotation={[0, 0, Math.PI / 2]} castShadow />
  </group>;
}

function Objects() {
  const navy = useClay(NAVY, { roughness: 0.3, clearcoat: 0.8 });
  const cream = useClay(CREAM, { roughness: 0.45 });
  const cube = useMemo(() => new RoundedBoxGeometry(0.95, 0.95, 0.95, 5, 0.18), []);
  const group = useRef();
  const { pointer } = useThree();

  // The group leans toward the pointer with damping; it never follows abruptly.
  useFrame((_, delta) => {
    const node = group.current;
    if (!node) return;
    const k = 1 - Math.exp(-delta * 2.4);
    node.rotation.y += (pointer.x * 0.35 - node.rotation.y) * k;
    node.rotation.x += (-pointer.y * 0.22 - node.rotation.x) * k;
  });

  return <group ref={group}>
    <Float speed={0.8} amplitude={0.08} spin={[0.05, 0.12, 0.03]}>
      <mesh material={navy} rotation={[0.45, -0.55, 0.1]} castShadow>
        <torusGeometry args={[1.05, 0.46, 48, 96]} />
      </mesh>
    </Float>
    <Float position={[-1.55, 1.05, -0.2]} speed={1.1} phase={1.2} spin={[0.2, 0.3, 0.05]}>
      <mesh geometry={cube} material={cream} rotation={[0.4, 0.6, 0.1]} castShadow />
    </Float>
    <Float position={[1.4, 1.25, 0.1]} speed={1.3} phase={2.4} amplitude={0.1} spin={[0, 0, 0]}>
      <mesh material={cream} castShadow><sphereGeometry args={[0.42, 48, 48]} /></mesh>
    </Float>
    <Float position={[1.55, -1.0, 0.3]} speed={0.95} phase={0.6} spin={[0.1, 0.35, 0.1]}>
      <mesh material={cream} rotation={[0.2, 0.4, 0.5]} castShadow><coneGeometry args={[0.62, 0.95, 3, 1]} /></mesh>
    </Float>
    <Float position={[-1.45, -1.05, 0.4]} speed={1.2} phase={3.3} spin={[0.05, 0.2, 0.1]}>
      <Plus material={navy} />
    </Float>
  </group>;
}

/** Pauses rendering offscreen or in a hidden tab; returns frameloop mode. */
function useActive(host) {
  const [active, setActive] = React.useState(true);
  useEffect(() => {
    const node = host.current;
    let visible = true;
    const update = () => setActive(visible && !document.hidden);
    const observer = 'IntersectionObserver' in window ? new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); }) : null;
    if (node) observer?.observe(node);
    document.addEventListener('visibilitychange', update);
    return () => { observer?.disconnect(); document.removeEventListener('visibilitychange', update); };
  }, [host]);
  return active;
}

export function HeroScene({ onReady }) {
  const host = useRef(null);
  const active = useActive(host);
  return <div className="ah-hero__scene" ref={host} aria-hidden="true">
    <Canvas
      dpr={[1, 2]}
      frameloop={active ? 'always' : 'never'}
      camera={{ position: [0, 0, 7.6], fov: 38 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
      onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 0.92; onReady?.(); }}
    >
      <Environment />
      <ambientLight intensity={0.18} />
      <directionalLight position={[3, 4, 5]} intensity={1.35} />
      <directionalLight position={[-4, -2, 2]} intensity={0.35} color="#b9c6ff" />
      <Objects />
    </Canvas>
  </div>;
}

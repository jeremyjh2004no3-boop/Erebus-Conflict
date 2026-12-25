import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildShipModel } from './shipModels';
import {
  afterDraw,
  createBloomComposer,
  createStarfield,
  createStudioEnvironment,
  createThreeRenderer,
  disposeObject3D,
  loadSavedQuality,
  releaseWebGLContext,
} from './threeCore';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';

interface ShipModelViewerProps {
  unitId: string;
  zoomFactor?: number;
  className?: string;
}

/** Single persistent WebGL canvas displaying an interactive rotatable 3D ship model. */
export function ShipModelViewer({ unitId, zoomFactor = 1, className = '' }: ShipModelViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    shipHolder: THREE.Group;
    baseDist: number;
    requestRender: () => void;
    isSoftwareGl: boolean;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const quality = loadSavedQuality();
    const { renderer, isSoftwareGl } = createThreeRenderer(quality, false);
    const width = container.clientWidth || 340;
    const height = container.clientHeight || 280;
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060b14);
    const envTex = createStudioEnvironment(renderer);
    scene.environment = envTex;
    scene.environmentIntensity = 0.30;

    const camera = new THREE.PerspectiveCamera(38, width / Math.max(1, height), 0.5, 6500);
    camera.position.set(140, 88, 150);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 12;
    controls.maxDistance = 1800;
    controls.minPolarAngle = 0.14;
    controls.maxPolarAngle = Math.PI * 0.88;
    controls.autoRotate = !isSoftwareGl;
    controls.autoRotateSpeed = 0.9;

    // Key + Hemisphere + Rim lighting for crisp matte-metallic armor readability
    const hemi = new THREE.HemisphereLight(0x9bc4f2, 0x1a1512, 0.85);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xf6ead6, 1.72);
    key.position.set(160, 220, 140);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x5daee0, 0.62);
    rim.position.set(-180, 70, -150);
    scene.add(rim);

    // Subtle dark backdrop stars
    scene.add(createStarfield(420, 420, 920, 2.2, 4099, 0xd8e8ff));

    // Minimal tactical turntable grid plinth beneath ship
    const plinthGroup = new THREE.Group();
    const ringOuter = new THREE.Mesh(
      new THREE.RingGeometry(0.97, 1.0, 64),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.28, side: THREE.DoubleSide })
    );
    ringOuter.rotation.x = -Math.PI / 2;
    plinthGroup.add(ringOuter);
    const ringInner = new THREE.Mesh(
      new THREE.RingGeometry(0.64, 0.655, 48),
      new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.18, side: THREE.DoubleSide })
    );
    ringInner.rotation.x = -Math.PI / 2;
    plinthGroup.add(ringInner);
    const grid = new THREE.GridHelper(2.0, 10, 0x38bdf8, 0x1e293b);
    grid.position.y = -0.02;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.22;
    plinthGroup.add(grid);
    scene.add(plinthGroup);

    const shipHolder = new THREE.Group();
    scene.add(shipHolder);

    // GPU Bloom composer (skipped on software WebGL for performance)
    let composer: EffectComposer | null = null;
    if (!isSoftwareGl && quality !== 'low') {
      const bundle = createBloomComposer(renderer, scene, camera, width, height, 0.08, 0.24, 0.97);
      composer = bundle.composer;
    }

    let disposed = false;
    let raf = 0;
    const timers: number[] = [];
    const registerTimer = (id: number) => timers.push(id);

    const renderOnce = () => {
      if (disposed) return;
      if (composer) composer.render();
      else renderer.render(scene, camera);
    };

    const requestRender = () => {
      if (disposed) return;
      if (isSoftwareGl) {
        controls.update();
        renderOnce();
        return;
      }
      renderOnce();
    };

    const handleControlChange = () => {
      if (isSoftwareGl) renderOnce();
    };
    controls.addEventListener('change', handleControlChange);
    // Cancel idle auto-rotate as soon as the user drags to inspect manually
    const onControlStart = () => {
      controls.autoRotate = false;
    };
    controls.addEventListener('start', onControlStart);

    const state = {
      scene,
      camera,
      controls,
      shipHolder,
      baseDist: 160,
      requestRender,
      isSoftwareGl,
    };
    stateRef.current = state;

    // Continuous smooth turntable loop on real GPU; on-demand rendering on software GL
    let last = performance.now();
    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      if (!isSoftwareGl) {
        controls.update();
        if (shipHolder.children[0]) {
          // Gentle subtle hover motion & live cruise Mach afterburners
          shipHolder.position.y = Math.sin(now * 0.0014) * (state.baseDist * 0.012) + dt * 0;
          const abs = shipHolder.userData.afterburners as Array<{ outerMat: THREE.ShaderMaterial; innerMat: THREE.ShaderMaterial; phase: number }> | undefined;
          if (abs) {
            const nt = now * 0.001;
            for (const ab of abs) {
              ab.outerMat.uniforms.uTime.value = nt + ab.phase;
              ab.outerMat.uniforms.uIntensity.value = 0.78;
              ab.innerMat.uniforms.uTime.value = nt + ab.phase * 1.3;
              ab.innerMat.uniforms.uIntensity.value = 0.92;
            }
          }
        }
        renderOnce();
        raf = requestAnimationFrame(tick);
      } else {
        controls.update();
        renderOnce();
        afterDraw(renderer, () => {
          // single render settle; user interactions trigger handleControlChange
        }, registerTimer);
      }
    };

    // Scale plinth helper stored on shipHolder userData
    shipHolder.userData.plinthGroup = plinthGroup;

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || disposed) return;
      const nw = Math.max(1, Math.floor(entry.contentRect.width));
      const nh = Math.max(1, Math.floor(entry.contentRect.height));
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh, false);
      if (composer) composer.setSize(nw, nh);
      renderOnce();
    });
    ro.observe(container);

    if (!isSoftwareGl) {
      raf = requestAnimationFrame(tick);
    } else {
      tick(performance.now());
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      timers.forEach((id) => window.clearTimeout(id));
      ro.disconnect();
      controls.removeEventListener('change', handleControlChange);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      disposeObject3D(shipHolder);
      disposeObject3D(plinthGroup);
      envTex.dispose();
      composer?.dispose();
      releaseWebGLContext(renderer);
      stateRef.current = null;
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Swap 3D ship model inside the existing WebGL context when unitId changes
  useEffect(() => {
    const st = stateRef.current;
    if (!st) return;

    while (st.shipHolder.children.length > 0) {
      const child = st.shipHolder.children[0];
      st.shipHolder.remove(child);
      disposeObject3D(child);
    }

    const built = buildShipModel(unitId);
    // Keep shield bubble hidden in gallery
    built.shieldMesh.visible = false;
    st.shipHolder.userData.afterburners = built.afterburners;
    // Slight heroic nose yaw so three-quarter silhouette reads immediately
    st.shipHolder.add(built.root);
    st.shipHolder.position.y = 0;

    // Fit camera cleanly to hull bounding sphere (exclude long translucent afterburner cones!)
    built.body.updateMatrixWorld(true);
    const box = new THREE.Box3();
    built.body.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && !m.userData.isAfterburner && !m.userData.isDecal) box.expandByObject(m);
    });
    if (box.isEmpty()) box.setFromObject(built.body);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const sphere = new THREE.Sphere();
    box.getBoundingSphere(sphere);
    const radius = Math.max(8, sphere.radius);
    const plinth = st.shipHolder.userData.plinthGroup as THREE.Group | undefined;
    if (plinth) {
      plinth.scale.setScalar(radius * 1.18);
      plinth.position.set(center.x, box.min.y - radius * 0.22, center.z);
    }

    st.controls.target.copy(center);
    const baseDist = radius * 2.75;
    st.baseDist = baseDist;
    st.controls.minDistance = radius * 1.15;
    st.controls.maxDistance = radius * 7.5;
    const dist = baseDist / Math.max(0.5, zoomFactor);
    st.camera.position.set(
      center.x + dist * 0.72,
      center.y + dist * 0.44,
      center.z + dist * 0.74
    );
    st.controls.autoRotate = !st.isSoftwareGl;
    st.controls.update();
    st.requestRender();
  }, [unitId, zoomFactor]);

  return (
    <div
      ref={mountRef}
      data-testid="ship-model-viewer"
      className={`relative w-full h-full overflow-hidden select-none cursor-grab active:cursor-grabbing ${className}`}
    />
  );
}

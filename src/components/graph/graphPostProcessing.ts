import * as THREE from 'three';

export type GraphPostProcessing = {
  dispose: () => void;
  render: () => void;
  resize: (width: number, height: number, pixelRatio: number) => void;
};

/**
 * Direct single-pass crisp analytical renderer without UnrealBloomPass or dual EffectComposer
 * overhead, eliminating additive bloom glare and halving per-frame render cost.
 */
export function makeGraphPostProcessing(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
): GraphPostProcessing {
  return {
    dispose: () => undefined,
    render: () => {
      renderer.render(scene, camera);
    },
    resize: () => undefined,
  };
}

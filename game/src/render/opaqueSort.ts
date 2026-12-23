import type { Material, WebGLRenderer } from "three";

interface RenderItem {
  groupOrder: number;
  renderOrder: number;
  material: Material;
  materialVariant: number;
  z: number;
  id: number;
}

interface MaterialProperties {
  currentProgram?: { id: number };
}

type Tagged = Material & { properties?: MaterialProperties };

export function installOpaqueSort(renderer: WebGLRenderer): void {
  const programOf = (m: Material): number => {
    const t = m as Tagged;
    t.properties ??= renderer.properties.get(m) as MaterialProperties;
    return t.properties.currentProgram?.id ?? -1;
  };
  renderer.setOpaqueSort((a: RenderItem, b: RenderItem) => {
    if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
    // what leaves no depth, such as Comic strip's paths and ski trails, is lost under any ground drawn after it
    if (a.material.depthWrite !== b.material.depthWrite) return a.material.depthWrite ? -1 : 1;
    if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
    if (a.material !== b.material) {
      const pa = programOf(a.material);
      const pb = programOf(b.material);
      if (pa !== pb) return pa - pb;
      return a.material.id - b.material.id;
    }
    if (a.materialVariant !== b.materialVariant) return a.materialVariant - b.materialVariant;
    if (a.z !== b.z) return a.z - b.z;
    return a.id - b.id;
  });
}

import type { Material, WebGLRenderer } from "three";

interface RenderItem {
  groupOrder: number;
  renderOrder: number;
  material: Material;
  materialVariant: number;
  z: number;
  id: number;
}

interface Tagged {
  programId?: number;
  programVersion?: number;
}

export function installOpaqueSort(renderer: WebGLRenderer): void {
  const programOf = (m: Material): number => {
    const t = m as Material & Tagged;
    if (t.programId !== undefined && t.programVersion === m.version) return t.programId;
    const props = renderer.properties.get(m) as { currentProgram?: { id: number } };
    const program = props.currentProgram;
    if (!program) return -1;
    t.programId = program.id;
    t.programVersion = m.version;
    return program.id;
  };
  renderer.setOpaqueSort((a: RenderItem, b: RenderItem) => {
    if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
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

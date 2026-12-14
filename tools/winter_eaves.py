"""Build the square's timber cornice with blender -b --factory-startup -P tools/winter_eaves.py."""
from math import sin
from pathlib import Path

import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, roughness):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    return mat


cedar = material("Oiled cedar", (0.32, 0.125, 0.045), 0.6)
shadow = material("Recessed timber", (0.065, 0.029, 0.016), 0.9)
snow = material("Wind packed snow", (0.9, 0.93, 0.98), 0.82)
lamp = material("Amber downlights", (1, 0.63, 0.26), 0.25)
shader = lamp.node_tree.nodes.get("Principled BSDF")
shader.inputs["Emission Color"].default_value = (1, 0.46, 0.12, 1)
shader.inputs["Emission Strength"].default_value = 2.5


def beam(mat, center, size, radius):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center)
    obj = bpy.context.object
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    bevel = obj.modifiers.new("Edge", "BEVEL")
    bevel.width = radius
    bevel.segments = 2
    bpy.ops.object.modifier_apply(modifier=bevel.name)


# One metre along X. Outward is -Y so glTF's +Z faces the street.
beam(shadow, (0, -0.22, -0.08), (1, 0.6, 0.29), 0.01)
beam(cedar, (0, -0.53, 0.01), (1, 0.09, 0.16), 0.012)
for x in (-0.25, 0.25):
    beam(cedar, (x, -0.25, -0.25), (0.1, 0.66, 0.15), 0.012)
beam(lamp, (0, -0.47, -0.235), (0.14, 0.09, 0.03), 0.012)
beam(snow, (0, -0.24, 0.21), (1.02, 0.87, 0.27), 0.12)
for vertex in bpy.context.object.data.vertices:
    x, y, z = vertex.co
    vertex.co.z += 0.035 * sin(6.283185 * x) * (0.6 - y)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.join()
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.context.object.name = "Snow cornice"
target = Path(__file__).resolve().parents[1] / "game/src/world/winterEaves.glb"
bpy.ops.export_scene.gltf(filepath=str(target), export_format="GLB", export_yup=True)

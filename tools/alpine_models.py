"""Rebuild the original winter models with blender -b --factory-startup -P tools/alpine_models.py."""
from math import cos, sin, tau
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
SNOW = (0.84, 0.9, 0.99)
SHADE = (0.49, 0.6, 0.72)
FIR = (0.014, 0.058, 0.032)
BARK = (0.105, 0.051, 0.024)
STEEL = (0.27, 0.32, 0.38)
DARK = (0.026, 0.033, 0.042)
CEDAR = (0.5, 0.19, 0.052)


class Model:
    def __init__(self):
        self.verts = []
        self.faces = []
        self.colors = []

    def face(self, points, colors):
        start = len(self.verts)
        self.faces.append(tuple(range(start, start + len(points))))
        self.verts.extend(points)
        self.colors.extend(colors)

    def rod(self, start, end, radius, color, sides=5, tip=1):
        a, b = Vector(start), Vector(end)
        axis = (b - a).normalized()
        u = axis.orthogonal().normalized() * radius
        v = axis.cross(u)
        ring = [u * cos(i * tau / sides) + v * sin(i * tau / sides) for i in range(sides)]
        if sides >= 5:
            self.face([a + p for p in reversed(ring)], [color] * sides)
            self.face([b + p * tip for p in ring], [color] * sides)
        for i, p in enumerate(ring):
            q = ring[i - 1]
            self.face([a + q, a + p, b + p * tip, b + q * tip], [color] * 4)

    def save(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        mesh.update()
        colors = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="POINT")
        for vertex, color in zip(colors.data, self.colors):
            vertex.color = (*color, 1)
        bpy.context.collection.objects.link(bpy.data.objects.new(name, mesh))


def conifer(name, seed, width, base, layers, heavy=False):
    rng = Random(seed)
    tree = Model()
    tree.rod((0, 0, 0), (0, 0, 1), 0.017, BARK, tip=0.1)
    for layer in range(layers):
        t = layer / layers
        z = base + (1 - base) * t
        radius = width * (1 - t) ** 0.76
        blades = 6 if layer < layers - 2 else 4
        for i in range(blades):
            angle = (i + rng.uniform(-0.15, 0.15)) * tau / blades + layer * 2.4
            d = Vector((cos(angle), sin(angle), 0))
            cross = Vector((-d.y, d.x, 0))
            size = radius * rng.uniform(0.84, 1.16)
            height = min(1 - z, size * (1.55 if heavy else 0.95))
            origin = Vector((0, 0, z))
            root = origin + Vector((0, 0, height))
            lip = origin + size * d - Vector((0, 0, size * rng.uniform(0.08, 0.34)))
            shoulder = origin + size * 0.48 * d
            left, right = shoulder - cross * size * 0.41, shoulder + cross * size * 0.41
            crest = shoulder + Vector((0, 0, height * 0.57))
            edge = SHADE if heavy else FIR
            cap = SNOW if heavy or rng.random() < 0.82 else SHADE
            tree.face([root, left, crest], [cap, edge, cap])
            tree.face([root, crest, right], [cap, cap, edge])
            tree.face([left, lip, crest], [edge, edge, cap])
            tree.face([crest, lip, right], [cap, edge, edge])
            tree.face([left, right, lip], [FIR, FIR, edge])
            tree.face([root, right, left], [FIR, FIR, FIR])
    tree.save(name)


def birch():
    tree = Model()
    tree.rod((0, 0, 0), (0.02, 0, 1), 0.016, (0.69, 0.66, 0.61), tip=0.1)
    for i in range(12):
        z = 0.31 + i * 0.052
        d = Vector((cos(i * 2.4), sin(i * 2.4), 0))
        start = Vector((0.02 * z, 0, z))
        fork = start + d * (1 - z) * 0.23 + Vector((0, 0, 0.08))
        tree.rod(start, fork, 0.008, BARK, 4, 0.6)
        for side in (-1, 1):
            end = fork + Vector((d.x - side * d.y, d.y + side * d.x, 1.5)) * (1 - z) * 0.16
            tree.rod(fork, end, 0.005, SHADE, 3, 0.12)
    tree.save("Birch")


def sled():
    frame = Model()
    for x in (-0.2, 0.2):
        runner = [(x, -1.35, 0.02), (x, 0.49, 0.02), (x, 0.62, 0.08), (x, 0.67, 0.2), (x, 0.58, 0.48)]
        for a, b in zip(runner, runner[1:]):
            frame.rod(a, b, 0.018, STEEL, 8)
        frame.rod((x, 0.2, 0.02), (x, 0, 1), 0.018, STEEL, 8)
        frame.rod((x, -0.25, 0.02), (x, 0.12, 0.47), 0.013, STEEL)
        frame.rod((x, -0.65, 0.047), (x, -0.3, 0.047), 0.032, DARK, 6)
        frame.rod((x, 0.15, 0.47), (x, 0.59, 0.47), 0.018, STEEL)
        frame.rod((x * 0.8, 0, 1), (x * 1.5, 0, 1), 0.026, DARK, 8)
    frame.rod((-0.29, 0, 1), (0.29, 0, 1), 0.018, STEEL)
    for i in range(6):
        y = 0.18 + i * 0.078
        frame.rod((-0.22, y, 0.5), (0.22, y, 0.5), 0.037, CEDAR, 8)
    frame.save("Sled")
    back = Model()
    for z in (0.58, 0.67):
        back.rod((-0.22, 0.2 * (1-z), z), (0.22, 0.2 * (1-z), z), 0.048, SNOW, 8)
    back.save("Backrest")


def wheel():
    rim = Model()
    for i in range(24):
        a, b = tau * i / 24, tau * (i + 1) / 24
        def point(angle, r, depth):
            return (depth, r * cos(angle), r * sin(angle))
        rim.face([point(a, 0, -0.12), point(a, 1, -0.12), point(b, 1, -0.12)], [DARK] * 3)
        rim.face([point(a, 0.88, 0), point(a, 1, 0), point(b, 1, 0), point(b, 0.88, 0)], [STEEL] * 4)
        rim.face([point(a, 0.88, 0), point(b, 0.88, 0), point(b, 0.88, -0.12), point(a, 0.88, -0.12)], [STEEL] * 4)
        rim.face([point(a, 0.25, 0.06), point(a, 0.25, -0.12), point(b, 0.25, -0.12), point(b, 0.25, 0.06)], [STEEL] * 4)
        if i % 4 == 0:
            for offset in (-0.16, 0.16):
                rim.rod(point(a, 0.1, 0), point(a + offset, 0.94, -0.02), 0.072, (0.61, 0.64, 0.68), 5, 0.62)
        rim.face([point(a, 0, 0.06), point(a, 0.25, 0.06), point(b, 0.25, 0.06)], [STEEL] * 3)
    rim.save("Alloy")


conifer("Spruce", 42, 0.19, 0.13, 9)
conifer("Spire", 76, 0.155, 0.08, 10)
conifer("Tykky", 8, 0.21, 0.12, 10, True)
conifer("Pine", 15, 0.21, 0.48, 6)
birch()
sled()
wheel()
target = Path(__file__).resolve().parents[1] / "game/src/world/alpine.glb"
bpy.ops.export_scene.gltf(filepath=str(target), export_format="GLB", export_vertex_color="ACTIVE", export_yup=True)

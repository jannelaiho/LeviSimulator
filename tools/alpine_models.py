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
RED = (0.72, 0.045, 0.025)
ORANGE = (1.0, 0.26, 0.025)
GLASS = (0.12, 0.28, 0.39)
RUBBER = (0.035, 0.045, 0.052)
WHITE = (0.88, 0.91, 0.94)
YELLOW = (1.0, 0.68, 0.08)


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


def colored_box(model, center, size, color):
    """A low-poly box authored in game axes (X lateral, Y up, -Z front)."""
    x, y, z = center
    w, h, d = (v / 2 for v in size)
    corners = [
        (x-w,y-h,z-d),(x+w,y-h,z-d),(x+w,y+h,z-d),(x-w,y+h,z-d),
        (x-w,y-h,z+d),(x+w,y-h,z+d),(x+w,y+h,z+d),(x-w,y+h,z+d),
    ]
    for face in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (3, 7, 6, 2), (0, 4, 7, 3), (1, 2, 6, 5)):
        game_face(model, [corners[i] for i in face], [color] * len(face))


def game_face(model, points, colors):
    model.face([(x, -z, y) for x, y, z in points], colors)


def game_rod(model, a, b, radius, color, sides=6):
    """Rod helper with endpoints expressed in game axes; Model.rod uses Blender axes."""
    # Game -> Blender: (x, y-up, z-forward) to (x, -z, y); export_yup reverses it.
    convert = lambda p: (p[0], -p[2], p[1])
    model.rod(convert(a), convert(b), radius, color, sides)


def snowmobile_kit():
    kit = Model()
    # A molded rally-touring nose with a smoked, swept screen and a two-piece pannier.
    game_face(kit,[(-0.31,0.68,-0.65),(0.31,0.68,-0.65),(0.23,0.91,-0.38),(-0.23,0.91,-0.38)], [RED,RED,ORANGE,ORANGE])
    game_face(kit,[(-0.23,0.91,-0.38),(0.23,0.91,-0.38),(0.14,1.15,-0.28),(-0.14,1.15,-0.28)], [GLASS]*4)
    game_face(kit,[(-0.14,1.15,-0.28),(0.14,1.15,-0.28),(0.19,1.2,-0.12),(-0.19,1.2,-0.12)], [GLASS]*4)
    colored_box(kit,(0,0.89,0.99),(0.48,0.25,0.36),DARK)
    colored_box(kit,(0,1.035,0.99),(0.51,0.035,0.39),STEEL)
    for side in (-1,1):
        game_face(kit,[(side*.29,.49,-.13),(side*.46,.55,-.17),(side*.46,.72,.18),(side*.29,.69,.22)], [ORANGE,RED,RED,ORANGE])
        for i in range(3):
            game_rod(kit,(side*.38,.57+i*.055,-.02),(side*.43,.57+i*.055,.12),.012,RUBBER,4)
        game_rod(kit,(side*.39,.3,-.88),(side*.39,.3,-1.13),.022,STEEL)
        game_rod(kit,(side*.39,.3,-1.13),(side*.39,.3,-1.4),.018,WHITE)
    for i in range(8):
        colored_box(kit,(0,.02,.48+i*.13),(.36,.035,.055),RUBBER)
    kit.save("SnowmobileKit")


def snowcat_kit():
    kit = Model()
    # Cab glazing, protective rails and working lights, placed over the stock groomer cab.
    game_face(kit,[(-.94,2.0,-2.13),(.94,2.0,-2.13),(.86,3.04,-1.94),(-.86,3.04,-1.94)], [GLASS]*4)
    for side in (-1,1):
        game_rod(kit,(side*1.12,1.95,-1.9),(side*1.12,3.12,-1.72),.035,WHITE)
        game_rod(kit,(side*1.12,3.12,-1.72),(side*1.12,3.15,.28),.035,WHITE)
        colored_box(kit,(side*.68,3.36,-1.76),(.35,.15,.09),YELLOW)
        colored_box(kit,(side*1.0,1.23,-3.22),(.16,.42,.055),ORANGE)
    # Alternating high-visibility blade markers and a deeper steel cutting edge.
    for i in range(10):
        x=-1.85+i*.41
        color=ORANGE if i%2==0 else WHITE
        game_face(kit,[(x,.35,-3.27),(x+.19,.35,-3.27),(x+.25,1.1,-3.25),(x+.06,1.1,-3.25)], [color]*4)
    colored_box(kit,(0,.05,-3.0),(4.18,.075,.09),STEEL)
    # Separate comb fingers, scaled to stay inside the groomer's nominal rear envelope.
    for i in range(15):
        x=-1.35+i*.193
        game_rod(kit,(x,.35,3.42),(x,.08,3.63),.025,RUBBER,5)
    colored_box(kit,(0,3.4,-.17),(1.85,.08,.28),DARK)
    for x in (-.72,-.24,.24,.72): colored_box(kit,(x,3.42,-.19),(.17,.13,.12),YELLOW)
    kit.save("SnowcatKit")


def pickup_kit():
    kit = Model()
    # A Finnish work-truck ladder rack sits entirely over the open bed, aft of the cab.
    # Sills, corner posts and crossbars form one readable silhouette without touching lamps.
    for side in (-1, 1):
        x = side * 0.76
        game_rod(kit,(x,1.22,0.82),(x,2.14,0.82),.045,STEEL,6)
        game_rod(kit,(x,1.22,2.38),(x,2.14,2.38),.045,STEEL,6)
        game_rod(kit,(x,2.12,0.82),(x,2.12,2.38),.038,STEEL,6)
        # Four bright anchor loops make the bed hardware legible from a chase camera.
        for z in (0.92, 1.18, 2.02, 2.28):
            game_rod(kit,(side*.55,1.245,z),(side*.7,1.31,z),.023,YELLOW,5)
    for z in (0.9, 2.3):
        game_rod(kit,(-.76,2.12,z),(.76,2.12,z),.04,STEEL,6)
        colored_box(kit,(0,2.14,z),(.34,.075,.09),DARK)
    # Recessed lockbox at the bed's forward end with a raised lid and latch.
    colored_box(kit,(0,1.03,0.96),(1.18,.25,.48),DARK)
    colored_box(kit,(0,1.17,0.96),(1.22,.055,.5),STEEL)
    colored_box(kit,(0,1.14,0.705),(.16,.085,.035),YELLOW)
    # Low-profile bed-rail caps and tailgate corner protectors; keep the factory tail lamps clear.
    for side in (-1,1):
        colored_box(kit,(side*.79,1.22,1.64),(.08,.055,1.55),RUBBER)
        colored_box(kit,(side*.79,1.05,2.49),(.08,.25,.06),STEEL)
    kit.save("PickupKit")


conifer("Spruce", 42, 0.19, 0.13, 9)
conifer("Spire", 76, 0.155, 0.08, 10)
conifer("Tykky", 8, 0.21, 0.12, 10, True)
conifer("Pine", 15, 0.21, 0.48, 6)
birch()
sled()
wheel()
snowmobile_kit()
snowcat_kit()
pickup_kit()
target = Path(__file__).resolve().parents[1] / "game/src/world/alpine.glb"
bpy.ops.export_scene.gltf(filepath=str(target), export_format="GLB", export_vertex_color="ACTIVE", export_yup=True)

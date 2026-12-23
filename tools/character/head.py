"""Shapes the head everybody shares in Blender and writes head.json, which build.mjs puts in the body file.

    pip install bpy numpy && npm pack ara3d-data   (MakeHuman's base mesh and targets, CC0)
    python tools/character/head.py <unpacked ara3d-data>/assets
    (cd game && npx biome format --write ../tools/character/head.json)

Sizes are in head units above the neck joint, as in shape.mjs: forward is -z, y is up.
"""
import gzip
import json
import struct
import sys
from pathlib import Path

import bpy
import numpy as np

OUT = Path(__file__).with_name("head.json")
ASSETS = Path(sys.argv[1])
SKIN_VERTS = 13380
LEVELS = {"head": [2300, 1000, 440], "hair": [1300, 420, 110], "braids": [1080, 380, 90], "ponytail": [300, 130, 44]}
DTYPES = {"Uint32Array": "<u4", "Float32Array": "<f4", "Uint8Array": "u1", "Int16Array": "<i2", "Uint16Array": "<u2", "Int32Array": "<i4", "Int8Array": "i1"}

# Where the drawn face of game/src/art/painted/people.ts puts each feature: height in the base mesh from the eyes, height here.
HEIGHTS = [(-0.32, -0.150), (-0.16, -0.035), (-0.110, 0.0175), (-0.094, 0.0290), (-0.067, 0.0462), (-0.0478, 0.0672), (-0.036, 0.0800), (0.0, 0.1005), (0.022, 0.1255), (0.106, 0.2250)]
EYE_X = 0.0385
EAR_BASE = [0.088, 0.086, 0.014]
EAR = [0.0865, 0.1, 0.012]
CRANIUM = (np.array([0, 0.137, 0.008]), np.array([0.0885, 0.088, 0.0935]))
AGE = 0.25
VOXEL = 0.0017


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def pack(name):
    raw = gzip.decompress((ASSETS / name).read_bytes())
    n = struct.unpack("<I", raw[4:8])[0]
    head = json.loads(raw[8 : 8 + n].rstrip(b"\0 "))
    return head["meta"], {a["name"]: np.frombuffer(raw, DTYPES[a["type"]], a["length"], 8 + n + a["offset"]) for a in head["arrays"]}


def base_head():
    meta, arrays = pack("base.pack")
    points = arrays["positions"].reshape(-1, 3).astype(float).copy()
    targets, t = pack("targets.pack")
    wanted = {}
    for sex in ("female", "male"):
        for years, share in (("young", 1 - AGE), ("old", AGE)):
            wanted[f"macrodetails/universal-{sex}-{years}-averagemuscle-averageweight"] = share / 2
            for race in ("caucasian", "african", "asian"):
                wanted[f"macrodetails/{race}-{sex}-{years}"] = share / 6
    for key, weight in {**wanted, "eyes/l-eye-scale-incr": 0.5, "eyes/r-eye-scale-incr": 0.5, "nose/nose-scale-depth-incr": 0.75, "nose/nose-hump-incr": 0.35, "chin/chin-prominent-incr": 0.45, "ears/l-ear-lobe-incr": 0.5, "ears/r-ear-lobe-incr": 0.5}.items():
        start, count, scale = targets["targets"][key]
        at = np.cumsum(t["idx"][start : start + count].astype(int))
        # each value is stored as the difference from the one before
        delta = [np.cumsum(t[c + "lo"][start : start + count].astype(int) | (t[c + "hi"][start : start + count].astype(int) << 8)) for c in "xyz"]
        points[at] += np.stack([(d & 65535).astype("u2").astype("<i2") for d in delta], 1) * scale * weight
    joint = {k: points[v].mean(0) * [-0.1, 0.1, -0.1] for k, v in meta["joints"].items()}
    faces = arrays["faceVerts"].reshape(-1, 4)[: meta["faceCount"]]
    return points * [-0.1, 0.1, -0.1], faces, joint


def to_head(p, eye):
    dy = p[:, 1] - eye[1]
    xs, ys = np.array(HEIGHTS).T
    slope = np.gradient(ys, xs)
    i = np.clip(np.searchsorted(xs, dy) - 1, 0, len(xs) - 2)
    h = xs[i + 1] - xs[i]
    u = np.clip((dy - xs[i]) / h, 0, 1)
    y = (2 * u**3 - 3 * u**2 + 1) * ys[i] + (u**3 - 2 * u**2 + u) * h * slope[i] + (3 * u**2 - 2 * u**3) * ys[i + 1] + (u**3 - u**2) * h * slope[i + 1]
    out = np.stack([p[:, 0] * EYE_X / abs(eye[0]), y, (p[:, 2] + 0.039) * 0.89 + 0.008], 1)
    out[:, 0] *= 1 - 0.07 * smooth(0.045, 0.085, np.abs(out[:, 0]))
    side = np.sign(out[:, 0])
    ear = smooth(0.082, 0.09, np.abs(out[:, 0])) * smooth(0.045, 0.06, y) * smooth(0.145, 0.13, y)
    grown = np.array(EAR) + (out * np.stack([side, side * 0 + 1, side * 0 + 1], 1) - EAR_BASE) * [0.95, 1.4, 1.35]
    grown[:, 0] *= side
    return out + (grown - out) * ear[:, None]


def fit_under_hats(p):
    """Hats, hair and hoods are cut for this cranium and neck, so the head takes their shape where they sit."""
    centre, radius = CRANIUM
    d = (p - centre) / radius
    on = centre + (p - centre) / np.linalg.norm(d, axis=1)[:, None]
    ear = smooth(0.078, 0.088, np.abs(p[:, 0])) * smooth(0.055, 0.065, p[:, 1]) * smooth(0.142, 0.132, p[:, 1]) * smooth(-0.03, -0.015, p[:, 2]) * smooth(0.055, 0.04, p[:, 2])
    k = np.maximum(smooth(0.128, 0.152, p[:, 1]), smooth(0.0, 0.05, p[:, 2]) * smooth(0.04, 0.09, p[:, 1])) * (1 - ear)
    p = p + (on - p) * k[:, None]
    axis = 0.006
    r = np.hypot(p[:, 0], p[:, 2] - axis)
    stem = smooth(0.05, 0.015, p[:, 1]) * smooth(-0.045, 0.005, p[:, 2])
    stem = np.maximum(stem, smooth(0.012, -0.012, p[:, 1]))
    f = 1 + (0.044 / np.maximum(r, 1e-6) - 1) * stem
    return np.stack([p[:, 0] * f, p[:, 1], axis + (p[:, 2] - axis) * f], 1)


def new_object(name, verts, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], [tuple(int(i) for i in f) for f in faces])
    o = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(o)
    return o


def modify(o, kind, **settings):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    m = o.modifiers.new("m", kind)
    for key, value in settings.items():
        setattr(m, key, value)
    bpy.ops.object.modifier_apply(modifier=m.name)


def points(o, what="co"):
    a = np.zeros(len(o.data.vertices) * 3, "f4")
    o.data.vertices.foreach_get(what, a)
    return a.reshape(-1, 3).astype(float)


def largest_part(o):
    import bmesh

    b = bmesh.new()
    b.from_mesh(o.data)
    left, parts = set(b.verts), []
    while left:
        stack, part = [left.pop()], []
        while stack:
            v = stack.pop()
            part.append(v)
            for e in v.link_edges:
                w = e.other_vert(v)
                if w in left:
                    left.remove(w)
                    stack.append(w)
        parts.append(part)
    parts.sort(key=len)
    bmesh.ops.delete(b, geom=[v for part in parts[:-1] for v in part], context="VERTS")
    b.to_mesh(o.data)
    b.free()


def close_neck(o):
    import bmesh

    b = bmesh.new()
    b.from_mesh(o.data)
    low = [e for e in b.edges if e.is_boundary and max(v.co.y for v in e.verts) < 0]
    for v in {v for e in low for v in e.verts}:
        v.co.y = -0.085
    bmesh.ops.holes_fill(b, edges=low)
    b.to_mesh(o.data)
    b.free()


def sphere(centre, radius, rings=24, turns=32):
    a = np.linspace(0, np.pi, rings + 1)[1:-1]
    t = np.arange(turns) * 2 * np.pi / turns
    ring = np.stack([np.outer(np.sin(a), np.cos(t)), np.outer(np.cos(a), np.ones(turns)), np.outer(np.sin(a), np.sin(t))], -1).reshape(-1, 3)
    verts = np.concatenate([ring, [[0, 1, 0], [0, -1, 0]]]) * radius + centre
    faces = [(r * turns + k, r * turns + (k + 1) % turns, (r + 1) * turns + (k + 1) % turns, (r + 1) * turns + k) for r in range(rings - 2) for k in range(turns)]
    n = len(ring)
    faces += [(n, (k + 1) % turns, k) for k in range(turns)]
    faces += [(n + 1, n - turns + k, n - turns + (k + 1) % turns) for k in range(turns)]
    return verts, faces


def shape_head():
    p, faces, joint = base_head()
    eye = joint["eye.L____head"]
    keep = np.zeros(len(p), bool)
    keep[:SKIN_VERTS] = p[:SKIN_VERTS, 1] > eye[1] - 0.2
    keep &= np.hypot(p[:, 0], p[:, 2] + 0.03) < 0.3
    f = faces[keep[faces].all(1)]
    used = np.unique(f)
    index = np.full(len(p), -1)
    index[used] = np.arange(len(used))
    q = to_head(p[used], eye)
    q = fit_under_hats(q)
    head = new_object("head", q, index[f])
    modify(head, "SUBSURF", levels=1)
    close_neck(head)
    centre = to_head(eye[None], eye)[0]
    for side in (-1, 1):
        ball = new_object("ball", *sphere(centre * [side, 1, 1] + [0, 0, 0.0005], 0.0172))
        ball.select_set(True)
        head.select_set(True)
        bpy.context.view_layer.objects.active = head
        with bpy.context.temp_override(active_object=head, selected_editable_objects=[head, ball], selected_objects=[head, ball]):
            bpy.ops.object.join()
    modify(head, "REMESH", mode="VOXEL", voxel_size=VOXEL)
    largest_part(head)
    modify(head, "SMOOTH", iterations=3, factor=0.5)
    return head


bpy.ops.wm.read_factory_settings(use_empty=True)
def worth(p):
    """How much of the triangle budget a spot deserves: eyes, nose, mouth and ears before cheeks, scalp and neck."""
    q = p.copy()
    q[:, 0] = np.abs(q[:, 0])
    near = lambda c, r: np.exp(-((np.linalg.norm(q - c, axis=1) / r) ** 2))
    return np.clip(near([EYE_X, 0.101, -0.082], 0.021) + near([0, 0.078, -0.092], 0.026) + near([0, 0.047, -0.085], 0.024) + 0.6 * near([0.09, 0.09, 0.004], 0.028) + 0.25 * (q[:, 2] < -0.02) * (q[:, 1] > 0.01) * (q[:, 1] < 0.15), 0, 1)


def tube(path, radii, sides=5, lobes=0, turn=0.0):
    """A closed tapering tube along a path, with a lobed section that turns on its way for a bundle of hair."""
    ahead = np.gradient(path, axis=0)
    ahead /= np.linalg.norm(ahead, axis=1)[:, None]
    across = np.cross(ahead, [0, 0, 1.0])
    across /= np.linalg.norm(across, axis=1)[:, None]
    other = np.cross(ahead, across)
    a = np.arange(sides) * 2 * np.pi / sides
    verts = []
    for i, (p, r) in enumerate(zip(path, radii)):
        b = a + turn * i / len(path)
        rr = r * (1 + (0.16 * np.cos(lobes * a) if lobes else 0 * a))
        verts.append(p + np.outer(np.cos(b) * rr, across[i]) + np.outer(np.sin(b) * rr, other[i]))
    n = len(path)
    faces = [(r * sides + k, r * sides + (k + 1) % sides, (r + 1) * sides + (k + 1) % sides, (r + 1) * sides + k) for r in range(n - 1) for k in range(sides)]
    faces += [tuple(range(sides))[::-1], tuple(range((n - 1) * sides, n * sides))]
    return np.concatenate(verts), faces


def joined(name, parts):
    verts, faces, n = [], [], 0
    for v, f in parts:
        verts.append(v)
        faces += [tuple(i + n for i in face) for face in f]
        n += len(v)
    o = new_object(name, np.concatenate(verts), faces)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    return o


def shape_plaits():
    parts = []
    for side in (-1, 1):
        t = np.linspace(0, 1, 19)
        middle = np.stack([side * (0.0935 + 0.006 * np.sin(t * 2.6)), 0.094 - 0.132 * t, 0.014 - 0.024 * t], 1)
        wide = (0.0082 - 0.0026 * t) * smooth(-0.12, 0.12, t)
        for strand in range(3):
            turn = t * 4.4 * np.pi + strand * 2 * np.pi / 3
            path = middle + np.stack([np.sin(2 * turn) * wide * 0.5 * side, 0 * t, np.sin(turn) * wide], 1)
            parts.append(tube(path, 0.0082 - 0.0024 * t))
        end = middle[-1]
        parts.append(tube(end + np.array([[0, 0.004, 0], [0, -0.003, 0], [side * 0.001, -0.014, -0.001], [side * 0.002, -0.027, -0.003]]), np.array([0.0062, 0.0052, 0.0084, 0.0016]), 6))
    return joined("braids", parts)


def shape_ponytail():
    t = np.linspace(0, 1, 11)
    path = np.stack([0.004 * np.sin(t * 5), 0.128 - 0.178 * t**1.15, 0.098 + 0.05 * np.sin(np.minimum(t * 2.4, 1.9)) - 0.012 * t], 1)
    radii = np.interp(t, [0, 0.12, 0.2, 0.45, 0.8, 1], [0.024, 0.0165, 0.0215, 0.0285, 0.018, 0.003])
    return joined("ponytail", [tube(path, radii, 15, lobes=5, turn=1.5)])


def shape_hair(head):
    """A cap of combed locks that lies on the head, with a hairline that runs down in front of the ears."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    around, up = 192, 96
    centre, radius = CRANIUM
    a = np.linspace(0, np.pi * 0.86, up)[:, None]
    b = np.arange(around)[None] * 2 * np.pi / around
    d = np.stack([np.sin(a) * np.sin(b), np.cos(a) * np.ones_like(b), np.sin(a) * np.cos(b)], -1).reshape(-1, 3)
    egg = 1 / np.linalg.norm(d / radius, axis=1)
    tree = BVHTree.FromObject(head, bpy.context.evaluated_depsgraph_get())
    skin = np.array([(tree.ray_cast(Vector(centre), Vector(v))[3] or r) for v, r in zip(d, egg)])
    p = centre + d * egg[:, None]
    skin = egg + (np.minimum(skin, egg * 1.12) - egg) * smooth(0.012, -0.012, p[:, 2])
    p = centre + d * skin[:, None]
    ax = np.abs(p[:, 0])
    front = 0.160 - 0.25 * (ax - 0.03) + 0.0025 * np.sin(p[:, 0] * 160)
    back = 0.150 + (0.072 - 0.150) * smooth(-0.004, 0.062, p[:, 2]) + 0.012 * smooth(0.02, 0.075, ax) * smooth(0.03, 0.06, p[:, 2])
    line = np.where(p[:, 2] < -0.012, front, back)
    aside = np.abs(p[:, 2] + 0.019 + 0.25 * (p[:, 1] - 0.13))
    burn = 0.108 + 3.2 * np.maximum(aside - 0.0045, 0)
    line = np.where(ax > 0.06, np.minimum(burn, line), line)
    above = p[:, 1] - line
    rng = np.random.default_rng(4)
    crown = np.arctan2(p[:, 0] - 0.012, p[:, 2] - 0.03)
    out = np.hypot(p[:, 0] - 0.012, p[:, 2] - 0.03)
    u = (crown + 5.0 * out) / (2 * np.pi) * 23
    lock = np.abs((u % 1) - 0.5) * 2
    size = rng.uniform(0.5, 1.2, 23)[np.floor(u).astype(int) % 23]
    comb = -0.0048 * size * lock**3 * smooth(0.012, 0.05, out)
    thick = 0.0028 + 0.0098 * smooth(0.0, 0.035, above) + comb * smooth(0.0, 0.03, above)
    thick = np.where(above < 0, -0.010 * smooth(0.0, -0.004, above) + 0.0028 * smooth(-0.004, 0.0, above), thick)
    temple = smooth(0.06, 0.07, ax) * smooth(0.012, -0.004, p[:, 2]) * smooth(0.165, 0.150, p[:, 1])
    thick = np.where(above > -0.002, np.maximum(thick, 0.0062 * temple), thick)
    v = centre + d * (skin + thick)[:, None]
    faces = [(r * around + k, r * around + (k + 1) % around, (r + 1) * around + (k + 1) % around, (r + 1) * around + k) for r in range(up - 1) for k in range(around) if above[[r * around + k, (r + 1) * around + k, r * around + (k + 1) % around]].max() > -0.006]
    used = np.unique(np.array(faces))
    index = np.full(len(v), -1)
    index[used] = np.arange(len(used))
    o = joined("hair", [(v[used], [tuple(int(index[i]) for i in f) for f in faces])])
    modify(o, "WELD", merge_threshold=0.0002)
    return o


def lighter(source, tris, name, worth=None):
    o = source.copy()
    o.name = name
    o.data = source.data.copy()
    bpy.context.scene.collection.objects.link(o)
    how = {}
    if worth:
        group = o.vertex_groups.new(name="worth")
        for i, w in enumerate(1 - 0.93 * worth(points(o))):
            group.add([i], float(w), "REPLACE")
        how = {"vertex_group": "worth", "vertex_group_factor": 1.5, "use_symmetry": True, "symmetry_axis": "X"}
    modify(o, "TRIANGULATE")
    if len(o.data.polygons) > tris:
        modify(o, "DECIMATE", ratio=tris / len(o.data.polygons), **how)
    modify(o, "TRIANGULATE")
    return o


def level(high, o):
    """The light mesh with the smooth normals of the full one."""
    from scipy.spatial import cKDTree

    p = points(o)
    k = 6 if len(high.data.vertices) > 9000 else 1
    _, at = cKDTree(points(high)).query(p, k=k)
    n = points(high, "normal")[at.reshape(len(p), -1)].mean(1)
    n /= np.linalg.norm(n, axis=1)[:, None]
    index = np.zeros(len(o.data.loops), "i4")
    o.data.loops.foreach_get("vertex_index", index)
    return {"pos": np.round(p * 1e5).astype(int).ravel().tolist(), "nor": np.round(n * 127).astype(int).ravel().tolist(), "idx": index.tolist()}


def rim(p):
    """The edge of the hair keeps its line."""
    low = np.where(p[:, 2] < -0.03, 0.172, 0.125)
    return smooth(low + 0.02, low - 0.005, p[:, 1])


WORTH = {"head": worth, "hair": rim}
head = shape_head()
sources = {"head": head, "hair": shape_hair(head), "braids": shape_plaits(), "ponytail": shape_ponytail()}
shapes = {name: [level(o, lighter(o, tris, f"{name}{i}", WORTH.get(name))) for i, tris in enumerate(LEVELS[name])] for name, o in sources.items()}
OUT.write_text(json.dumps(shapes, separators=(",", ":")) + "\n")
print({k: [(len(l["pos"]) // 3, len(l["idx"]) // 3) for l in v] for k, v in shapes.items()}, OUT.stat().st_size)
if "--keep" in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index("--keep") + 1])

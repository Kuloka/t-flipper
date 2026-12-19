#!/usr/bin/env python3
"""Build src/assets/{tembed,tdisplay}.glb from the LilyGO STEP files in cad/.

  pip install cadquery-ocp numpy
  python tools/step_to_glb.py

The files come from 3D_files/ of github.com/Xinyuan-LilyGO/T-Embed-CC1101 and
from dimensions/ of github.com/Xinyuan-LilyGO/T-Display-S3.
Normals come from the CAD surfaces rather than from the triangles, so round
edges stay round. Units are mm, in the frame of the case: the front looks to -z
and y points down when the device is held. The wheel of the T-Embed is at x = 28,
the USB socket of the T-Display at x = -30.
"""
import json
import struct
from collections import defaultdict
from pathlib import Path

import numpy as np
from OCP.BRep import BRep_Tool
from OCP.BRepGProp import BRepGProp_Face
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.gp import gp_Pnt, gp_Vec
from OCP.STEPControl import STEPControl_Reader
from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED, TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS

LINEAR, ANGULAR = 0.03, 0.2  # mm, rad
ROOT = Path(__file__).resolve().parent.parent

# file -> names of its solids
SOLIDS = {
    "case": ["body", "cover", "lid", "plate", "insert", "insert", "insert", "insert"],
    "wheel": ["wheel", "knob", "wheelbase"],
    "key1": ["keys"],
    "key2": ["keys"],
}


def to_case(v, is_normal=False):
    """Board frame -> case frame: half a turn about x, then a shift."""
    v = v * [1, -1, -1]
    return v if is_normal else v + [-92.7, 75.15, 3.2]


def board_material(low, high):
    """What a component of the board is made of, from its box (board frame)."""
    (x0, y0, z0), (x1, y1, z1) = low, high
    x, y, size = (x0 + x1) / 2, (y0 + y1) / 2, max(x1 - x0, y1 - y0)
    radius = float(np.hypot(x - 120.7, y - 75.15))
    if z1 > 1.25:  # front side
        if size > 20 and radius < 3 or z1 > 4:
            return "metal"  # encoder
        if 10 < radius < 15 and size < 3.5:
            return "led"
        if 70 < x < 81 and y > 83 and size < 2:
            return "gold"
    elif x > 130 or 98 < x < 110 and y < 69 and size > 5 or 61 < x < 83 and 62 < y < 81 and size > 15:
        return "metal"  # USB, microSD, ESP32-S3 module
    elif size < 1 and 70 < x < 81 and y > 83:
        return "gold"
    elif 85 < x < 97 and y < 70.5 and size > 8:
        return "connector"
    return "passive" if size < 1.9 else "chip"


def display_to_case(v, is_normal=False):
    """T-Display: the board stands upright in its file, USB at the bottom."""
    v = np.stack([v[:, 1], -v[:, 0], v[:, 2]], 1)
    return v if is_normal else v - [30, 0, 0]


def display_material(low, high):
    (x0, y0, z0), (x1, y1, z1) = low, high
    size = max(x1 - x0, y1 - y0)
    if z0 < -1.21:  # display side
        if -5 < x0 < 4 and y1 < 8:
            return "metal"  # USB
        return "connector" if y0 > 30 else "button"
    if y1 < 6 and size > 4:
        return "connector"  # battery socket
    if size < 1.9:
        return "passive"
    return "chip"


def shapes(shape, kind):
    it = TopExp_Explorer(shape, kind)
    while it.More():
        yield it.Current()
        it.Next()


def mesh_faces(solid):
    """Points, normals and triangles of every face."""
    BRepMesh_IncrementalMesh(solid, LINEAR, False, ANGULAR, True)
    faces = []
    for item in shapes(solid, TopAbs_FACE):
        face = TopoDS.Face_s(item)
        loc = TopLoc_Location()
        tri = BRep_Tool.Triangulation_s(face, loc)
        if tri is None:
            print("warning: a face was not meshed")
            continue
        trsf = loc.Transformation()
        surface = BRepGProp_Face(face)  # its normals already point outwards
        n = tri.NbNodes()
        p = np.zeros((n, 3))
        for i in range(n):
            q = tri.Node(i + 1).Transformed(trsf)
            p[i] = q.X(), q.Y(), q.Z()
        flip = face.Orientation() == TopAbs_REVERSED
        t = np.array([tri.Triangle(i + 1).Get() for i in range(tri.NbTriangles())]) - 1
        if flip:
            t = t[:, [0, 2, 1]]
        flat = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
        fallback = np.zeros((n, 3))
        for k in range(3):
            np.add.at(fallback, t[:, k], flat)
        nn = np.zeros((n, 3))
        for i in range(n):
            uv, q, v = tri.UVNode(i + 1), gp_Pnt(), gp_Vec()
            surface.Normal(uv.X(), uv.Y(), q, v)
            nn[i] = v.X(), v.Y(), v.Z()
        bad = np.linalg.norm(nn, axis=1) < 1e-9  # poles of cones and spheres
        nn[bad] = fallback[bad]
        nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-12)
        agree = np.einsum("ij,ij->i", nn, fallback) > 0
        assert agree.mean() > 0.9, "normals point inwards"
        faces.append((p, nn, t))
    return faces


def split_board(faces, slab, material_of):
    """Yields (material, face). Touching faces above or below the board are one component."""
    parent = list(range(len(faces)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    owner, parts = {}, []
    for i, (p, _, _) in enumerate(faces):
        if p[:, 2].min() > slab[0] - 0.01 and p[:, 2].max() < slab[1] + 0.01:
            yield "board", faces[i]
            continue
        parts.append(i)
        for key in map(tuple, p.round(2)):
            parent[find(i)] = find(owner.setdefault(key, i))
    groups = defaultdict(list)
    for i in parts:
        groups[find(i)].append(i)
    for members in groups.values():
        points = np.concatenate([faces[i][0] for i in members])
        material = material_of(points.min(0), points.max(0))
        for i in members:
            yield material, faces[i]


def solids_of(name):
    reader = STEPControl_Reader()
    assert int(reader.ReadFile(str(ROOT / f"cad/{name}.stp"))) == 1, f"cannot read {name}.stp"
    reader.TransferRoots()
    return list(shapes(reader.OneShape(), TopAbs_SOLID))


def tembed():
    parts = defaultdict(list)
    for file, names in SOLIDS.items():
        solids = solids_of(file)
        assert len(solids) == len(names), file
        for name, solid in zip(names, solids):
            parts[name] += mesh_faces(solid)
    for solid in solids_of("board"):
        for material, (p, n, t) in split_board(mesh_faces(solid), (0, 1.2), board_material):
            parts[f"pcb_{material}"].append((to_case(p), to_case(n, True), t))
    return parts


def tdisplay():
    parts = defaultdict(list)
    board, glass, shell = solids_of("t-display-s3")
    for material, face in split_board(mesh_faces(board), (-1.2, 0), display_material):
        parts[f"pcb_{material}"].append(face)
    parts["glass"], parts["shell"] = mesh_faces(glass), mesh_faces(shell)
    return {name: [(display_to_case(p), display_to_case(n, True), t) for p, n, t in faces] for name, faces in parts.items()}


def joined(parts):
    for name, faces in parts.items():
        shift = np.cumsum([0] + [len(f[0]) for f in faces])
        yield (name, np.concatenate([f[0] for f in faces]), np.concatenate([f[1] for f in faces]),
               np.concatenate([f[2] + k for f, k in zip(faces, shift)]))


def write(target, parts):
    blob, views, accessors, meshes, nodes = bytearray(), [], [], [], []

    def add(array, component, kind, buffer_target, **extra):
        stride = {"byteStride": array.shape[1] * array.itemsize} if buffer_target == 34962 else {}
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": array.nbytes, "target": buffer_target, **stride})
        blob.extend(array.tobytes())
        blob.extend(b"\0" * (-len(blob) % 4))
        accessors.append({"bufferView": len(views) - 1, "componentType": component, "type": kind,
                          "count": array.size if kind == "SCALAR" else len(array), **extra})
        return len(accessors) - 1

    for i, (name, p, n, t) in enumerate(joined(parts)):
        low, high = p.min(0), p.max(0)
        print(f"{name}: {len(t)} triangles, {low.round(1)} .. {high.round(1)}")
        p = p.astype("<f4")
        small = len(p) < 65536
        n4 = np.zeros((len(n), 4), "<i1")
        n4[:, :3] = np.round(n * 127)
        meshes.append({"primitives": [{
            "attributes": {
                "POSITION": add(p, 5126, "VEC3", 34962, min=p.min(0).tolist(), max=p.max(0).tolist()),
                "NORMAL": add(n4, 5120, "VEC3", 34962, normalized=True),
            },
            "indices": add(t.astype("<u2" if small else "<u4").reshape(-1), 5123 if small else 5125, "SCALAR", 34963),
        }]})
        nodes.append({"mesh": i, "name": name})

    doc = {
        "asset": {"version": "2.0", "generator": "tools/step_to_glb.py"},
        "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
        "scene": 0, "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": meshes,
        "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(blob)}],
    }
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(ROOT / "src/assets" / target, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(blob)))
        f.write(struct.pack("<II", len(text), 0x4E4F534A) + text)
        f.write(struct.pack("<II", len(blob), 0x004E4942) + blob)


if __name__ == "__main__":
    write("tembed.glb", tembed())
    write("tdisplay.glb", tdisplay())

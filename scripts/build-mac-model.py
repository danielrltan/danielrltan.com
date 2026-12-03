
import json, math, os, sys
import bpy, bmesh
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPEC = json.load(open(os.path.join(ROOT, "src/macintosh/macSpec.json")))
OUT = os.path.join(ROOT, "src/macintosh/mac.glb")
S = SPEC["scale"]
EDGE = SPEC["edges"]
N = EDGE["exponent"]
PROFILE = 2.0 ** (-2.0 / N)

def u(inches):
    return inches * S

def se_point(a, n):
    c, s = math.cos(a), math.sin(a)
    c = 0.0 if abs(c) < 1e-12 else c
    s = 0.0 if abs(s) < 1e-12 else s
    p = math.copysign(abs(c) ** (1.0 / (n - 1.0)), c)
    q = math.copysign(abs(s) ** (1.0 / (n - 1.0)), s)
    k = (abs(p) ** n + abs(q) ** n) ** (1.0 / n)
    return p / k, q / k

_SE_ANGLES = {}

def se_angles(n, segs, dense=20000):
    key = (n, segs)
    if key not in _SE_ANGLES:
        pts = [se_point(i / dense * math.pi / 2, n) for i in range(dense + 1)]
        m = [0.0]
        for i in range(dense):
            m.append(m[-1] + math.dist(pts[i], pts[i + 1]) + (math.pi / 2) / dense)
        out = []
        j = 0
        for k in range(segs + 1):
            target = m[-1] * k / segs
            while j < dense - 1 and m[j + 1] < target:
                j += 1
            f = min(1.0, max(0.0, (target - m[j]) / (m[j + 1] - m[j])))
            out.append((j + f) / dense * math.pi / 2)
        _SE_ANGLES[key] = out
    return _SE_ANGLES[key]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def material(name, srgb_hex, rough, metal=0.0, spec=0.5):
    """Base colour given as an sRGB hex (what you see); Blender/glTF store linear."""
    rgb = tuple(srgb_to_linear(int(srgb_hex[i:i + 2], 16) / 255) for i in (1, 3, 5))
    m = bpy.data.materials.new(name)
    if bpy.app.version < (5, 0, 0):
        m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = spec
    return m

MAT_BODY = material("MacBody", "#d6cdb6", 0.58)
MAT_BEZEL = material("MacBezel", "#e2dac6", 0.55)
MAT_SCREEN = material("MacScreen", "#15181c", 0.22, spec=0.8)
MAT_DARK = material("MacSlot", "#2a2724", 0.75)

def add_box(name, size, center, mat=None):
    """Axis-aligned box. Blender is Z-up; we model with FRONT = -Y so the glTF
    exporter's Z-up→Y-up conversion lands the front on +Z."""
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=center)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if mat:
        ob.data.materials.append(mat)
    return ob

def add_rounded_rect_prism(name, w, h, r, depth, center, axis="y", mat=None, segs=EDGE["cornerSegs"]):
    """A rounded-rectangle extruded along `axis` (used as a boolean cutter or
    the glass). Built in the XZ plane (front-facing) then extruded along Y."""
    verts = []
    cx, cy, cz = center
    hw, hh = w / 2, h / 2
    corners = [(hw - r, hh - r, 0), (-hw + r, hh - r, math.pi / 2),
               (-hw + r, -hh + r, math.pi), (hw - r, -hh + r, 3 * math.pi / 2)]
    for (ox, oz, a0) in corners:
        for al in se_angles(N, segs):
            p, q = se_point(a0 + al, N)
            verts.append(Vector((ox + r * p, 0.0, oz + r * q)))
    bm = bmesh.new()
    front = [bm.verts.new(v + Vector((0, -depth / 2, 0))) for v in verts]
    back = [bm.verts.new(v + Vector((0, depth / 2, 0))) for v in verts]
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    n = len(front)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([front[j], front[i], back[i], back[j]])
    bm.normal_update()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    ob.location = (cx, cy, cz)
    if mat:
        ob.data.materials.append(mat)
    return ob

def boolean(target, cutter, op="DIFFERENCE"):
    mod = target.modifiers.new(name=f"bool_{cutter.name}", type="BOOLEAN")
    mod.operation = op
    mod.object = cutter
    mod.solver = "EXACT"
    keep = len(target.data.materials)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier=mod.name)
    mats = target.data.materials
    while len(mats) > keep and mats[len(mats) - 1] is None:
        mats.pop(index=len(mats) - 1)
    bpy.data.objects.remove(cutter, do_unlink=True)

def bevel(ob, width, segs, angle, clamp):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.shade_smooth()
    mod = ob.modifiers.new("bevel", "BEVEL")
    mod.width = width
    mod.segments = segs
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle)
    mod.profile = PROFILE
    mod.harden_normals = True
    mod.use_clamp_overlap = clamp
    mod.miter_outer = "MITER_ARC"
    bpy.ops.object.modifier_apply(modifier=mod.name)

def weld(ob, dist):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.to_mesh(ob.data)
    bm.free()

def harden_flat(ob, dirs, tol=1e-5):
    me = ob.data
    cn = [c.vector.copy() for c in me.corner_normals]
    for p in me.polygons:
        if any(p.normal.dot(d) > 1.0 - tol for d in dirs):
            for li in p.loop_indices:
                cn[li] = p.normal.copy()
    me.normals_split_custom_set([tuple(v) for v in cn])

B = SPEC["body"]
W, H, D = u(B["w"]), u(B["h"]), u(B["d"])
bottom_z = SPEC["screenCenterLocal"][1] - u(SPEC["screenCenterFromBottom"])
body_center = (0.0, 0.0, bottom_z + H / 2)
front_y = -D / 2

body = add_box("MacBody", (W, D, H), body_center, MAT_BODY)

TC = SPEC["topChamfer"]
top_z = bottom_z + H
p0 = Vector((0, front_y + u(TC["fromFront"]), top_z))
p1 = Vector((0, D / 2, top_z - u(TC["drop"])))
ang = math.atan2(p1.z - p0.z, p1.y - p0.y)
slab_len = (p1 - p0).length * 2
cutter = add_box("cut_top", (W * 2, slab_len, u(3.0)), ((p0 + p1) / 2 + Vector((0, 0, u(1.5) * math.cos(ang))) ))
cutter.rotation_euler = (ang, 0, 0)
cutter.location = (p0 + p1) / 2 + Vector((0, -u(1.5) * math.sin(ang), u(1.5) * math.cos(ang)))
bpy.ops.object.transform_apply(rotation=True)
boolean(body, cutter)

BR = SPEC["baseRecess"]
OV = u(1.0)
boolean(body, add_box("cut_base", (W * 2, u(BR["depth"]) + OV, u(BR["height"]) + OV),
                      (0, D / 2 - u(BR["depth"]) / 2 + OV / 2, bottom_z + u(BR["height"]) / 2 - OV / 2)))

bevel(body, u(EDGE["outer"]), EDGE["outerSegs"], EDGE["outerAngle"], True)

BZ = SPEC["bezel"]
bezel_w, bezel_h = W - 2 * u(BZ["inset"]), H - 2 * u(BZ["inset"])
boolean(body, add_rounded_rect_prism("cut_bezel", bezel_w, bezel_h, u(BZ["r"]), u(BZ["depth"]) * 2,
                                     (0, front_y, bottom_z + H / 2)))
bezel_y = front_y + u(BZ["depth"])

G = SPEC["glass"]
screen_cz = SPEC["screenCenterLocal"][1]
boolean(body, add_rounded_rect_prism("cut_screen", u(G["w"]), u(G["h"]), u(G["r"]), u(G["recess"]) * 2,
                                     (0, bezel_y, screen_cz)))
glass_y = bezel_y + u(G["recess"])
glass = add_rounded_rect_prism("screen", u(G["w"]) - u(0.02), u(G["h"]) - u(0.02), u(G["r"]) - u(0.01),
                               u(0.12), (0, glass_y + u(0.06) - u(0.01), screen_cz), mat=MAT_SCREEN)

F = SPEC["floppy"]
slot_c = (u(F["x"]), bezel_y, bottom_z + u(F["y"]))
boolean(body, add_rounded_rect_prism("cut_floppy", u(F["w"]), u(F["h"]), u(F["r"]), u(F["depth"]) * 2, slot_c, segs=F["segs"]))
add_rounded_rect_prism("slotInner", u(F["w"]) - u(0.02), u(F["h"]) - u(0.02), u(F["r"]) - u(0.01), u(F["depth"]) - u(0.08),
                       (slot_c[0], bezel_y + u(0.08) + (u(F["depth"]) - u(0.08)) / 2, slot_c[2]), mat=MAT_DARK, segs=F["segs"])

weld(body, u(EDGE["weld"]))
bpy.context.view_layer.objects.active = body
body.data.materials.append(MAT_BEZEL)
bpy.ops.object.mode_set(mode="EDIT")
bm = bmesh.from_edit_mesh(body.data)
for f in bm.faces:
    c = f.calc_center_median()
    if c.y < front_y + u(BZ["depth"]) + u(G["recess"]) + 0.001 and f.normal.y < -math.sqrt(0.5):
        f.material_index = 1
bmesh.update_edit_mesh(body.data)
bpy.ops.object.mode_set(mode="OBJECT")

bevel(body, u(EDGE["rim"]), EDGE["rimSegs"], EDGE["rimAngle"], False)

for ob in (body, glass):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(30), keep_sharp_edges=True)

FLAT = [Vector(v) for v in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))]
FLAT.append(Vector((0.0, -math.sin(ang), math.cos(ang))))
for ob in (body, glass):
    harden_flat(ob, FLAT)

bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    export_apply=True,
    export_yup=True,
    export_normals=True,
    export_materials="EXPORT",
    export_texcoords=False,
    export_animations=False,
    export_skins=False,
    export_extras=False,
    use_selection=True,
)

print("MAC_MODEL body local: x±%.3f  y %.3f..%.3f  z %.3f..%.3f" % (W / 2, bottom_z, top_z, -D / 2, D / 2))
print("MAC_MODEL glass: w %.4f h %.4f center y %.3f z(front of glass) %.4f" % (u(G["w"]), u(G["h"]), screen_cz, -(glass_y - u(0.01))))
print("MAC_MODEL picture: w %.4f h %.4f" % (u(SPEC["picture"]["w"]), u(SPEC["picture"]["h"])))
print("MAC_MODEL wrote", OUT, os.path.getsize(OUT), "bytes")

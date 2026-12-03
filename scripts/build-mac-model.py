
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

def add_prism(name, outline, y0, y1, mat=None):
    bm = bmesh.new()
    front = [bm.verts.new(Vector((x, y0, z))) for (x, z) in outline]
    back = [bm.verts.new(Vector((x, y1, z))) for (x, z) in outline]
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
    if mat:
        ob.data.materials.append(mat)
    return ob

def add_loft(name, rings, mat=None):
    bm = bmesh.new()
    R = [[bm.verts.new(Vector((x, y, z))) for (x, z) in outline] for (y, outline) in rings]
    bm.faces.new(R[0])
    bm.faces.new(list(reversed(R[-1])))
    n = len(R[0])
    for a, b in zip(R[:-1], R[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new([a[j], a[i], b[i], b[j]])
    bm.normal_update()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    if mat:
        ob.data.materials.append(mat)
    return ob

def add_rounded_rect_prism(name, w, h, r, depth, center, mat=None, segs=EDGE["cornerSegs"]):
    cx, cy, cz = center
    hw, hh = w / 2, h / 2
    corners = [(hw - r, hh - r, 0), (-hw + r, hh - r, math.pi / 2),
               (-hw + r, -hh + r, math.pi), (hw - r, -hh + r, 3 * math.pi / 2)]
    outline = []
    for (ox, oz, a0) in corners:
        for al in se_angles(N, segs):
            p, q = se_point(a0 + al, N)
            outline.append((cx + ox + r * p, cz + oz + r * q))
    return add_prism(name, outline, cy - depth / 2, cy + depth / 2, mat)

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
bezel_y = front_y + u(BZ["depth"])
G = SPEC["glass"]
screen_cz = SPEC["screenCenterLocal"][1]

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

SR = SPEC["surround"]
NG = G["n"]
R_IN = G["r"]
R_OUT = R_IN + SR["band"]
CX, CY = G["w"] / 2 - R_IN, G["h"] / 2 - R_IN
SPH = G["sphereR"]
APEX = G["recess"]

def gd(x, y):
    return APEX + SPH - math.sqrt(SPH * SPH - x * x - y * y)

def to_bl(x, y, d):
    return Vector((u(x), front_y + u(d), screen_cz + u(y)))

def nrm2(v):
    m = math.hypot(v[0], v[1])
    return (v[0] / m, v[1] / m)

def ring_layout():
    out = []
    ang = se_angles(NG, G["cornerSegs"])
    nh, nv = G["edgeSegs"]
    cs = [(CX, CY), (-CX, CY), (-CX, -CY), (CX, -CY)]
    for k, (ox, oy) in enumerate(cs):
        for j, al in enumerate(ang):
            out.append(((ox, oy), se_point(k * math.pi / 2 + al, NG), f"c{k}:{j}"))
        nx, ny = cs[(k + 1) % 4]
        segs = nh if k % 2 == 0 else nv
        a = (k + 1) * math.pi / 2
        d = (round(math.cos(a)), round(math.sin(a)))
        for i in range(1, segs):
            f = i / segs
            out.append(((ox + (nx - ox) * f, oy + (ny - oy) * f), d, f"e{k}:{i}"))
    return out

def blend_curve(A, Bp, Vc, n, segs, uniform=False):
    O = (A[0] + Bp[0] - Vc[0], A[1] + Bp[1] - Vc[1])
    angs = [i / segs * math.pi / 2 for i in range(segs + 1)] if uniform else se_angles(n, segs)
    pts, tans = [], []
    for i, al in enumerate(angs):
        p, q = se_point(al, n)
        pts.append((O[0] + (A[0] - O[0]) * p + (Bp[0] - O[0]) * q, O[1] + (A[1] - O[1]) * p + (Bp[1] - O[1]) * q))
        if i == 0:
            tans.append(nrm2((Vc[0] - A[0], Vc[1] - A[1])))
        elif i == len(angs) - 1:
            tans.append(nrm2((Bp[0] - Vc[0], Bp[1] - Vc[1])))
        else:
            e = 1e-6
            pa, qa = se_point(al - e, n)
            pb, qb = se_point(al + e, n)
            dp, dq = pb - pa, qb - qa
            tans.append(nrm2(((A[0] - O[0]) * dp + (Bp[0] - O[0]) * dq, (A[1] - O[1]) * dp + (Bp[1] - O[1]) * dq)))
    return pts, tans

def section(center, dvec):
    ox, oy = center
    p, q = dvec
    m = math.hypot(p, q)
    e = (-p / m, -q / m)
    b = SR["band"] * m
    outer = (ox + R_OUT * p, oy + R_OUT * q)
    plan = lambda s: (outer[0] + s * e[0], outer[1] + s * e[1])
    gdu = lambda s: gd(*plan(s))
    gap, w1, wn = SR["gap"], SR["blend"], SR["nose"]
    V = (w1, 0.0)
    delta = 0.0
    for _ in range(5):
        Tu = b + delta
        T = (Tu, gdu(Tu) - gap)
        h = 1e-5
        g_out = (gdu(Tu - h) - gdu(Tu + h)) / (2 * h)
        v2 = nrm2((-1.0, g_out))
        dVT = nrm2((T[0] - V[0], T[1] - V[1]))
        A2 = (T[0] - wn * dVT[0], T[1] - wn * dVT[1])
        B2 = (T[0] + wn * v2[0], T[1] + wn * v2[1])
        dense, _ = blend_curve(A2, B2, T, SR["noseN"], 2000, uniform=True)
        delta += b - max(pt[0] for pt in dense)
    A1 = (0.0, 0.0)
    B1 = (V[0] + w1 * dVT[0], V[1] + w1 * dVT[1])
    P, TG, tag = [], [], []
    fp, ft = blend_curve(A1, B1, V, SR["blendN"], SR["blendSegs"])
    P += fp; TG += ft; tag += ["blend"] * len(fp)
    ns = SR["slopeSegs"]
    for i in range(1, ns):
        f = i / ns
        P.append((B1[0] + (A2[0] - B1[0]) * f, B1[1] + (A2[1] - B1[1]) * f)); TG.append(dVT); tag.append("slope")
    np_, nt = blend_curve(A2, B2, T, SR["noseN"], SR["noseSegs"])
    P += np_; TG += nt; tag += ["nose"] * len(np_)
    L = SR["underlap"] * math.hypot(1.0, g_out)
    Ue = (T[0] + L * v2[0], T[1] + L * v2[1])
    P.append(Ue); TG.append(v2); tag.append("under")
    P.append(Ue); TG.append((0.0, 1.0)); tag.append("wall")
    P.append((Ue[0], Ue[1] + gap + SR["pocket"])); TG.append((0.0, 1.0)); tag.append("wall")
    skirt_u = [b, b - 0.5 * (b - (Tu - SR["underlap"])), Tu - SR["underlap"] - SR["pocket"]]
    info = dict(b=b, e=e, outer=outer, V=V, T=T, A1=A1, B1=B1, A2=A2, B2=B2, Ue=Ue, delta=delta,
                slope_deg=math.degrees(math.atan2(dVT[1], dVT[0])), lip_depth=T[1], glass_edge_depth=gdu(b),
                underside_deg=math.degrees(math.atan2(v2[1], -v2[0])))
    return P, TG, tag, plan, e, skirt_u, info

def grid_object(name, rows, nrows, mat, skip=(), center=None, center_n=None):
    bm = bmesh.new()
    V = [[bm.verts.new(p) for p in row] for row in rows]
    cols = len(rows[0])
    for k in range(len(rows) - 1):
        if k in skip:
            continue
        for t in range(cols):
            t2 = (t + 1) % cols
            bm.faces.new([V[k][t], V[k][t2], V[k + 1][t2], V[k + 1][t]])
    cv = None
    if center is not None:
        cv = bm.verts.new(center)
        last = V[-1]
        for t in range(cols):
            bm.faces.new([last[t], last[(t + 1) % cols], cv])
    bm.normal_update()
    bm.verts.index_update()
    flat_n = [n for row in nrows for n in row] + ([center_n] if center is not None else [])
    bm.faces.ensure_lookup_table()
    f0 = bm.faces[0]
    ref = sum((flat_n[v.index] for v in f0.verts), Vector())
    if f0.normal.dot(ref) < 0:
        bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
    for f in bm.faces:
        f.smooth = True
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.normals_split_custom_set_from_vertices([tuple(n) for n in flat_n])
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    ob.data.materials.append(mat)
    return ob

layout = ring_layout()
NT = len(layout)
secs = [section(c, d) for (c, d, _) in layout]
K = len(secs[0][0])
bezel_rows = []
bezel_tans = []
for k in range(K):
    bezel_rows.append([to_bl(*secs[t][3](secs[t][0][k][0]), secs[t][0][k][1]) for t in range(NT)])
bezel_norms = []
for k in range(K):
    row = []
    for t in range(NT):
        P, TG, tag, plan, e, _, _ = secs[t]
        tu, tz = TG[k]
        dk = Vector((e[0] * tu, tz, e[1] * tu))
        dt = bezel_rows[k][(t + 1) % NT] - bezel_rows[k][(t - 1) % NT]
        n = dt.cross(dk).normalized()
        row.append(n)
    bezel_norms.append(row)
if bezel_norms[0][0].y > 0:
    bezel_norms = [[-n for n in row] for row in bezel_norms]
wall_k = secs[0][2].index("wall")
crt_bezel = grid_object("crtBezel", bezel_rows, bezel_norms, MAT_BEZEL, skip=(wall_k - 1,))

def sphere_n(x, y):
    d = gd(x, y)
    return Vector((x, d - APEX - SPH, y)).normalized()

inner_pts = [(c[0] + R_IN * d[0], c[1] + R_IN * d[1]) for (c, d, _) in layout]
glass_rows, glass_norms = [], []
for s in G["rings"]:
    if s <= 0:
        continue
    glass_rows.append([to_bl(s * x, s * y, gd(s * x, s * y)) for (x, y) in inner_pts])
    glass_norms.append([sphere_n(s * x, s * y) for (x, y) in inner_pts])
glass = grid_object("screen", glass_rows, glass_norms, MAT_SCREEN, center=to_bl(0, 0, APEX), center_n=Vector((0, -1, 0)))

skirt_rows, skirt_norms = [], []
for j in range(3):
    row, nrow = [], []
    for t in range(NT):
        x, y = secs[t][3](secs[t][5][j])
        row.append(to_bl(x, y, gd(x, y)))
        nrow.append(sphere_n(x, y))
    skirt_rows.append(row)
    skirt_norms.append(nrow)
skirt = grid_object("crtSkirt", skirt_rows, skirt_norms, MAT_SCREEN)

def hole_outline(grow):
    return [(u(c[0] + (R_OUT + grow) * d[0]), screen_cz + u(c[1] + (R_OUT + grow) * d[1])) for (c, d, _) in layout]
hole = add_loft("cut_crt", [(front_y - u(0.5), hole_outline(0.0)), (front_y, hole_outline(0.0)),
                            (front_y + u(SR["holeDepth"]), hole_outline(SR["holeDepth"] * SR["undercut"]))])
boolean(body, hole)

def in_hole(co):
    d = (co.y - front_y) / S
    if d < -1e-3 or d > SR["holeDepth"] + 1e-3:
        return False
    R = R_OUT + max(d, 0.0) * SR["undercut"] + 0.01
    dx = max(0.0, abs(co.x / S) - CX)
    dy = max(0.0, abs((co.z - screen_cz) / S) - CY)
    return (dx / R) ** NG + (dy / R) ** NG <= 1.0

bm = bmesh.new()
bm.from_mesh(body.data)
walls = [f for f in bm.faces if f.material_index == 0 and all(in_hole(v.co) for v in f.verts)]
bmesh.ops.delete(bm, geom=walls, context="FACES")
bm.to_mesh(body.data)
bm.free()
print("MAC_MODEL removed hole wall faces", len(walls))

bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(30), keep_sharp_edges=True)

FLAT = [Vector(v) for v in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))]
FLAT.append(Vector((0.0, -math.sin(ang), math.cos(ang))))
harden_flat(body, FLAT)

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

def pick(tag):
    return next(i for i, l in enumerate(layout) if l[2] == tag)

probe = {"side_mid": pick(f"e3:{G['edgeSegs'][1] // 2}"), "top_mid": pick(f"e0:{G['edgeSegs'][0] // 2}"), "corner_mid": pick(f"c0:{G['cornerSegs'] // 2}")}
lip = [secs[t][6]["lip_depth"] for t in range(NT)]
slope = [secs[t][6]["slope_deg"] for t in range(NT)]

apex_z = -(front_y + u(APEX))
print("MAC_MODEL body local: x±%.3f  y %.3f..%.3f  z %.3f..%.3f" % (W / 2, bottom_z, top_z, -D / 2, D / 2))
print("MAC_MODEL glass: w %.4f h %.4f center y %.3f apex z %.4f (front z %.4f)" % (u(G["w"]), u(G["h"]), screen_cz, apex_z, D / 2))
print("MAC_MODEL lip depth in %.3f..%.3f  slope deg %.1f..%.1f  ring %d x profile %d" % (min(lip), max(lip), min(slope), max(slope), NT, K))
for name, t in probe.items():
    i = secs[t][6]
    print("MAC_MODEL probe %s band %.3f lip %.3f glass edge %.3f slope %.1f underside %.1f delta %.4f" % (name, i["b"], i["lip_depth"], i["glass_edge_depth"], i["slope_deg"], i["underside_deg"], i["delta"]))
print("MAC_MODEL picture: w %.4f h %.4f" % (u(SPEC["picture"]["w"]), u(SPEC["picture"]["h"])))
print("MAC_MODEL wrote", OUT, os.path.getsize(OUT), "bytes")

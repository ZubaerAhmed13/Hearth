# Small kit for the pictures of the games: every model is made here from shapes, nothing comes from anywhere else.
import bpy, math, os, sys
from mathutils import Vector
OUT = "/home/claude/art/out" if not os.environ.get("DRAFT") else "/tmp/draft"; os.makedirs(OUT, exist_ok=True)
def fresh(w=256, h=256, samples=72, exposure=0.0, look="None", view="AgX"):
    if os.environ.get("DRAFT"): w, h, samples = w // 2, h // 2, 14
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene
    s.render.engine = "CYCLES"; c = s.cycles; c.device = "CPU"; c.samples = samples; c.use_denoising = True; c.use_adaptive_sampling = True; c.adaptive_threshold = .02; c.max_bounces = 6; c.caustics_reflective = False; c.caustics_refractive = False
    s.render.film_transparent = True; s.render.resolution_x = w; s.render.resolution_y = h; s.render.resolution_percentage = 100; s.render.image_settings.file_format = "PNG"; s.render.image_settings.color_mode = "RGBA"
    s.view_settings.view_transform = view; s.view_settings.exposure = exposure
    try: s.view_settings.look = look
    except Exception as e: print(e)
    w_ = bpy.data.worlds.new("w"); s.world = w_; w_.use_nodes = True; n = w_.node_tree; bg = n.nodes["Background"]
    g = n.nodes.new("ShaderNodeTexGradient"); m = n.nodes.new("ShaderNodeMapping"); t = n.nodes.new("ShaderNodeTexCoord"); r = n.nodes.new("ShaderNodeValToRGB")
    m.inputs["Rotation"].default_value = (0, math.radians(90), 0); n.links.new(t.outputs["Generated"], m.inputs[0]); n.links.new(m.outputs[0], g.inputs[0]); n.links.new(g.outputs[0], r.inputs[0]); n.links.new(r.outputs[0], bg.inputs[0])
    r.color_ramp.elements[0].color = (.75, .82, 1, 1); r.color_ramp.elements[1].color = (.12, .10, .10, 1); bg.inputs[1].default_value = .55
    return s
def lights(k=1.0, key=(-3, -4, 6), size=3.0, rim=True):
    def area(loc, p, sz, col=(1, 1, 1)):
        l = bpy.data.lights.new("a", "AREA"); l.energy = p * k; l.size = sz; l.color = col; o = bpy.data.objects.new("a", l); o.location = loc; bpy.context.collection.objects.link(o); o.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); return o
    area(key, 520, size, (1, .96, .9)); area((4, -3, 4), 130, 4, (.85, .92, 1))
    if rim: area((1, 5, 4), 260, 3, (1, .95, .88))
def cam(loc, to=(0, 0, 0), ortho=None, lens=50):
    c = bpy.data.cameras.new("c"); o = bpy.data.objects.new("c", c); bpy.context.collection.objects.link(o); o.location = loc; d = Vector(to) - Vector(loc); o.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    if abs(d.x) < 1e-6 and abs(d.y) < 1e-6: o.rotation_euler = (0, 0, 0)
    if ortho: c.type = "ORTHO"; c.ortho_scale = ortho
    else: c.lens = lens
    bpy.context.scene.camera = o; return o
def hexc(h): h = h.lstrip("#"); f = lambda v: (v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4); return tuple(f(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)) + (1,)
def mat(col, rough=.35, metal=0, coat=0, sub=0, trans=0, ior=1.45, emit=0, bump=0, bscale=40, name="m"):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; I = b.inputs
    I["Base Color"].default_value = hexc(col) if isinstance(col, str) else col; I["Roughness"].default_value = rough; I["Metallic"].default_value = metal; I["Coat Weight"].default_value = coat; I["Coat Roughness"].default_value = .08; I["Subsurface Weight"].default_value = sub; I["Transmission Weight"].default_value = trans; I["IOR"].default_value = ior
    if sub: I["Subsurface Radius"].default_value = (.3, .2, .12); I["Subsurface Scale"].default_value = .25
    if emit: I["Emission Color"].default_value = I["Base Color"].default_value; I["Emission Strength"].default_value = emit
    if bump:
        t = m.node_tree; n = t.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = bscale; u = t.nodes.new("ShaderNodeBump"); u.inputs["Strength"].default_value = bump; u.inputs["Distance"].default_value = .02; t.links.new(n.outputs[0], u.inputs["Height"]); t.links.new(u.outputs[0], I["Normal"])
    return m
def wood(light, dark, scale=6, stretch=(1, 12, 1), rough=.32, coat=.5, rings=.0, seed=0, axis=None, grainbump=.06):
    """Grain that runs along x by default."""
    m = bpy.data.materials.new("wood"); m.use_nodes = True; t = m.node_tree; b = t.nodes["Principled BSDF"]; L = t.links.new
    co = t.nodes.new("ShaderNodeTexCoord"); mp = t.nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = stretch; mp.inputs["Location"].default_value = (seed * 3.7, seed * 1.3, seed * 2.1); L(co.outputs["Object"], mp.inputs[0])
    if axis: mp.inputs["Rotation"].default_value = axis
    a = t.nodes.new("ShaderNodeTexNoise"); a.inputs["Scale"].default_value = scale; a.inputs["Detail"].default_value = 7; a.inputs["Roughness"].default_value = .62; a.inputs["Distortion"].default_value = .6; L(mp.outputs[0], a.inputs["Vector"])
    f = t.nodes.new("ShaderNodeTexNoise"); f.inputs["Scale"].default_value = scale * 5; f.inputs["Detail"].default_value = 4; L(mp.outputs[0], f.inputs["Vector"])
    mx = t.nodes.new("ShaderNodeMath"); mx.operation = "MULTIPLY_ADD"; mx.inputs[1].default_value = .28; L(f.outputs[0], mx.inputs[0]); ad = t.nodes.new("ShaderNodeMath"); ad.operation = "MULTIPLY"; ad.inputs[1].default_value = .8; L(a.outputs[0], ad.inputs[0]); L(ad.outputs[0], mx.inputs[2])
    r = t.nodes.new("ShaderNodeValToRGB"); r.color_ramp.elements[0].position = .36; r.color_ramp.elements[1].position = .68; r.color_ramp.elements[0].color = hexc(dark); r.color_ramp.elements[1].color = hexc(light); L(mx.outputs[0], r.inputs[0]); L(r.outputs[0], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough; b.inputs["Coat Weight"].default_value = coat; b.inputs["Coat Roughness"].default_value = .12
    u = t.nodes.new("ShaderNodeBump"); u.inputs["Strength"].default_value = grainbump; u.inputs["Distance"].default_value = .01; L(mx.outputs[0], u.inputs["Height"]); L(u.outputs[0], b.inputs["Normal"]); return m
def mesh(verts, faces, m=None, smooth=False, name="o"):
    d = bpy.data.meshes.new(name); d.from_pydata(verts, [], faces); d.validate(); d.update(); o = bpy.data.objects.new(name, d); bpy.context.collection.objects.link(o)
    if m: d.materials.append(m)
    if smooth: d.shade_smooth()
    return o
def spline(pts, n=10):
    """Catmull-Rom through points; a point given twice stays a corner."""
    out = []; P = pts
    for i in range(len(P) - 1):
        p1, p2 = P[i], P[i + 1]
        if p1 == p2: continue
        p0 = P[i - 1] if i and P[i - 1] != p1 else (p1 if i == 0 or P[i - 1] == p1 else P[i - 1]); p3 = P[i + 2] if i + 2 < len(P) and P[i + 2] != p2 else p2
        for k in range(n):
            t = k / n; out.append(tuple(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3) for a, b, c, d in zip(p0, p1, p2, p3)))
    out.append(P[-1]); return out
def lathe(prof, m, seg=96, n=8, smooth=True, x=0, y=0, z=0):
    """Turns a profile of (radius, height) around the upright axis."""
    p = spline(prof, n); p = [(max(r, 0), h) for r, h in p]; V = []; F = []; N = len(p)
    for r, h in p:
        for k in range(seg): a = 2 * math.pi * k / seg; V.append((r * math.cos(a), r * math.sin(a), h))
    for i in range(N - 1):
        for k in range(seg): a, b = i * seg + k, i * seg + (k + 1) % seg; F.append((a, b, b + seg, a + seg))
    F.append(tuple(range(seg))[::-1]); F.append(tuple((N - 1) * seg + k for k in range(seg)))
    o = mesh(V, F, m, False); o.location = (x, y, z); bpy.context.view_layer.objects.active = o; o.select_set(True)
    md = o.modifiers.new("w", "WELD"); md.merge_threshold = 1e-5
    if smooth: o.data.shade_smooth(); auto(o, 38)
    return o
def auto(o, deg=35):
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
    try: bpy.ops.object.shade_auto_smooth(angle=math.radians(deg))
    except Exception:
        try: bpy.ops.object.shade_smooth_by_angle(angle=math.radians(deg))
        except Exception as e: print("auto", e)
def bevel(o, w=.03, seg=4, smooth=True):
    b = o.modifiers.new("b", "BEVEL"); b.width = w; b.segments = seg; b.limit_method = "ANGLE"; b.angle_limit = math.radians(35)
    if smooth: auto(o, 40)
    return o
def box(x, y, z, sx, sy, sz, m, r=.03):
    V = [(a * sx / 2, b * sy / 2, c * sz / 2) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)]; F = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    o = mesh(V, F, m); o.location = (x, y, z)
    if r: bevel(o, r)
    return o
def ball(x, y, z, r, m, sc=(1, 1, 1), seg=48):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=r, location=(x, y, z)); o = bpy.context.object; o.scale = sc; o.data.materials.append(m); o.data.shade_smooth(); return o
def cyl(x, y, z, r, h, m, r2=None, bev=.0, seg=64):
    bpy.ops.mesh.primitive_cone_add(vertices=seg, radius1=r, radius2=r if r2 is None else r2, depth=h, location=(x, y, z)); o = bpy.context.object; o.data.materials.append(m)
    if bev: bevel(o, bev)
    else: auto(o, 40)
    return o
def torus(x, y, z, R, r, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=96, minor_segments=24, location=(x, y, z), rotation=rot); o = bpy.context.object; o.data.materials.append(m); o.data.shade_smooth(); return o
def plate(pts, h, m, bev=.03, z=0, holes=()):
    """A flat shape with thickness, from an outline in the x/y plane."""
    c = bpy.data.curves.new("p", "CURVE"); c.dimensions = "2D"; c.fill_mode = "BOTH"; c.extrude = max(h / 2 - bev, 0); c.bevel_depth = bev; c.bevel_resolution = 4; c.resolution_u = 12
    for q in (pts, *holes): s = c.splines.new("POLY"); s.points.add(len(q) - 1); [setattr(s.points[i], "co", (a[0], a[1], 0, 1)) for i, a in enumerate(q)]; s.use_cyclic_u = True
    o = bpy.data.objects.new("p", c); bpy.context.collection.objects.link(o); c.materials.append(m); o.location = (0, 0, z + h / 2); return o
def tube(pts, r, m, taper=None, res=12):
    c = bpy.data.curves.new("t", "CURVE"); c.dimensions = "3D"; c.bevel_depth = r; c.bevel_resolution = 8; c.use_fill_caps = True; s = c.splines.new("NURBS"); s.points.add(len(pts) - 1); s.use_endpoint_u = True; s.order_u = 4; c.resolution_u = res
    for i, p in enumerate(pts): s.points[i].co = (*p, 1); s.points[i].radius = taper[i] if taper else 1
    o = bpy.data.objects.new("t", c); bpy.context.collection.objects.link(o); c.materials.append(m); return o
def text(t, sz, m, x=0, y=0, z=0, h=.01, font=None, bev=0):
    c = bpy.data.curves.new("x", "FONT"); c.body = t; c.size = sz; c.align_x = "CENTER"; c.align_y = "CENTER"; c.extrude = h; c.bevel_depth = bev
    if font: c.font = bpy.data.fonts.load(font)
    o = bpy.data.objects.new("x", c); bpy.context.collection.objects.link(o); o.location = (x, y, z); c.materials.append(m); return o
def group(objs, loc=(0, 0, 0), rot=(0, 0, 0), sc=1):
    e = bpy.data.objects.new("e", None); bpy.context.collection.objects.link(e)
    for o in objs:
        if o.parent is None: o.parent = e
    e.location = loc; e.rotation_euler = rot; e.scale = (sc,) * 3; return e
def catcher(z=0, size=30):
    o = mesh([(-size, -size, z), (size, -size, z), (size, size, z), (-size, size, z)], [(0, 1, 2, 3)], mat("#ffffff", .9)); o.is_shadow_catcher = True; return o
def shoot(name): bpy.context.scene.render.filepath = f"{OUT}/{name}.png"; bpy.ops.render.render(write_still=True); return f"{OUT}/{name}.png"
def save(name, w=None, q=86, crop=None):
    from PIL import Image
    i = Image.open(f"{OUT}/{name}.png").convert("RGBA")
    if crop: i = i.crop(crop)
    if w: i = i.resize((w, round(i.height * w / i.width)), Image.LANCZOS)
    d = "/home/claude/hearth/src/games/art"; os.makedirs(d, exist_ok=True); i.save(f"{d}/{name}.webp", quality=q, method=6); return os.path.getsize(f"{d}/{name}.webp")

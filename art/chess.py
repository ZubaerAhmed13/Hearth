import sys; sys.path.insert(0, "/home/claude/art"); from kit import *
def base(r): # foot, ring and the curve up to the stem
    return [(0, 0), (0, 0), (r, 0), (r, 0), (r * 1.0, .07), (r * .985, .10), (r * .90, .125), (r * .90, .125), (r * .93, .16), (r * .88, .205), (r * .76, .23), (r * .76, .23)]
def collar(r, z, t=.035): return [(r * .72, z), (r * .72, z), (r, z + t * .5), (r * 1.02, z + t), (r, z + t * 1.5), (r * .72, z + t * 2), (r * .72, z + t * 2)]
def pawn(m, d): lathe(base(.37) + [(.21, .30), (.13, .44), (.115, .54), (.115, .54)] + collar(.215, .55) + [(.11, .63), (.11, .63)], m); ball(0, 0, .775, .185, m)
def rook(m, d):
    lathe(base(.42) + [(.27, .30), (.215, .44), (.205, .60), (.23, .70), (.23, .70), (.31, .735), (.325, .77), (.325, .77), (.325, .99), (.325, .99), (.235, .99), (.235, .99), (.235, .90), (.235, .90), (0, .90)], m)
    for k in range(6): # the gaps of the battlements
        a = math.pi / 6 + k * math.pi / 3; c = box(math.cos(a) * .3, math.sin(a) * .3, .985, .16, .115, .17, m, 0); c.rotation_euler = (0, 0, a); c.hide_render = True; o = bpy.data.objects[[x.name for x in bpy.data.objects if x.type == "MESH" and len(x.data.vertices) > 2000][-1]]; b = o.modifiers.new("x", "BOOLEAN"); b.object = c; b.operation = "DIFFERENCE"; b.solver = "EXACT"
def bishop(m, d):
    o = lathe(base(.41) + [(.23, .31), (.14, .48), (.115, .66), (.115, .66)] + collar(.22, .67) + [(.125, .75), (.125, .75), (.19, .82), (.205, .90), (.165, 1.02), (.085, 1.13), (.05, 1.165), (.05, 1.165), (.03, 1.17)], m); ball(0, 0, 1.205, .058, m)
    c = box(.13, -.02, 1.03, .30, .8, .035, m, 0); c.rotation_euler = (0, math.radians(-52), 0); c.hide_render = True; b = o.modifiers.new("x", "BOOLEAN"); b.object = c; b.operation = "DIFFERENCE"; b.solver = "EXACT"
def queen(m, d):
    lathe(base(.45) + [(.27, .32), (.16, .52), (.13, .76), (.13, .76)] + collar(.25, .78) + [(.14, .87), (.14, .87), (.155, .98), (.215, 1.12), (.285, 1.23), (.285, 1.23), (.25, 1.235), (.20, 1.20), (.12, 1.215), (.07, 1.25), (0, 1.26)], m)
    for k in range(9): a = k * 2 * math.pi / 9 + .17; ball(math.cos(a) * .262, math.sin(a) * .262, 1.255, .047, m, seg=24)
    ball(0, 0, 1.305, .07, m)
def king(m, d):
    lathe(base(.46) + [(.28, .33), (.17, .54), (.14, .80), (.14, .80)] + collar(.265, .82) + [(.15, .91), (.15, .91), (.17, 1.0), (.235, 1.14), (.28, 1.22), (.28, 1.22), (.27, 1.25), (.18, 1.30), (.07, 1.325), (.06, 1.36), (0, 1.36)], m)
    plate([(-.035, 0), (.035, 0), (.028, .085), (.10, .075), (.10, .145), (.028, .135), (.035, .22), (-.035, .22), (-.028, .135), (-.10, .145), (-.10, .075), (-.028, .085)], .06, m, .014).rotation_euler = (math.radians(90), 0, 0)
    o = [x for x in bpy.data.objects if x.type == "CURVE"][-1]; o.location = (0, .03, 1.335)
def knight(m, d):
    lathe(base(.43) + [(.31, .25), (.29, .30), (.29, .30), (.0, .30)], m)
    # the head from the side, looking left
    P = [(.255, .20), (.305, .36), (.325, .54), (.315, .72), (.27, .89), (.19, 1.02), (.10, 1.10), (.03, 1.13), (-.045, 1.115), (-.11, 1.06), (-.165, .97), (-.235, .87), (-.325, .765), (-.375, .69), (-.37, .62), (-.315, .575), (-.25, .585), (-.20, .625), (-.12, .655), (-.045, .645), (-.075, .565), (-.155, .47), (-.215, .36), (-.235, .20), (-.235, .20)]
    q = spline(P, 8); c = bpy.data.curves.new("h", "CURVE"); c.dimensions = "2D"; c.fill_mode = "BOTH"; c.extrude = .05; c.bevel_depth = .09; c.bevel_resolution = 7; s = c.splines.new("POLY"); s.points.add(len(q) - 1)
    cx = sum(a for a, b in q) / len(q)
    for i, (a, b) in enumerate(q): s.points[i].co = (a, b, 0, 1)
    s.use_cyclic_u = True; o = bpy.data.objects.new("h", c); bpy.context.collection.objects.link(o); c.materials.append(m); c.offset = -.05; o.rotation_euler = (math.radians(90), 0, 0)
    for sgn in (-1, 1): # ear, cheek, eye, nostril
        e = cyl(.0, sgn * .065, 1.165, .05, .17, m, .008, seg=24); e.rotation_euler = (sgn * -.12, -.18, 0); ball(-.05, sgn * .07, .81, .165, m, (1, .5, 1.0)); ball(-.135, sgn * .142, .925, .03, d, seg=16); ball(-.325, sgn * .125, .70, .02, d, seg=12)
        t = tube([(-.20, sgn * .13, .985), (-.14, sgn * .155, .985), (-.08, sgn * .15, .95)], .016, m)
    for k in range(8): # mane
        t = k / 7; i0 = 2 + t * 4.6; a = int(i0); f = i0 - a; x = P[a][0] * (1 - f) + P[a + 1][0] * f; z = P[a][1] * (1 - f) + P[a + 1][1] * f; b = ball(x - .025, 0, z - .01, .078, m, (1.0, 1.28, .62), 24); b.rotation_euler = (0, -math.radians(5 + 62 * t), 0)
    group([x for x in bpy.data.objects if x.parent is None and x.type in ("MESH", "CURVE")], rot=(0, 0, math.radians(24)))
SETS = {"w": ("#f0cf94", "#3a2410"), "k": ("#3b2a24", "#d9b36a")}
def one(kind, side, px=288, n=64):
    s = fresh(px, px, n, -.35 if side == "w" else .15, "AgX - Medium High Contrast"); bpy.context.scene.world.node_tree.nodes["Background"].inputs[1].default_value = .5 if side == "w" else .22; col, eye = SETS[side]
    m = mat(col, .26, coat=.7, sub=.12 if side == "w" else 0) if side == "w" else wood("#33221c", "#0f0a09", 5, (1.5, 1.5, .5), .22, .8); e = mat(eye, .3)
    {"p": pawn, "r": rook, "n": knight, "b": bishop, "q": queen, "k": king}[kind](m, e); lights(1.0 if side == "w" else .9, (-2.2, -2.6, 7), 2.4, rim=side == "w"); catcher(0, 6)
    el = math.radians(30); D = 8; cam((0, -D * math.cos(el), D * math.sin(el) + .655), (0, 0, .655), 1.76); return shoot(f"ch_{side}{kind}")
if __name__ == "__main__":
    for a in sys.argv[1:] or [s + k for s in "wk" for k in "prnbqk"]: one(a[1], a[0])

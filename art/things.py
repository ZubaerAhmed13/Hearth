import sys; sys.path.insert(0, "/home/claude/art"); from kit import *; from boards import star, circle, rrect; import random
def scene(px=256, el=22, size=2.2, z=.9, n=72, exp=-.1, world=.55, key=(-3, -4, 5), k=1.1, h=None, shadow=False):
    s = fresh(px, h or px, n, exp, "AgX - Medium High Contrast"); s.world.node_tree.nodes["Background"].inputs[1].default_value = world; lights(k, key, 2.4)
    if shadow: catcher(0, 12)
    a = math.radians(el); cam((0, -12 * math.cos(a), 12 * math.sin(a) + z), (0, 0, z), size); return s
GOLD = lambda: mat("#ffbe2e", .22, metal=.85)
def up(pts, h, m, bev=.05): # a flat shape that stands upright, facing us
    o = plate(pts, h, m, bev); o.rotation_euler = (math.radians(90), 0, 0); o.location = (0, 0, 0); return o
def svg(d, s=.09, cx=12, cy=24): # reads the simple outlines that the old cards used
    import re; t = re.findall(r"[MLCcQqAaHhVvZzml]|-?\d*\.?\d+", d); i = 0; P = []; x = y = 0; c = ""
    def n(): nonlocal i; i += 1; return float(t[i - 1])
    while i < len(t):
        if re.match(r"[A-Za-z]", t[i]): c = t[i]; i += 1
        if c in "Zz": continue
        r = c.islower(); ox, oy = (x, y) if r else (0, 0)
        if c in "MmLl": x, y = ox + n(), oy + n(); P.append((x, y))
        elif c in "Cc": a = [(ox + n(), oy + n()) for _ in range(3)]; p0 = (x, y); [P.append(tuple((1 - u) ** 3 * p0[k] + 3 * (1 - u) ** 2 * u * a[0][k] + 3 * (1 - u) * u * u * a[1][k] + u ** 3 * a[2][k] for k in (0, 1))) for u in [j / 12 for j in range(1, 13)]]; x, y = a[2]
    return [((px - cx) * s, (cy - py) * s) for px, py in P]
def fire():
    scene(size=2.6, z=1.10, exp=.0, world=.4); a = mat("#ff3b12", .2, coat=1, emit=.18); b = mat("#ff8a10", .2, coat=1, emit=.35); c = mat("#ffdd55", .25, coat=.5, emit=.7)
    out = spline([(0, .06), (.48, .16), (.74, .55), (.66, .98), (.42, 1.28), (.30, 1.62), (.22, 2.02), (.22, 2.02), (-.12, 1.72), (-.28, 1.38), (-.30, 1.12), (-.46, 1.30), (-.50, 1.46), (-.50, 1.46), (-.74, 1.02), (-.74, .55), (-.48, .16), (0, .06)], 8)
    f = lambda s, dy: [(x * s, (y - .06) * s + dy) for x, y in out]; up(f(1, .06), .5, a, .2); o = up(f(.62, .10), .3, b, .12); o.location = (.03, -.28, 0); o = up([(-x, y) for x, y in f(.34, .14)][::-1], .2, c, .08); o.location = (.02, -.45, 0); return shoot("el0")
def water():
    scene(size=2.3, z=1.05, exp=.1, world=.8); m = mat("#1a86e8", .06, coat=1, trans=.25, ior=1.33); lathe([(0, .06), (.35, .10), (.66, .38), (.70, .72), (.55, 1.12), (.30, 1.55), (.10, 1.92), (.0, 2.06)], m, 96, 10); w = mat("#ffffff", .1, emit=.7); o = ball(-.30, -.56, .95, .13, w, (.5, .3, 1.5)); o.rotation_euler = (0, .42, 0); ball(-.38, -.54, .58, .06, w, (.8, .4, 1)); return shoot("el1")
def leaf():
    scene(size=2.3, z=1.05, exp=0); m = mat("#26b35a", .28, coat=.8); d = mat("#0f7a38", .35, coat=.4); V = []; F = []; N = 28; M = 14
    for i in range(N + 1):
        t = i / N; w = .62 * math.sin(math.pi * t ** .82) ** .8 if 0 < t < 1 else 0
        for j in range(-M, M + 1): u = j / M; V.append((u * w, -.16 * (1 - abs(u)) * -1 - .22 * math.sin(t * 2.6) + .05 * math.sin(t * 34 + abs(u) * 5) * abs(u), t * 1.95))
    for i in range(N):
        for j in range(2 * M): a = i * (2 * M + 1) + j; F.append((a, a + 1, a + 2 * M + 2, a + 2 * M + 1))
    o = mesh(V, F, m, True); s = o.modifiers.new("s", "SOLIDIFY"); s.thickness = .05; t = tube([(0, -.02 - .22 * math.sin(u * 2.6) - .06 + .16, u * 1.95) for u in (-.12, 0, .25, .5, .75, .97)], .05, d, [1.3, 1.2, 1, .8, .5, .15]); veins = [tube([(0, -.22 * math.sin(u * 2.6) + .08, u * 1.95), (q * .25, -.22 * math.sin((u + .07) * 2.6) + .04, (u + .08) * 1.95), (q * .46, -.22 * math.sin((u + .15) * 2.6) - .015, (u + .17) * 1.95)], .022, d, [1, .8, .3]) for u in (.14, .28, .42, .56) for q in (-1, 1)]
    group([x for x in bpy.data.objects if x.type in ("MESH", "CURVE") and not x.is_shadow_catcher], (-.30, 0, .18), (0, math.radians(20), 0)); return shoot("el2")
def rock():
    scene(size=2.3, z=1.0, exp=.05); m = mat("#b98e63", .5, coat=.25, bump=.5, bscale=9); d = mat("#8b6544", .55, coat=.2, bump=.5, bscale=9); random.seed(5)
    def chunk(x, y, r, h, m, tilt=0, s=6):
        V = []; 
        for z, q in ((0, 1.0), (h * .62, .92), (h, .30)): V += [(math.cos(2 * math.pi * k / s + .3) * r * q * random.uniform(.86, 1.1), math.sin(2 * math.pi * k / s + .3) * r * q * random.uniform(.86, 1.1), z + (random.uniform(-.1, .1) * h if z else 0)) for k in range(s)]
        F = [tuple(range(s))[::-1], tuple(range(2 * s, 3 * s))] + [(a * s + k, a * s + (k + 1) % s, (a + 1) * s + (k + 1) % s, (a + 1) * s + k) for a in (0, 1) for k in range(s)]; o = mesh(V, F, m); o.location = (x, y, 0); o.rotation_euler = (0, tilt, 0); b = o.modifiers.new("b", "BEVEL"); b.width = .035; b.segments = 3; return o
    chunk(0, .1, .52, 1.9, m, .03); chunk(-.55, -.02, .36, 1.15, d, -.22); chunk(.56, -.05, .38, 1.32, d, .24, 5); chunk(.16, -.45, .28, .62, m, .1, 5); return shoot("el3")
EC = ["#ff5a24", "#2f95f0", "#2fb862", "#c0925f"]
def spark(): # all four at once
    scene(size=2.3, z=1.05, exp=.05, world=.6); 
    for i in range(8): a = math.pi / 4 * i + math.pi / 8 * 0; L = 1.0 if i % 2 else .62; m = mat(EC[(i // 2) % 4], .15, coat=1, emit=.25); c, s = math.cos(a), math.sin(a); P = [(L * c, 1.05 + L * s), (.26 * math.cos(a + .55), 1.05 + .26 * math.sin(a + .55)), (0, 1.05), (.26 * math.cos(a - .55), 1.05 + .26 * math.sin(a - .55))]; V = [(x, 0, z) for x, z in P] + [(.30 * c, -.22, 1.05 + .30 * s), (.3 * c, .15, 1.05 + .3 * s)]; mesh(V, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (1, 0, 5), (2, 1, 5), (3, 2, 5), (0, 3, 5)], m)
    ball(0, -.16, 1.05, .22, mat("#fff6d8", .1, emit=2.2)); return shoot("el4")
# ---- the dragon's cave
def crown():
    scene(size=2.5, z=.72, el=20); g = GOLD(); r = mat("#d3143a", .05, coat=1); b = mat("#1f5fd8", .05, coat=1); v = mat("#7a1630", .9); lathe([(.78, 0), (.78, 0), (.84, .03), (.84, .2), (.78, .24), (.78, .24), (.74, .24), (.74, .02), (.78, 0)], g, 96, 3); ball(0, 0, .42, .72, v, (1, 1, .8))
    for k in range(8):
        a = k * math.pi / 4 + math.pi / 8; n = 9; V = []
        for t in range(n): u = (t / (n - 1) - .5) * math.pi / 4; h = .24 + (.72 if k % 2 == 0 else .55) * (1 - abs(t / (n - 1) - .5) * 2) ** 1.25; q = .80 + .16 * (h - .24); V += [(math.cos(a + u) * .80, math.sin(a + u) * .80, .2), (math.cos(a + u) * q, math.sin(a + u) * q, h)]
        o = mesh(V, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(n - 1)], g, True); o.modifiers.new("s", "SOLIDIFY").thickness = .05; q = .80 + .16 * (.72 if k % 2 == 0 else .55); ball(math.cos(a) * q, math.sin(a) * q, .24 + (.74 if k % 2 == 0 else .57), .085, g, seg=24); ball(math.cos(a) * .845, math.sin(a) * .845, .12, .075, r if k % 2 else b, (1, 1, 1), 24)
    return shoot("t1")
def goblet():
    scene(size=2.35, z=.98, el=18); g = GOLD(); r = mat("#d3143a", .05, coat=1); lathe([(0, 0), (.55, 0), (.55, 0), (.56, .05), (.42, .11), (.16, .2), (.10, .36), (.10, .36), (.17, .44), (.17, .52), (.10, .6), (.10, .6), (.22, .74), (.50, .92), (.62, 1.2), (.64, 1.6), (.70, 1.84), (.70, 1.84), (.66, 1.84), (.60, 1.6), (.56, 1.2), (.4, 1.0), (0, .95)], g, 96, 6); cyl(0, 0, 1.68, .61, .02, mat("#6b0f2c", .05, coat=1))
    for k in range(10): a = k * math.pi / 5 + .3; ball(math.cos(a) * .63, math.sin(a) * .63, 1.34, .07, r, seg=24)
    return shoot("t2")
def gem(m, r=.5, h=.62, n=8):
    V = []; R = [(0, h * 1.0, 0), (.56, h * 1.0, 0), (1.0, h * .68, .5), (1.0, h * .62, .5), (.0, 0, 0)]; V = [(math.cos(2 * math.pi * (k + o) / n) * r * q, math.sin(2 * math.pi * (k + o) / n) * r * q, z) for q, z, o in R[1:4] for k in range(n)] + [(0, 0, 0)]
    F = [tuple(range(n))]; F += [(k, n + k, (k + 1) % n) for k in range(n)] + [(n + k, n + (k + 1) % n, (k + 1) % n) for k in range(n)] + [(n + (k + 1) % n, n + k, 2 * n + k, 2 * n + (k + 1) % n) for k in range(n)] + [(2 * n + (k + 1) % n, 2 * n + k, 3 * n) for k in range(n)]; return mesh(V, F, m)
def ring():
    scene(size=2.3, z=.98, el=16); g = GOLD(); torus(0, 0, .64, .55, .09, g, (math.radians(90), 0, math.radians(18))); cyl(0, 0, 1.24, .16, .16, g, .24); o = gem(mat("#ff2d6a", .02, coat=1, trans=.45, ior=1.7), .42, .52); o.location = (0, 0, 1.30); o.rotation_euler = (math.radians(14), 0, .3)
    for k in range(4): a = k * math.pi / 2 + .6; tube([(math.cos(a) * .15, math.sin(a) * .15, 1.24), (math.cos(a) * .36, math.sin(a) * .36, 1.5), (math.cos(a) * .36, math.sin(a) * .36, 1.68)], .04, g)
    return shoot("t3")
def jewel():
    scene(size=2.3, z=.92, el=20, world=.9); o = gem(mat("#0fc2a4", .01, coat=1, trans=.55, ior=1.7), .98, 1.35, 8); o.location = (0, 0, .18); o.rotation_euler = (math.radians(16), 0, .25); return shoot("t4")
def lamp():
    scene(size=3.0, z=.72, el=17); g = GOLD(); lathe([(0, 0), (.42, 0), (.42, 0), (.44, .05), (.2, .12), (.17, .22), (.5, .36), (.74, .56), (.72, .76), (.44, .90), (.30, .93), (.30, .93), (.36, .97), (.2, 1.08), (.06, 1.16), (.05, 1.22), (.05, 1.22), (.09, 1.28), (0, 1.36)], g, 96, 6); tube([(.5, 0, .55), (.85, 0, .50), (1.08, 0, .72), (1.18, 0, .98), (1.34, 0, 1.06)], .15, g, [1.5, 1.15, .8, .6, .62]); tube([(-.62, 0, .78), (-1.02, 0, 1.06), (-1.28, 0, .78), (-1.05, 0, .46), (-.6, 0, .44)], .07, g); f = mat("#ff9a1f", .3, emit=3); ball(1.36, 0, 1.24, .1, f, (.8, .8, 1.9)); r = mat("#1f5fd8", .05, coat=1); [ball(math.cos(a) * .74, math.sin(a) * .74, .62, .07, r, seg=20) for a in [k * math.pi / 5 - math.pi / 2 for k in range(10)]]; return shoot("t5")
def harp(): # the lullaby
    scene(size=2.35, z=1.0, el=12); g = GOLD(); w = wood("#a8683a", "#6b3a1c", 4, (4, 4, .6), .25, .8); tube([(-.55, 0, .14), (-.66, 0, .8), (-.62, 0, 1.45), (-.50, 0, 1.86)], .085, w); tube([(-.5, 0, 1.86), (-.18, 0, 1.94), (.1, 0, 1.62), (.42, 0, 1.58), (.68, 0, 1.72)], .09, g, [1.2, 1, .9, 1, 1.3]); tube([(-.55, 0, .14), (-.05, 0, .42), (.38, 0, 1.0), (.68, 0, 1.72)], .13, w, [1.5, 1.3, 1.1, .8]); st = mat("#fff3c8", .3, metal=.5)
    for k in range(7): t = (k + 1) / 8; x = -.5 + t * 1.08; zt = [1.88, 1.86, 1.76, 1.66, 1.6, 1.59, 1.63][k]; u = (x + .55) / 1.23; zb = .14 + .30 * u + 1.28 * u ** 2.0; cyl(x, 0, (zt + zb) / 2, .013, zt - zb, st, seg=12)
    ball(-.52, 0, 1.93, .13, g); box(-.45, 0, .07, .62, .42, .14, w, .05); n = mat("#9fd0ff", .2, coat=1, emit=.3); [(ball(x, -.3, z, .1 * s, n, (1.2, .6, .9)), cyl(x + .1 * s, -.3, z + .2 * s, .022 * s, .42 * s, n, seg=12)) for x, z, s in ((.78, .95, 1.1), (.95, 1.42, .8))]; return shoot("t_L")
def spy(): # peek
    scene(size=2.4, z=.86, el=14); g = GOLD(); l = mat("#6b2a1c", .45, coat=.5, bump=.3, bscale=30); gl = mat("#9fe8ff", .02, coat=1, emit=.25); o = [cyl(0, 0, -.62, .22, .62, l, bev=.02), cyl(0, 0, -.1, .27, .62, l, bev=.02), cyl(0, 0, .46, .33, .66, l, bev=.02), cyl(0, 0, -.95, .25, .1, g, bev=.03), cyl(0, 0, -.38, .285, .09, g, bev=.03), cyl(0, 0, .18, .345, .09, g, bev=.03), cyl(0, 0, .80, .385, .13, g, bev=.03), cyl(0, 0, .86, .31, .03, gl)]; group(o, (0, 0, .92), (math.radians(62), 0, math.radians(-52)), 1.02); return shoot("t_P")
def feather(): # tiptoe
    scene(size=2.3, z=.98, el=14, exp=.05); a = mat("#d9f5cf", .5, sub=.1); b = mat("#4fae63", .5); N = 60; V = []; F = []
    for q in (-1, 1):
        for i in range(N): t = i / N; w = .36 * math.sin(math.pi * min(1, t * .9 + .12)) ** .7 * (1 if (i * 7) % 23 > 2 else .55); z = .5 + 1.42 * t; k = len(V); V += [(0, 0, z), (q * w, .06 * math.sin(t * 9), z + .24), (q * w * .98, .06 * math.sin(t * 9), z + .275), (0, 0, z + .035)]; F.append((k, k + 1, k + 2, k + 3))
    o = mesh(V, F, a, False); o.data.materials.append(b); [setattr(p, "material_index", 1 if p.index % N < 14 else 0) for p in o.data.polygons]; s = tube([(0, 0, -.02), (0, 0, .8), (0, 0, 2.0)], .035, mat("#fff8e6", .3, coat=.5), [1, .9, .2]); group([o, s], (-.34, 0, .08), (0, math.radians(20), 0)); return shoot("t_T")
def muddle(): # two crossing arrows
    scene(size=2.45, z=.95, el=14); a = mat("#a86bf0", .2, coat=1); b = mat("#ffbe2e", .2, coat=1)
    for m, s in ((a, 1), (b, -1)): z = lambda v: .95 + s * v; tube([(-.9, .12 * s, z(.42)), (-.5, .12 * s, z(.42)), (0, .1 * s, z(0)), (.3, .1 * s, z(-.42)), (.56, .1 * s, z(-.42))], .115, m); c = cyl(.76, .1 * s, z(-.42), .27, .42, m, 0.01, .0); c.rotation_euler = (0, math.radians(90), 0)
    return shoot("t_M")
def push():
    scene(size=2.3, z=.95, el=14); m = mat("#ff7a1f", .2, coat=1); P = [(-.92, .62), (.05, .62), (.05, .22), (.95, .95), (.05, 1.68), (.05, 1.28), (-.92, 1.28)]; up(P, .42, m, .12); [setattr(up([(x - .03, z - .02) for x, z in ((-.62 + d, .80), (-.48 + d, .80), (-.30 + d, .95), (-.48 + d, 1.10), (-.62 + d, 1.10), (-.44 + d, .95))], .06, mat("#fff0d8", .3), .015), "location", (0, -.22, 0)) for d in (0, .36)]; return shoot("t_W")
def glove(): # grab
    scene(size=2.35, z=1.0, el=14); m = mat("#c8402e", .55, coat=.15, bump=.35, bscale=26); d = GOLD(); up(rrect(-.48, .52, .96, .66, .24), .44, m, .18)
    for x, h, t in ((-.36, .58, -.10), (-.12, .70, -.03), (.13, .67, .04), (.37, .50, .12)): o = tube([(0, 0, 0), (0, 0, h * .5), (0, 0, h)], .135, m, [1.05, 1, .92]); ball(0, 0, 0, .01, m); e = ball(0, 0, h, .124, m); group([o, e], (x, 0, 1.08), (0, t, 0))
    o = tube([(0, 0, 0), (-.14, 0, .2), (-.16, 0, .46)], .145, m, [1.1, 1, .9]); e = ball(-.16, 0, .46, .13, m); group([o, e], (-.46, -.06, .74), (0, -.45, 0)); lathe([(.40, 0), (.40, 0), (.46, .03), (.42, .2), (.38, .36), (.34, .36), (.34, .0), (.40, 0)], m, 64, 4, z=.16); torus(0, 0, .2, .43, .045, d); torus(0, 0, .48, .385, .035, d); return shoot("t_G")
def door():
    scene(size=2.4, z=.98, el=10); st = mat("#8f8a94", .7, bump=.7, bscale=10); w = wood("#a4693a", "#5d3517", 3, (7, 7, .8), .5, .2); ir = mat("#2b2a33", .35, metal=.8); gl = mat("#ffd98a", .5, emit=2.2)
    for k in range(9):
        a = math.pi * k / 8; c = box(math.cos(a) * .74, 0, .96 + math.sin(a) * .74, .27, .42, .26, st, .05); c.rotation_euler = (0, -a + 0, 0)
    for q in (-1, 1): [box(q * .74, 0, .12 + k * .27, .28, .42, .255, st, .05) for k in range(4)]
    a = [(-.56, .02), (.56, .02)] + [(math.cos(math.pi * k / 24) * .56, .96 + math.sin(math.pi * k / 24) * .56) for k in range(25)]; o = up(a, .04, gl, .005); o.location = (0, .17, 0); D = []
    for k in range(4): x = .14 + k * .27; h = .96 + math.sqrt(max(.02, .56 ** 2 - (x - .54) ** 2)) * .96; D.append(box(x, 0, h / 2, .255, .08, h, w, .02))
    D += [box(.54, -.05, z, 1.0, .03, .09, ir, .01) for z in (.34, 1.05)] + [torus(.96, -.09, .74, .075, .02, ir, (math.radians(90), 0, 0))]; group(D, (-.54, .05, 0), (0, 0, math.radians(-38))); return shoot("t_B")
def dragon():
    s = scene(300, 20, 3.15, .94, 96); r = mat("#d8301f", .3, coat=.6, bump=.35, bscale=16); y = mat("#ffc46a", .4, coat=.3); g = mat("#ffb01f", .25, coat=.8); k = mat("#170d12", .2, coat=1); w = mat("#fff6df", .25, coat=.8); d = mat("#8f1a16", .4, coat=.4)
    coin = GOLD(); random.seed(3); [setattr(cyl(random.uniform(-1.2, 1.2), random.uniform(-.75, .4), random.uniform(.02, .16), .13, .04, coin, bev=.008, seg=28), "rotation_euler", (random.uniform(-.5, .5), random.uniform(-.5, .5), 0)) for _ in range(46)]
    body = [(-.15, .35, .45), (-.85, .25, .42), (-1.05, -.2, .42), (-.5, -.48, .46), (.2, -.36, .52), (.62, -.05, .78), (.60, .02, 1.18), (.34, -.16, 1.44)]; T = [.9, 1.25, 1.35, 1.35, 1.25, .95, .78, .8]; tube(body, .27, r, T, 20); tail = [(-.15, .35, .45), (.55, .45, .36), (1.1, .15, .28), (1.18, -.45, .22), (.82, -.82, .2), (.45, -.88, .24)]; tube(tail, .24, r, [1, .9, .7, .5, .3, .12], 20); o = cyl(.36, -.9, .27, .15, .3, g, 0, seg=4); o.rotation_euler = (0, -1.4, .2)
    # the spikes sit on the curve
    def along(P, t): i = min(int(t * (len(P) - 1)), len(P) - 2); f = t * (len(P) - 1) - i; return tuple(a + (b - a) * f for a, b in zip(P[i], P[i + 1]))
    for i in range(13): t = .04 + i / 14; x, yy, z = along(body, t); R = .27 * (T[int(t * 7)] + (T[min(7, int(t * 7) + 1)] - T[int(t * 7)]) * (t * 7 - int(t * 7))); c = cyl(x + (.10 if t > .74 else 0) * 1.6, yy + (.02 if t < .74 else .10), z + R * (.86 if t < .74 else .55), .09, .2, g, 0, seg=5); c.rotation_euler = (0, .9 if t > .74 else 0, 0)
    H = [ball(.16, -.34, 1.50, .30, r, (1.05, 1, .92)), ball(-.10, -.52, 1.40, .22, r, (1.25, .95, .72)), ball(-.10, -.53, 1.30, .19, y, (1.2, .9, .5)), ball(-.30, -.60, 1.47, .045, k, seg=16), ball(-.20, -.70, 1.47, .045, k, seg=16)]
    for px, py in ((-.02, -.60), (.20, -.64)): ball(px, py, 1.63, .095, w); ball(px - .035, py - .062, 1.63, .052, k, seg=24); ball(px - .055, py - .10, 1.66, .016, w, seg=12); e = ball(px, py, 1.655, .108, d, (1, 1, .8)); b = e.modifiers.new("x", "BOOLEAN"); q = box(px, py, 1.50, .5, .5, .30, d, 0); q.hide_render = True; b.object = q; b.operation = "DIFFERENCE"; b.solver = "EXACT"
    tube([(.16, -.20, 1.74), (.28, -.1, 1.95), (.46, -.05, 2.05)], .075, g, [1, .7, .1]); tube([(.36, -.36, 1.68), (.50, -.3, 1.88), (.68, -.26, 1.96)], .075, g, [1, .7, .1])
    # wings folded up
    for q, ox, oy in ((1, .05, .12), (1, -.35, .2)):
        A = (ox, oy, .74); B = (ox - .45, oy + .2, 1.66); C = [(ox - 1.15, oy + .15, 1.30), (ox - 1.15, oy + .05, .92), (ox - .85, oy, .66)]; V = [A, B, *C]; F = []; M = []
        pts = [B] + C + [A]; n0 = len(V); mid = lambda a, b, s: tuple(a[i] * .5 + b[i] * .5 + (A[i] * .0) + s[i] for i in range(3)); fan = []
        for a, b in zip([B, C[0], C[1]], C): fan += [a, mid(a, b, ((A[0] - (a[0] + b[0]) / 2) * .22, 0, (A[2] - (a[2] + b[2]) / 2) * .22))]
        fan.append(C[-1]); W = [A] + fan; o = mesh(W, [(0, i, i + 1) for i in range(1, len(W) - 1)], y); so = o.modifiers.new("s", "SOLIDIFY"); so.thickness = .03; tube([A, tuple((a + b) / 2 + (.06 if i == 0 else 0) for i, (a, b) in enumerate(zip(A, B))), B], .055, r, [1.3, 1, .7]); [tube([B, tuple((a + b) / 2 for a, b in zip(B, c)), c], .03, r, [1.1, .9, .3]) for c in C]
    ball(-.42, -.66, .13, .15, r, (1.3, 1, .6)); ball(.18, -.6, .13, .15, r, (1.3, 1, .6)); [cyl(-.58 + k * .08, -.80, .09, .025, .09, w, 0, seg=10).__setattr__("rotation_euler", (1.4, 0, 0)) for k in range(3)]; [cyl(.04 + k * .08, -.74, .09, .025, .09, w, 0, seg=10).__setattr__("rotation_euler", (1.4, 0, 0)) for k in range(3)]; return shoot("t_D")
# ---- the bazaar
SC = ["#e8702a", "#b5462f", "#3f76e8", "#149c98", "#e0a313", "#a2602a", "#7e5fd6", "#2f9a50"]
def stall(i, px=170):
    scene(px, 24, 1.75, .66, 56); c = mat(SC[i], .6); w = mat("#fff8ea", .6); wd = wood("#b57a45", "#7c4a24", 3, (1, 8, 1), .5, .2, seed=i); random.seed(i)
    for x in (-.58, .58):
        for y in (-.38, .34): cyl(x, y, .55, .035, 1.1, wd, seg=16)
    box(0, -.12, .24, 1.24, .62, .48, wd, .03); box(0, -.14, .50, 1.34, .72, .05, wd, .02); n = 7
    for k in range(n): # striped roof with a scalloped edge
        a = -.74 + 1.48 * k / n; b = a + 1.48 / n; m = c if k % 2 == 0 else w; V = [(a, .42, 1.30), (b, .42, 1.30), (a, -.16, 1.24), (b, -.16, 1.24), (a, -.62, 1.02), (b, -.62, 1.02)]; o = mesh(V, [(0, 2, 3, 1), (2, 4, 5, 3)], m, True); o.modifiers.new("s", "SOLIDIFY").thickness = .03; P = [(a, 1.03), (a, .95)] + [(a + (b - a) / 2 + (b - a) / 2 * math.cos(math.pi + math.pi * j / 8), .95 - .09 * math.sin(math.pi * j / 8)) for j in range(1, 8)] + [(b, .95), (b, 1.03)]; o = up(P, .03, m, .006); o.location = (0, -.615, 0)
    G = [["#d3381c", "#e0a313", "#8a3b14"], ["#b5562f", "#8c3f22", "#d88a5a"], ["#3f76e8", "#e85a8a", "#f2d36b"], ["#9fb8c4", "#e8b8a0", "#6f8fa0"], ["#ffd76a", "#ff9a3a", "#fff0b0"], ["#c8702e", "#e0904a", "#8f4a1c"], ["#a9d8f0", "#cfc4ff", "#8fb8ff"], ["#ffbe2e", "#ffd76a", "#e0a313"]][i]
    for k in range(3):
        x = -.42 + k * .42; m = mat(G[k], .3, metal=.5 if i in (5, 7) else 0, coat=.5, emit=.8 if i == 4 else 0)
        if i in (0,): box(x, -.2, .56, .34, .42, .07, wd, .02); cyl(x, -.2, .68, .15, .2, m, .02)
        elif i in (1, 5): lathe([(0, 0), (.1, 0), (.1, 0), (.17, .1), (.16, .2), (.08, .27), (.1, .31), (.07, .31), (.06, .26), (0, .1)], m, 40, 4, x=x, y=-.2, z=.525)
        elif i == 2: c2 = cyl(x, -.2, .62, .1, .5, m, bev=.02); c2.rotation_euler = (math.radians(90), 0, 0); c3 = cyl(x + .1, -.2, .78, .09, .5, mat(G[(k + 1) % 3], .5), bev=.02); c3.rotation_euler = (math.radians(90), 0, 0)
        elif i == 3: box(x, -.2, .56, .36, .44, .08, wd, .02); [ball(x + a, -.2 + b, .63, .07, m, (1.5, .7, .6), 20) for a, b in ((-.07, -.1), (.07, 0), (-.05, .1))]
        else: ball(x, -.2, .67, .14, m, (1, 1, 1.05)); torus(x, -.2, .55, .08, .025, mat("#ffbe2e", .3, metal=.6)); cyl(x, -.2, .83, .04, .05, mat("#ffbe2e", .3, metal=.6))
    return shoot(f"st{i}")
def corner(k):
    if k == "gate":
        scene(190, 16, 1.9, .78, 64); st = mat("#d8b283", .75, bump=.5, bscale=14); c = mat("#b5462f", .5); [box(x, 0, .5, .42, .5, 1.0, st, .04) for x in (-.56, .56)]; [cyl(x, 0, 1.18, .32, .36, c, 0.0, seg=32) for x in (-.56, .56)]; a = [(-.4, 1.0)] + [(-math.cos(math.pi * j / 20) * .36, .62 + math.sin(math.pi * j / 20) * .36) for j in range(21)] + [(.4, 1.0)]; up(a[::1] if False else a[::-1], .4, st, .02); [box(x, -.05, 1.07, .13, .34, .14, st, .02) for x in (-.24, 0, .24)]; [ball(x, 0, 1.38, .05, GOLD(), seg=16) for x in (-.56, .56)]
        o = up([(-.33, .0), (.33, 0), (.33, .62)] + [(math.cos(math.pi * j / 16) * .33, .62 + math.sin(math.pi * j / 16) * .33) for j in range(17)] + [(-.33, .62)], .05, mat("#3a2415", .6), .01); o.location = (0, .15, 0)
    elif k == "well":
        scene(190, 26, 1.9, .68, 64); st = mat("#9a95a0", .7, bump=.7, bscale=12); wd = wood("#a4693a", "#6a3c1c", 3, (6, 6, .8), .5, .2); [[setattr(box(math.cos(a) * .52, math.sin(a) * .52, .1 + r * .19, .30, .2, .18, st, .04), "rotation_euler", (0, 0, a + math.pi / 2)) for a in [(j + r * .5) * math.pi / 6 for j in range(12)]] for r in range(3)]; cyl(0, 0, .44, .45, .02, mat("#2f95d8", .05, coat=1)); [box(x, 0, .8, .08, .1, 1.1, wd, .015) for x in (-.52, .52)]; c = mat("#b5462f", .55); [setattr(box(0, y, 1.36, 1.35, .5, .05, c, .015), "rotation_euler", (q, 0, 0)) for y, q in ((-.20, .6), (.20, -.6))]; cyl(0, 0, 1.08, .06, 1.0, wd).rotation_euler = (0, math.radians(90), 0); cyl(0, 0, .85, .012, .4, st, seg=8); lathe([(.09, 0), (.13, .2), (.11, .2), (.08, .02), (0, .02)], wd, 32, 2, z=.52)
    elif k == "ferry":
        scene(190, 16, 1.95, .72, 64, shadow=False); wd = wood("#b06f3a", "#70401d", 3, (1, 9, 1), .35, .6); V = []; n = 14
        for i in range(n + 1): t = i / n * 2 - 1; w = .30 * (1 - abs(t) ** 3.2); z = .16 * abs(t) ** 2.4; V += [(t * .82, -w, .42 + z), (t * .74, -w * .55, .14 + z), (t * .74, w * .55, .14 + z), (t * .82, w, .42 + z)]
        F = [(4 * i + j, 4 * i + 4 + j, 4 * i + 5 + j, 4 * i + 1 + j) for i in range(n) for j in range(3)]; o = mesh(V, F, wd, True); o.modifiers.new("s", "SOLIDIFY").thickness = .05; box(0, 0, .34, 1.1, .4, .03, wd, 0); cyl(.02, 0, .9, .03, 1.15, wd, seg=16); s = mat("#fff8ea", .7); c = mat("#c8281e", .7)
        for x0, x1, m in ((-.04, -.66, s), (.09, .5, c)): V = [(x0, 0, 1.42), (x0, 0, .52), (x1, 0, .52), ((x0 + x1) / 2, -.14, .9)]; mesh(V, [(0, 1, 3), (1, 2, 3), (2, 0, 3)], m, False).modifiers.new("s", "SOLIDIFY").thickness = .02
        wa = mat("#1f86c8", .08, coat=1); o = mesh([(x / 10 - .95, y / 10 - .45, .10 + .03 * math.sin(x * 1.1 + y * .7)) for x in range(20) for y in range(10)], [(x * 10 + y, x * 10 + 10 + y, x * 10 + 11 + y, x * 10 + y + 1) for x in range(19) for y in range(9)], wa, True)
    elif k == "watch":
        scene(190, 14, 1.95, .78, 64); m = mat("#3b4b68", .3, metal=.5, coat=.5); g = GOLD(); P = spline([(0, .08), (.42, .36), (.62, .78), (.62, 1.32), (.62, 1.32), (.30, 1.36), (0, 1.52), (0, 1.52), (-.30, 1.36), (-.62, 1.32), (-.62, 1.32), (-.62, .78), (-.42, .36), (0, .08)], 6); up(P, .22, g, .06); o = up([(x * .86, (y - .8) * .86 + .8) for x, y in P], .22, m, .05); o.location = (0, -.08, 0); o = up(star(0, .84, .34, .145), .12, g, .04); o.location = (0, -.24, 0)
    else:
        scene(170, 20, 1.9, .55, 64); p = mat("#fff6e2", .6); d = mat("#e9d6ae", .6); r = mat("#c8142f", .25, coat=.9); B = [(-.72, .0), (.72, 0), (.72, .98), (-.72, .98)]; a = up(B, .06, p, .015); b = mesh([(-.72, -.05, .98), (.72, -.05, .98), (0, -.11, .36)], [(0, 1, 2)], d); b.modifiers.new("s", "SOLIDIFY").thickness = .02; c = cyl(0, -.13, .44, .15, .06, r, bev=.02); c.rotation_euler = (math.radians(90), 0, 0); group([a, b, c], (0, 0, .06), (math.radians(-12), 0, math.radians(-10)))
    return shoot("b_" + k)
JOBS = {"el0": fire, "el1": water, "el2": leaf, "el3": rock, "el4": spark, "t1": crown, "t2": goblet, "t3": ring, "t4": jewel, "t5": lamp, "t_L": harp, "t_P": spy, "t_T": feather, "t_M": muddle, "t_W": push, "t_G": glove, "t_B": door, "t_D": dragon, **{f"st{i}": (lambda i=i: stall(i)) for i in range(8)}, **{"b_" + k: (lambda k=k: corner(k)) for k in ("gate", "well", "ferry", "watch", "letter")}}
if __name__ == "__main__":
    for a in sys.argv[1:] or JOBS:
        if len(sys.argv) > 1 or not os.path.exists(f"{OUT}/{a}.png"):
            try: JOBS[a]()
            except Exception as e: import traceback; traceback.print_exc(); print("FAILED", a)

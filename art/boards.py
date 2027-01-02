import sys; sys.path.insert(0, "/home/claude/art"); from kit import *
def flat(w, h, px, n=30, exp=-.15, world=.7, key=(-.78, .95, .95), k=1.35, soft=.45, view="AgX", look="AgX - Medium High Contrast"):
    """A board seen from straight above. The left bottom corner is 0,0."""
    s = fresh(px, round(px * h / w), n, exp, look, view); s.world.node_tree.nodes["Background"].inputs[1].default_value = world
    m = max(w, h); l = bpy.data.lights.new("a", "AREA"); l.energy = 62 * k * m * m * .55; l.size = m * soft; l.color = (1, .96, .9); o = bpy.data.objects.new("a", l); c = Vector((w / 2, h / 2, 0)); o.location = c + Vector(key) * m * 1.25; bpy.context.collection.objects.link(o); o.rotation_euler = (c - o.location).to_track_quat("-Z", "Y").to_euler()
    l = bpy.data.lights.new("b", "AREA"); l.energy = 14 * k * m * m * .55; l.size = m; l.color = (.85, .92, 1); o = bpy.data.objects.new("b", l); o.location = c + Vector((1.0, -.9, .8)) * m * 1.25; bpy.context.collection.objects.link(o); o.rotation_euler = (c - o.location).to_track_quat("-Z", "Y").to_euler()
    cam((w / 2, h / 2, 50), (w / 2, h / 2, 0), m); return s
def rrect(x, y, w, h, r, n=8): return [(x + (w - r if a in (0, 3) else r) + r * math.cos(math.radians(90 * a + 90 * k / n)), y + (h - r if a in (0, 1) else r) + r * math.sin(math.radians(90 * a + 90 * k / n))) for a in range(4) for k in range(n + 1)]
def circle(x, y, r, n=48): return [(x + r * math.cos(2 * math.pi * k / n), y + r * math.sin(2 * math.pi * k / n)) for k in range(n)]
def star(x, y, R, r, n=5, t=math.pi / 2): return [(x + (R if k % 2 == 0 else r) * math.cos(t + k * math.pi / n), y + (R if k % 2 == 0 else r) * math.sin(t + k * math.pi / n)) for k in range(2 * n)]
WAL = ("#6d4026", "#3d2013")
def squares(name, light, dark, frame, seed):
    F = .34; flat(8 + 2 * F, 8 + 2 * F, 1000); w = wood(*frame, 1.1, (1, 9, 1), .3, .7, seed=seed); w2 = wood(*frame, 1.1, (9, 1, 1), .3, .7, seed=seed + 1)
    plate(rrect(.03, .03, 8 + 2 * F - .06, 8 + 2 * F - .06, .12), .34, w, .05, -.07, [rrect(F - .03, F - .03, 8.06, 8.06, .02)])
    box(4 + F, 4 + F, -.12, 8.1, 8.1, .1, mat("#1c0f08", .6), 0); ms = [[wood(*(light if k == 0 else dark), .9 + .25 * (j % 3), (1, 7, 1) if (j % 2) else (1.3, 6, 1), .34, .55, seed=seed + j * 2 + k) for j in range(6)] for k in (0, 1)]
    for r in range(8):
        for c in range(8): q = (r + c) % 2; o = box(F + c + .5, F + r + .5, 0, .985, .985, .2, ms[0 if q else 1][(r * 5 + c * 3) % 6], .018)
    return shoot(name)
def four():
    flat(7.4, 6.3, 888, key=(-.7, .95, .8)); m = mat("#3546d8", .24, coat=.9)
    plate(rrect(.09, .09, 7.22, 6.12, .3), .42, m, .08, 0, [circle(c + .7, r + .65, .435) for c in range(7) for r in range(6)]); return shoot("four")
def go():
    flat(10, 10, 900, world=.6); m = wood("#eebf73", "#cf9644", .55, (1, 11, 1), .38, .35, seed=3, grainbump=.03); box(5, 5, 0, 9.92, 9.92, .5, m, .09); return shoot("go")
def back():
    W, H = 15.2, 12; flat(W, H, 1180); w = wood(*WAL, .8, (1, 9, 1), .3, .7, seed=5); w2 = wood(*WAL, .8, (9, 1, 1), .3, .7, seed=6); felt = mat("#14523a", .95, bump=.5, bscale=60); dk = wood("#3b2115", "#1f0f08", .8, (9, 1, 1), .4, .4, seed=7)
    holes = [rrect(.22, .2, 6.16, H - .4, .12), rrect(7.42, .2, 6.16, H - .4, .12), rrect(13.8, .2, 1.2, H / 2 - .35, .12), rrect(13.8, H / 2 + .15, 1.2, H / 2 - .35, .12)]; plate(rrect(.03, .03, W - .06, H - .06, .33), .6, w, .05, 0, holes)
    box(3.3, H / 2, .1, 6.2, H - .3, .1, felt, 0); box(10.5, H / 2, .1, 6.2, H - .3, .1, felt, 0); box(14.4, H / 2, .08, 1.3, H - .3, .1, dk, 0)
    for z in (1.6, H - 1.6): cyl(6.9, z, .6, .13, .04, mat("#ffc23a", .3, metal=.6), bev=.01)
    a = mat("#f0d9a6", .5, coat=.15, bump=.15, bscale=30); b = mat("#b23a22", .5, coat=.15, bump=.15, bscale=30)
    for k in range(24):
        low = k < 12; c = 11 - k if low else k - 12; x = .3 + c + (1.2 if c > 5 else 0); p = [(x + .05, .24), (x + .95, .24), (x + .5, 5)] if low else [(x + .95, H - .24), (x + .05, H - .24), (x + .5, H - 5)]; plate(p, .05, b if k & 1 else a, .012, .14)
    return shoot("back")
LC = ["#e0263c", "#168a52", "#f2a90f", "#2468d8"]
def ludo():
    flat(15, 15, 1000, exp=.22); base = mat("#f8ecd0", .42, coat=.4); box(7.5, 7.5, 0, 14.94, 14.94, .5, base, .1); tile = mat("#fffaf0", .3, coat=.7); cs = [mat(c, .25, coat=.9) for c in LC]; deep = mat("#e5d3ab", .5); Y = [(0, 0), (9, 0), (9, 9), (0, 9)]
    LOOP = [(1, 6), (2, 6), (3, 6), (4, 6), (5, 6), (6, 5), (6, 4), (6, 3), (6, 2), (6, 1), (6, 0), (7, 0), (8, 0), (8, 1), (8, 2), (8, 3), (8, 4), (8, 5), (9, 6), (10, 6), (11, 6), (12, 6), (13, 6), (14, 6), (14, 7), (14, 8), (13, 8), (12, 8), (11, 8), (10, 8), (9, 8), (8, 9), (8, 10), (8, 11), (8, 12), (8, 13), (8, 14), (7, 14), (6, 14), (6, 13), (6, 12), (6, 11), (6, 10), (6, 9), (5, 8), (4, 8), (3, 8), (2, 8), (1, 8), (0, 8), (0, 7), (0, 6)]
    LANE = lambda c, k: [(1 + k, 7), (7, 1 + k), (13 - k, 7), (7, 13 - k)][c]; f = lambda y: 15 - y; gold = mat("#ffc23a", .32, metal=.55)
    for i, (x, y) in enumerate(LOOP):
        c = {0: 0, 13: 1, 26: 2, 39: 3}.get(i); box(x + .5, f(y + .5), .27, .9, .9, .12, tile if c is None else cs[c], .05)
        if i in (0, 8, 13, 21, 26, 34, 39, 47): plate(star(x + .5, f(y + .5), .31, .135), .04, tile if c is not None else gold, .01, .325)
    for c in range(4):
        for k in range(5): x, y = LANE(c, k); box(x + .5, f(y + .5), .27, .9, .9, .12, cs[c], .05)
        x, y = Y[c]; cx, cy = x + 3, f(y + 3); plate(rrect(cx - 2.86, cy - 2.86, 5.72, 5.72, .85), .2, cs[c], .07, .2); plate(rrect(cx - 2.05, cy - 2.05, 4.1, 4.1, .65), .07, tile, .03, .37)
        for a in (-1, 1):
            for b in (-1, 1): torus(cx + a, cy + b, .44, .56, .07, cs[c]); cyl(cx + a, cy + b, .43, .52, .03, deep)
    for c, (a, b, d, e) in enumerate([(6, 6, 6, 9), (6, 6, 9, 6), (9, 6, 9, 9), (6, 9, 9, 9)]):
        q = [(a, f(b)), (d, f(e)), (7.5, 7.5)]; m = [sum(p[k] for p in q) / 3 for k in (0, 1)]; q = [(m[0] + (p[0] - m[0]) * .94, m[1] + (p[1] - m[1]) * .94) for p in q]; s = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]); plate(q if s > 0 else q[::-1], .14, cs[c], .035, .22)
    cyl(7.5, 7.5, .42, .5, .1, gold, bev=.03); plate(star(7.5, 7.5, .36, .15), .05, tile, .01, .46); return shoot("ludo")
def sea():
    s = flat(10, 10, 800, 48, exp=-.1, world=1.1, key=(-.5, .6, .7), soft=.25); m = mat("#0b5f8f", .12, coat=.3); t = m.node_tree; b = t.nodes["Principled BSDF"]; co = t.nodes.new("ShaderNodeTexCoord"); mp = t.nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (.9, 1.7, 1); t.links.new(co.outputs["Object"], mp.inputs[0]); hs = []
    for sc, d in ((1.1, 3), (4.5, 5)): n = t.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = sc; n.inputs["Detail"].default_value = d; n.inputs["Distortion"].default_value = 1.1; t.links.new(mp.outputs[0], n.inputs["Vector"]); hs.append(n)
    r = t.nodes.new("ShaderNodeValToRGB"); r.color_ramp.elements[0].position = .35; r.color_ramp.elements[1].position = .7; r.color_ramp.elements[0].color = hexc("#0c5c8c"); r.color_ramp.elements[1].color = hexc("#2489b4"); t.links.new(hs[0].outputs[0], r.inputs[0]); t.links.new(r.outputs[0], b.inputs[0])
    a = t.nodes.new("ShaderNodeMath"); a.operation = "MULTIPLY_ADD"; a.inputs[1].default_value = .35; t.links.new(hs[1].outputs[0], a.inputs[0]); t.links.new(hs[0].outputs[0], a.inputs[2]); u = t.nodes.new("ShaderNodeBump"); u.inputs["Strength"].default_value = .32; u.inputs["Distance"].default_value = .16; t.links.new(a.outputs[0], u.inputs["Height"]); t.links.new(u.outputs[0], b.inputs["Normal"])
    box(5, 5, -.5, 10.4, 10.4, 1, m, 0); return shoot("sea")
def ship(L):
    s = fresh(150 * L, 150, 64, -.1, "AgX - Medium High Contrast"); s.world.node_tree.nodes["Background"].inputs[1].default_value = .6; lights(1.3, (-3, 4, 6), 1.6); cam((L / 2, .5, 20), (L / 2, .5, 0), L)
    hull = mat("#8b99a6", .42, metal=.25, coat=.3); deck = wood("#c9a777", "#a37e4f", 3, (1, 14, 1), .6, 0, seed=L); dk = mat("#4a5763", .4, metal=.3); lt = mat("#c8d2da", .4, metal=.2); red = mat("#c8281e", .4)
    def out(w, a, b): # pointed in front, round behind
        q = [(a, .5), (a + .05, .5 + w * .6), (a + .22, .5 + w * .95), (a + .5, .5 + w), (b - .85, .5 + w), (b - .42, .5 + w * .72), (b - .15, .5 + w * .3), (b, .5)]; q = spline(q, 6); return ([(x, 1 - y) for x, y in q] + q[::-1][1:-1])
    plate(out(.33, .07, L - .05), .24, hull, .045, 0); plate(out(.255, .15, L - .2), .03, deck, .005, .235)
    def gun(x, d=1): cyl(x, .5, .3, .14, .1, dk, .11, .015); [cyl(x + d * .17, .5 + y, .33, .02, .26, lt).__setattr__("rotation_euler", (0, math.radians(90), 0)) for y in (-.045, .045)]
    if L == 5: # carries planes
        plate(rrect(.12, .18, 4.55, .64, .12), .05, mat("#4d5862", .7), .01, .26); [box(.5 + k * .5, .5, .315, .28, .02, .006, lt, 0) for k in range(8)]; box(2.9, .74, .4, .8, .14, .26, hull, .03); box(2.95, .74, .56, .3, .1, .14, lt, .02); cyl(3.15, .74, .6, .025, .3, dk)
        for x in (.8, 1.45, 2.1): plate([(x + .2, .36), (x, .385), (x - .02, .47), (x - .1, .36), (x - .02, .25), (x, .335)][::-1], .03, lt, .006, .32)
    else:
        mid = L / 2 - .05; box(mid, .5, .33, .62 if L > 2 else .42, .3, .18, hull, .03); box(mid + .05, .5, .46, .34 if L > 2 else .24, .22, .14, lt, .025); cyl(mid - .2, .5, .48, .075, .24, red, .065, .01); cyl(mid + .14, .5, .6, .015, .22, dk)
        gun(L - .95 if L > 2 else 1.42); 
        if L > 2: gun(.62, -1)
        if L > 3: gun(L - 1.45)
    return shoot(f"ship{L}")
def pool():
    W, H, R = 254, 127, 11.5; k = .1; w, h = (W + 2 * R) * k, (H + 2 * R) * k; flat(w, h, 1400, world=.55, exp=-.1); ox = R * k; X = lambda x: ox + x * k; Yy = lambda y: h - ox - y * k
    wd = wood("#7d4524", "#431f0e", .5, (1, 9, 1), .26, .8, seed=2); cloth = mat("#0f7f86", .96, bump=.35, bscale=45); cu = mat("#0c6e75", .9, bump=.25, bscale=45); HO = [(-1.8, -1.8, 7.6), (W + 1.8, -1.8, 7.6), (-1.8, H + 1.8, 7.6), (W + 1.8, H + 1.8, 7.6), (W / 2, -4.2, 6.9), (W / 2, H + 4.2, 6.9)]
    plate(rrect(.03, .03, w - .06, h - .06, 1.0), .75, wd, .1, 0, [rrect(X(-4.6), Yy(H + 4.6), (W + 9.2) * k, (H + 9.2) * k, .25)]); box(X(W / 2), Yy(H / 2), .05, (W + 10) * k, (H + 10) * k, .3, cloth, 0)
    def cush(p): plate([(X(a), Yy(b)) for a, b in p], .42, cu, .07, .18)
    C, S, d = 12.6, 8.2, 4.4; o = 6.2
    for a, b in ((C, W / 2 - S), (W / 2 + S, W - C)):
        l = o if a == C else 2.2; r = 2.2 if a == C else o; cush([(a, 0), (b, 0), (b + r, -d), (a - l, -d)]); cush([(a - l, H + d), (b + r, H + d), (b, H), (a, H)])
    cush([(-d, C - o), (0, C), (0, H - C), (-d, H - C + o)][::1]); cush([(W, C), (W + d, C - o), (W + d, H - C + o), (W, H - C)][::1])
    lea = mat("#1d1410", .45, coat=.4); blk = mat("#000000", 1)
    for x, y, r in HO: torus(X(x), Yy(y), .78, r * k + .06, .1, lea).scale = (1, 1, .7); cyl(X(x), Yy(y), .5, r * k + .03, .62, blk)
    pe = mat("#fff1d2", .15, coat=1)
    for i in (1, 2, 3, 5, 6, 7):
        for y in (-8.4, H + 8.4): plate([(X(W * i / 8) + a, Yy(y) + b) for a, b in ((.16, 0), (0, .1), (-.16, 0), (0, -.1))], .03, pe, .004, .74)
    for i in (1, 2, 3):
        for x in (-8.4, W + 8.4): plate([(X(x) + a, Yy(H * i / 4) + b) for a, b in ((.1, 0), (0, .16), (-.1, 0), (0, -.16))], .03, pe, .004, .74)
    return shoot("pool")
def carrom():
    S, F = 74, 6.4; k = .1; w = (S + 2 * F) * k; flat(w, w, 1100, world=.6); fr = wood("#5d3120", "#2a120a", .9, (1, 9, 1), .25, .85, seed=9); fr2 = wood("#5d3120", "#2a120a", .9, (9, 1, 1), .25, .85, seed=10); face = wood("#f8d79a", "#e6b76c", .45, (1, 9, 1), .18, .9, seed=4, grainbump=.01); P = lambda x, y: ((x + F) * k, w - (y + F) * k); H = [(3.1, 3.1), (S - 3.1, 3.1), (3.1, S - 3.1), (S - 3.1, S - 3.1)]
    plate([(a, b) for a, b in rrect(F * k - .02, F * k - .02, S * k + .04, S * k + .04, .02)], .3, face, .002, 0, [circle(*P(*h), .303) for h in H]); box(w / 2, w / 2, -.2, w - .2, w - .2, .1, mat("#050303", 1), 0)
    f = F * k
    plate(rrect(.03, .03, w - .06, w - .06, .5), .64, fr, .09, 0, [rrect(f - .01, f - .01, w - 2 * f + .02, w - 2 * f + .02, .05)])
    net = mat("#1a1210", .9)
    for h in H: cyl(*P(*h), .02, .30, .1, net); torus(*P(*h), .295, .305, .02, mat("#3a1d0d", .4))
    ink = mat("#2a130a", .5, coat=.5); red = mat("#b81c2c", .4, coat=.6); z = .3; t = .028
    def line(a, b, wd=t): (x1, y1), (x2, y2) = P(*a), P(*b); L = math.hypot(x2 - x1, y2 - y1); box((x1 + x2) / 2, (y1 + y2) / 2, z, L, wd, .006, ink, 0).rotation_euler = (0, 0, math.atan2(y2 - y1, x2 - x1))
    def ring(c, r, m=ink, wd=t, a0=0, a1=2 * math.pi): n = 80; o = [(c[0] + (r * k + wd / 2) * math.cos(a0 + (a1 - a0) * i / n), c[1] + (r * k + wd / 2) * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]; q = [(c[0] + (r * k - wd / 2) * math.cos(a0 + (a1 - a0) * i / n), c[1] + (r * k - wd / 2) * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]; V = [(*p, z + .003) for p in o + q]; mesh(V, [(i, i + 1, n + 2 + i, n + 1 + i) for i in range(n)], m)
    LI, SR, E = 11.5, 2.15, 15; rot = lambda p, r: p if r == 0 else rot((S - p[1], p[0]), r - 1)
    for r in range(4):
        line(rot((E, S - LI - SR), r), rot((S - E, S - LI - SR), r), .05); line(rot((E, S - LI + SR), r), rot((S - E, S - LI + SR), r), .022)
        for x in (E, S - E): c = P(*rot((x, S - LI), r)); cyl(*c, z, SR * k * .74, .007, red); ring(c, SR)
        line(rot((7.5, 7.5), r), rot((23.4, 23.4), r), .022); c = P(*rot((24.9, 24.9), r)); a = {0: 135, 1: 45, 2: 315, 3: 225}[r]; ring(c, 2.2, ink, .022, math.radians(a + 35), math.radians(a + 325))
        q = [P(*rot(p, r)) for p in ((6.5, 6.5), (9.4, 7.7), (8.4, 8.4), (7.7, 9.4))]; V = [(*p, z + .004) for p in q]; mesh(V, [(0, 1, 2, 3)], ink)
    c = (w / 2, w / 2); ring(c, 8.6, ink, .05); ring(c, 7.9, ink, .02); cyl(*c, z + .002, .165, .008, red); ring(c, 2.2, ink, .02)
    for i in range(8): # petals
        a = i * math.pi / 4; q = [(2.5, 0), (4.3, 1.05), (7.5, 0), (4.3, -1.05)]; V = [(c[0] + (x * math.cos(a) - y * math.sin(a)) * k, c[1] + (x * math.sin(a) + y * math.cos(a)) * k, z + .004) for x, y in q]; mesh(V, [(0, 3, 2, 1)], red if i % 2 == 0 else ink)
    return shoot("carrom")
def pin():
    s = fresh(200, 440, 64, -.05, "AgX - Medium High Contrast"); lights(1.5, (-4, -7, 5), 3); S = [(0, 2.6), (1.5, 3.1), (6, 4.6), (11.5, 6.05), (17, 5.3), (22, 3.5), (25.5, 2.35), (28.5, 2.5), (32.5, 3.25), (36, 2.75), (38.2, 1.4), (39, .01)]; k = .05
    lathe([(0, 0)] + [(r * k, h * k) for h, r in S], mat("#fffaf2", .14, coat=1), 96, 8); r = mat("#d3142b", .25, coat=1)
    for h, R in ((24.4, 2.66), (27, 2.5)): lathe([(R * k * .9, h * k), (R * k * .9, h * k), (R * k * 1.07, h * k), (R * k * 1.07, h * k), (R * k * 1.03, (h + 1.1) * k), (R * k * 1.03, (h + 1.1) * k), (R * k * .9, (h + 1.1) * k)], r, 96, 1)
    cam((0, -12, 1.6), (0, 0, .975), 2.0); return shoot("pin")
def market(): # the cloth under the market
    flat(7, 7, 760, exp=-.1); box(3.5, 3.5, 0, 6.96, 6.96, .4, wood("#a8683a", "#6e3c1d", 1.0, (1, 8, 1), .4, .4, seed=12), .09); f = mat("#7c2436", .95, bump=.7, bscale=70); plate(rrect(1.1, 1.1, 4.8, 4.8, .12), .05, f, .015, .19); g = mat("#e6b04a", .6, bump=.4, bscale=60)
    plate(rrect(1.24, 1.24, 4.52, 4.52, .1), .012, g, .003, .235, [rrect(1.3, 1.3, 4.4, 4.4, .08)]); plate(rrect(1.38, 1.38, 4.24, 4.24, .08), .01, g, .003, .235, [rrect(1.405, 1.405, 4.19, 4.19, .07)])
    for x in (1.62, 5.38):
        for y in (1.62, 5.38): plate(star(x, y, .17, .07, 8), .012, g, .003, .235)
    return shoot("market")
JOBS = {"chess": lambda: squares("chess", ("#dfb678", "#bf8d4d"), ("#3a7059", "#1f4636"), WAL, 1), "checkers": lambda: squares("checkers", ("#f2d6a0", "#dcb475"), ("#7b4528", "#4a2414"), ("#4a2818", "#28130a"), 20), "four": four, "go": go, "back": back, "ludo": ludo, "sea": sea, **{f"ship{n}": (lambda n=n: ship(n)) for n in (2, 3, 4, 5)}, "pool": pool, "carrom": carrom, "pin": pin, "market": market}
if __name__ == "__main__":
    for a in sys.argv[1:] or JOBS:
        if len(sys.argv) > 1 or not os.path.exists(f"{OUT}/{a}.png"): JOBS[a]()

import sys; sys.path.insert(0, "/home/claude/art"); import kit; from kit import *; import pieces, things, chess, boards, random
from boards import star, circle, rrect
def build(f, *a, loc=(0, 0, 0), rot=(0, 0, 0), sc=1, mods=(pieces, things, boards, chess)):
    """Uses a model from the other files inside a bigger scene."""
    old = []; class_ = type("S", (), {"world": bpy.context.scene.world, "render": type("R", (), {})()}); nop = lambda *x, **y: class_
    for m in mods:
        for n in ("shoot", "scene", "top", "lights", "cam", "catcher", "fresh"):
            if hasattr(m, n): old.append((m, n, getattr(m, n))); setattr(m, n, nop)
    b = set(bpy.data.objects); f(*a); [setattr(m, n, v) for m, n, v in old]; return group([o for o in bpy.data.objects if o not in b], loc, rot, sc)
def view(el=30, size=4.9, z=.8, exp=-.05, n=96, x=0, key=(-3, -5, 6), world=.6, floor=0):
    s = fresh(540, 380, n, exp, "AgX - Medium High Contrast"); s.world.node_tree.nodes["Background"].inputs[1].default_value = world; lights(1.5, key, 2.2); catcher(floor, 20); a = math.radians(el); cam((x, -14 * math.cos(a), 14 * math.sin(a) + z), (x, 0, z), size)
R = math.radians
def t_chess():
    view(24, 4.75, 1.02, floor=-.2); a = wood("#f4dfae", "#dfbd80", 1.5, (1, 7, 1), .34, .6); b = wood("#3f7a62", "#25523f", 1.5, (1, 7, 1), .34, .6)
    [box(x - 1.5, y - .5, -.1, .98, .98, .2, a if (x + y) % 2 else b, .03) for x in range(4) for y in range(2)]; iv = mat("#f0cf94", .26, coat=.7, sub=.12); eb = wood("#33221c", "#0f0a09", 5, (1.5, 1.5, .5), .22, .8); e = mat("#d9b36a", .3)
    build(chess.knight, eb, e, loc=(-1.25, -.25, 0), sc=1.5); build(chess.queen, iv, e, loc=(.55, .0, 0), sc=1.62); build(chess.pawn, iv, e, loc=(1.62, -.5, 0), sc=1.35)
def t_checkers():
    view(34, 4.5, .55); f = pieces.draught; [build(f, "x" * i, "#c23a26", "#8f1f14", loc=(-.95 + .03 * i, 0, .27 * i), sc=1.55, rot=(0, 0, i)) for i in range(3)]; build(f, "q", "#f9dca0", "#dfae66", True, loc=(.95, -.35, 0), sc=1.75, rot=(0, 0, 0)); build(f, "q", "#c23a26", "#8f1f14", loc=(.55, 1.15, 0), sc=1.5)
def t_four():
    view(16, 5.9, 1.78); m = mat("#3546d8", .24, coat=.9); o = plate(rrect(-2.1, .15, 4.2, 3.2, .3), .42, m, .08, 0, [circle(-1.5 + c, .75 + r, .43) for c in range(4) for r in range(3)]); o.rotation_euler = (R(90), 0, 0); G = ["RYRR", ".YYR", "..Y."]
    for r, l in enumerate(G):
        for c, q in enumerate(l):
            if q != ".": build(pieces.four, "d", "#e8382c" if q == "R" else "#ffc61a", "", loc=(-1.5 + c, .08, .75 + r), rot=(R(90), 0, 0))
    build(pieces.four, "d", "#ffc61a", "", loc=(1.5, .0, 3.42), rot=(R(74), .35, 0)); group([bpy.data.objects[0]]) if False else None
def t_go():
    view(38, 4.7, .0, floor=-.5); box(0, 0, -.25, 4.1, 2.9, .5, wood("#eebf73", "#cf9644", .8, (1, 11, 1), .38, .35, seed=3), .07); ln = mat("#3a2410", .6); [box(-1.5 + i, 0, .003, .025, 2.6, .006, ln, 0) for i in range(4)]; [box(0, -1 + i, .003, 3.7, .025, .006, ln, 0) for i in range(3)]
    for x, y, w in ((-1.5, 0, 0), (-.5, 1, 1), (-.5, 0, 1), (.5, 0, 0), (-.5, -1, 0), (.5, 1, 1), (1.5, -1, 1), (.5, -1, 0)): build(pieces.stone, "s", bool(w), x + y, loc=(x, y, 0))
def t_backgammon():
    view(40, 4.9, .25, floor=-.2); box(0, 0, -.1, 4.3, 3.0, .2, mat("#14523a", .95, bump=.5, bscale=60), .06); a = mat("#f0d9a6", .5); b = mat("#b23a22", .5); [plate([(-2.0 + i, -1.4), (-1.05 + i, -1.4), (-1.52 + i, 1.1)], .03, b if i % 2 else a, .008, 0) for i in range(4)]
    for i in range(3): build(pieces.draught, "s" * i, "#f9dca0", "#dfae66", loc=(-1.52, -.95 + i * .87, .02))
    build(pieces.draught, "k", "#c23a26", "#8f1f14", loc=(-.52, -.95, .02)); build(pieces.die, "d", 5, "#fdf2d6", "#1b1830", loc=(.72, -.45, .02), rot=(0, 0, .3), sc=.78); build(pieces.die, "d", 3, "#fdf2d6", "#1b1830", loc=(1.5, .5, .02), rot=(0, 0, -.35), sc=.78)
def t_sea():
    view(32, 5.0, .15, world=.9, floor=-.6); m = mat("#0d6b9e", .08, coat=1); V = [(x * .16 - 2.3, y * .16 - 1.3, .07 * math.sin(x * .55 + y * .3) + .05 * math.sin(y * .9 - x * .2)) for x in range(30) for y in range(18)]; mesh(V, [(x * 18 + y, x * 18 + 18 + y, x * 18 + 19 + y, x * 18 + y + 1) for x in range(29) for y in range(17)], m, True).modifiers.new("s", "SOLIDIFY").thickness = .3
    build(boards.ship, 4, loc=(-2.0, -.75, .0), rot=(0, 0, .12), sc=1.0); f = mat("#ff8a1f", .4, emit=1.4); y = mat("#ffe27a", .4, emit=2.5); random.seed(2); [cyl(1.45 + math.cos(k * .9) * .18, .75 + math.sin(k * .9) * .18, .55, .16, .7, f if k % 2 else y, 0, seg=5).__setattr__("rotation_euler", (-math.sin(k * .9) * .9, math.cos(k * .9) * .9, 0)) for k in range(7)]; ball(1.45, .75, .35, .26, y)
def t_ludo():
    view(30, 4.7, .5, floor=-.24); box(0, .1, -.12, 3.9, 2.7, .24, mat("#f8ecd0", .42, coat=.4), .08); cs = boards.LC; [box(-.98 + 1.96 * (i in (1, 2)), .78 - 1.36 * (i > 1), .05, 1.75, 1.18, .12, mat(cs[i], .25, coat=.9), .06) for i in range(4)]
    for i, (x, y) in enumerate(((-1.1, .7), (1.15, .85), (1.2, -.55), (-1.0, -.55))): build(pieces.pawn, "p", ["#e0263c", "#168a52", "#f2a90f", "#2468d8"][i] if i in (1, 3) else ["#e0263c", "", "#f2a90f"][i], loc=(x, y, .11), sc=1.18)
    build(pieces.die, "d", 6, "#fdf2d6", "#1b1830", loc=(.05, .1, .1), rot=(0, 0, .5), sc=.78)
def t_dominoes():
    view(34, 4.6, .4); D = [(6, 4, -1.05, -.45, -14), (3, 5, 1.0, -.35, 62), (2, 2, .1, 1.05, 8)]; PC = ["", "#2468d8", "#168a52", "#d6275f", "#7a3f8f", "#e07a12", "#1d1b33"]
    for a, b, x, y, r in D:
        def f(): pieces.bone("b"); [[ball(h * .485 + px * .25, py * .25, .355, .085, mat(PC[n], .2, coat=1), (1, 1, .35), 24) for px, py in pieces.PIPS[n]] for h, n in ((-1, a), (1, b))]
        build(f, loc=(x, y, 0), rot=(0, 0, R(r)), sc=1.02)
def card(x, y, z, r, top=None, lean=0):
    import svgsuit
def t_poker():
    view(30, 5.3, .85); P = {"s": things.svg("M12 2C15 7 21 10 21 15a0 0c0 2.5 -2 4.4 -4.4 4.4c-1.3 0 -2.4 -.5 -3.2 -1.4L15 22H9L10.6 18C9.800 18.900 8.700 19.400 7.400 19.400C5 19.400 3 17.500 3 15C3 10 9 7 12 2Z".replace("H9", "L9 22").replace("a0 0", ""), .05), "h": things.svg("M12 21C5 15.5 2 12 2 8C2 5.2 4.2 3 7 3C9.5 3 11.500 4.500 12 6.500C12.500 4.500 14.500 3 17 3C19.800 3 22 5.200 22 8C22 12 19 15.500 12 21Z", .05), "d": things.svg("M12 1.5L20 12L12 22.5L4 12Z", .05)}
    w = mat("#fffdf7", .35, coat=.5); red = mat("#cf1f38", .3, coat=.5); bk = mat("#15131f", .3, coat=.5); F = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
    for (x, r, s, t, z) in ((-.75, 15, "h", "K", 0), (.15, -1, "s", "A", .10), (1.05, -17, "d", "Q", .2)):
        c = mat("#cf1f38", .3, coat=.5) if s != "s" else bk; o = [plate(rrect(-.72, 0, 1.44, 2.05, .14), .04, w, .01)]; q = P[s]; n = lambda k, dx, dy: [(a * k + dx, b * k + dy) for a, b in q]; A = sum(q[i][0] * q[(i + 1) % len(q)][1] - q[(i + 1) % len(q)][0] * q[i][1] for i in range(len(q))); q = q if A > 0 else q[::-1]; o += [plate(n(.92, .1, .18), .014, c, .003, .036), plate(n(.36, -.48, 1.1), .014, c, .003, .036), text(t, .5, c, -.48, 1.74, .045, .006, F)]; e = group(o, (x - .1, .35 - z * 1.2, .02 + z), (R(62), 0, 0)); e.rotation_euler = (R(62), R(r * -1) * -1, 0); e.location = (x, .5 - z * 1.3, .0)
    random.seed(4)
    for i, (x, y, n, c) in enumerate(((-1.55, -.75, 5, "#c8281e"), (-.68, -1.05, 3, "#1f58b8"), (1.55, -.95, 4, "#18784a"))): [build(pieces.chip, "c", c, loc=(x + random.uniform(-.03, .03), y + random.uniform(-.03, .03), k * .125), rot=(0, 0, random.random() * 3), sc=.95) for k in range(n)]
def t_sparks():
    view(14, 4.7, 1.05, exp=.0); build(things.rock, loc=(1.35, .5, 0), sc=.86); build(things.leaf, loc=(-1.55, .5, 0), sc=.9); build(things.fire, loc=(-.35, -.2, 0), sc=1.05); build(things.water, loc=(.75, -.65, 0), sc=.72)
def t_dragon(): view(20, 3.45, .86, n=128); build(things.dragon)
def t_bazaar(): view(22, 5.1, 1.0); build(things.stall, 2, loc=(0, .4, 0), sc=1.5); build(things.stall, 0, loc=(-1.42, -.35, 0), sc=1.12, rot=(0, 0, .25)); build(things.stall, 7, loc=(1.42, -.35, 0), sc=1.12, rot=(0, 0, -.25))
def t_pool():
    view(26, 4.75, .72, world=.5, floor=-.2); B = [(246, 190, 32), (34, 86, 190), (214, 48, 50)]; w = mat("#fff8ea", .06, coat=1); bk = mat("#14121c", .06, coat=1); F = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"; box(0, 0, -.1, 4.5, 2.9, .2, mat("#0f7f86", .96, bump=.35, bscale=45), .05)
    def bl(x, y, c, t, stripe=False):
        m = mat(c, .05, coat=1); o = [ball(0, 0, 0, .68, w if stripe else m, seg=96)]
        if stripe: q = lathe([(.0, -.34)] + [(.6815 * math.cos(a), .6815 * math.sin(a)) for a in [R(-30 + 6 * k) for k in range(11)]] + [(0, .34)], m, 96, 1); o.append(q)
        d = Vector((-.05, -.86, .5)).normalized(); e = cyl(0, 0, .675, .27, .03, w, .262); g = text(t, .32, bk, 0, 0, .692, .003, F); h = group([e, g]); h.rotation_euler = d.to_track_quat("Z", "Y").to_euler(); h.rotation_euler = (R(62), 0, 0); o.append(h); group(o, (x, y, .68), (0, R(8), R(-6)))
    bl(-1.25, .25, "#f5b81a", "1"); bl(.12, -.42, "#c81f2b", "11", True); bl(1.42, .15, "#15131d", "8"); c = tube([(-.6, 1.25, 1.1), (2.6, 1.5, 2.25)], .075, wood("#e0b070", "#c08a48", 2, (1, 1, 1), .25, .8), [.7, 1.1]); tube([(-.66, 1.245, 1.08), (-.6, 1.25, 1.1)], .055, mat("#3f7fd6", .9))
def t_carrom():
    view(40, 4.8, .12, floor=-.2); box(0, 0, -.1, 4.3, 3.1, .2, wood("#f8d79a", "#e6b76c", .8, (1, 9, 1), .18, .9, seed=4, grainbump=.01), .03); fr = wood("#5d3120", "#2a120a", .9, (1, 9, 1), .25, .85); box(0, 1.5, .12, 4.5, .36, .5, fr, .07); box(2.1, -.02, .12, .36, 3.3, .5, fr, .07); cyl(1.55, .93, .004, .42, .01, mat("#050303", 1)); torus(1.55, .93, .005, .43, .025, mat("#3a1d0d", .4)); ink = mat("#2a130a", .5); torus(-.75, .15, 0, 1.05, .012, ink); torus(-.75, .15, 0, .95, .006, ink)
    for x, y, k in ((-.75, .15, "q"), (-1.45, .15, "a"), (-.05, .15, "b"), (-1.1, .76, "b"), (-.4, .76, "a"), (-1.1, -.46, "a"), (-.4, -.46, "b"), (.95, .25, "a")): build(pieces.carrom, "c", k, loc=(x, y, 0), sc=.7)
    build(pieces.carrom, "c", "s", loc=(.75, -.85, 0), sc=1.0)
def t_bowling():
    view(14, 4.9, 1.1, world=.5); w = mat("#fffaf2", .14, coat=1); [build(boards.pin, loc=(x, y, 0), sc=1.12, rot=(0, t, 0)) for x, y, t in ((.0, .5, 0), (-.95, 1.0, 0), (.95, 1.0, 0), (1.5, .2, .30))]; m = mat("#7c2fc8", .08, coat=1); t = m.node_tree; n = t.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = 2.2; n.inputs["Distortion"].default_value = 2.5; r = t.nodes.new("ShaderNodeValToRGB"); r.color_ramp.elements[0].color = hexc("#4a138a"); r.color_ramp.elements[1].color = hexc("#b04af0"); r.color_ramp.elements[0].position = .35; r.color_ramp.elements[1].position = .65; t.links.new(n.outputs[0], r.inputs[0]); t.links.new(r.outputs[0], t.nodes["Principled BSDF"].inputs[0])
    ball(-1.05, -.55, .82, .82, m, seg=96); k = mat("#12041f", .6); [ball(-1.05 + a, -1.18 + c, 1.12 + b, .085, k, (1, 1, 1)) for a, b, c in ((-.12, .12, .05), (.14, .14, .06), (.02, -.14, -.07))]
JOBS = {k[2:]: v for k, v in list(globals().items()) if k.startswith("t_")}
if __name__ == "__main__":
    for a in sys.argv[1:] or JOBS:
        if len(sys.argv) > 1 or not os.path.exists(f"{OUT}/tile_{a}.png"):
            try: JOBS[a](); shoot(f"tile_{a}")
            except Exception as e: import traceback; traceback.print_exc(); print("FAILED", a)

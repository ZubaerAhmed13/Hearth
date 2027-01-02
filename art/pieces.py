import sys; sys.path.insert(0, "/home/claude/art"); from kit import *
import random
def top(size, px=256, el=90, n=64, exp=-.2, key=(-1.7, 2.1, 7), world=.6, shadow=True, ksize=2.6, k=1.0, z=0, rim=True):
    s = fresh(px, px, n, exp, "AgX - Medium High Contrast"); s.world.node_tree.nodes["Background"].inputs[1].default_value = world; lights(k, key, ksize, rim)
    if shadow: catcher(0, 8)
    if el == 90: cam((0, 0, 10), (0, 0, 0), size)
    else: a = math.radians(el); cam((0, -10 * math.cos(a), 10 * math.sin(a) + z), (0, 0, z), size)
    return s
CROWN = [(-.25, -.15), (.25, -.15), (.32, .17), (.15, .03), (0, .24), (-.15, .03), (-.32, .17)]
def draught(name, a, b, king=False, sc=1):
    top(1.24); m = wood(a, b, 5, (1, 7, 1), .3, .8, seed=len(name))
    prof = [(0, 0), (.38, 0), (.38, 0), (.42, .03), (.43, .09), (.42, .15), (.38, .18), (.38, .18), (.335, .18), (.335, .18), (.315, .145), (.315, .145), (.285, .145), (.285, .145), (.265, .18), (.265, .18), (.235, .18), (.235, .18), (.215, .15), (.215, .15), (.1, .135), (0, .13)]
    if king: prof = prof[:-4] + [(.235, .18), (0, .18)]
    lathe(prof, m, 128, 5)
    if king: plate([(x * .92, y * .92) for x, y in CROWN], .05, mat("#ffc23a", .34, metal=.55), .012, .175); [ball(x * .92, y * .92, .215, .03, mat("#ffd66b", .3, metal=.6), seg=20) for x, y in ((-.32, .19), (0, .26), (.32, .19))]
    return shoot(name)
def stone(name, white, seed=0):
    top(1.24, exp=.12 if white else .1, world=.7 if white else .35); m = mat("#efe9dc" if white else "#121216", .22 if white else .38, coat=.5 if white else .1)
    if white: # fine lines of a clam shell
        t = m.node_tree; w = t.nodes.new("ShaderNodeTexWave"); w.inputs["Scale"].default_value = 3.2; w.inputs["Distortion"].default_value = 1.2; w.inputs["Phase Offset"].default_value = seed; c = t.nodes.new("ShaderNodeTexCoord"); mp = t.nodes.new("ShaderNodeMapping"); mp.inputs["Rotation"].default_value = (0, 0, seed * 1.1); r = t.nodes.new("ShaderNodeValToRGB"); r.color_ramp.elements[0].color = hexc("#fbf6ea"); r.color_ramp.elements[1].color = hexc("#f0e6d2"); t.links.new(c.outputs["Object"], mp.inputs[0]); t.links.new(mp.outputs[0], w.inputs[0]); t.links.new(w.outputs[0], r.inputs[0]); t.links.new(r.outputs[0], t.nodes["Principled BSDF"].inputs[0])
    ball(0, 0, .19, .47, m, (1, 1, .40), 96); return shoot(name)
def four(name, col, dark):
    top(1.0, shadow=False, exp=-.2); m = mat(col, .25, coat=.5); lathe([(0, 0), (.44, 0), (.44, 0), (.47, .04), (.47, .12), (.44, .16), (.44, .16), (.36, .16), (.36, .16), (.335, .11), (.335, .11), (0, .11)], m, 128, 5); torus(0, 0, .115, .2, .028, m); plate([(math.cos(math.pi / 2 + k * math.pi / 5) * (.15 if k % 2 == 0 else .065), math.sin(math.pi / 2 + k * math.pi / 5) * (.15 if k % 2 == 0 else .065)) for k in range(10)], .05, m, .014, .1); return shoot(name)
def carrom(name, kind):
    top(1.24, px=192, exp=-.2); cols = {"a": ("#ffdf9c", "#dfae62"), "b": ("#3c2c26", "#1b1210"), "q": ("#d8273a", "#a3152a")}
    if kind == "s":
        m = mat("#fbf7ec", .16, coat=1); b = mat("#1c5fb0", .25, coat=.8); g = mat("#e0a52c", .2, metal=.9); lathe([(0, 0), (.44, 0), (.44, 0), (.47, .03), (.47, .09), (.44, .12), (.44, .12), (0, .12)], m, 128, 4); torus(0, 0, .12, .385, .018, b); torus(0, 0, .12, .33, .009, g)
        plate([(math.cos(math.pi / 2 + k * math.pi / 8) * (.27 if k % 2 == 0 else .12), math.sin(math.pi / 2 + k * math.pi / 8) * (.27 if k % 2 == 0 else .12)) for k in range(16)], .012, b, .003, .117); cyl(0, 0, .13, .06, .01, g); return shoot(name)
    m = wood(*cols[kind], 6, (1, 8, 1), .3, .8) if kind != "q" else mat(cols[kind][0], .25, coat=.9)
    lathe([(0, 0), (.42, 0), (.42, 0), (.46, .03), (.47, .08), (.46, .13), (.42, .16), (.42, .16), (.37, .16), (.37, .16), (.35, .125), (.35, .125), (.31, .125), (.31, .125), (.29, .16), (.29, .16), (.22, .16), (.22, .16), (.20, .12), (.20, .12), (.15, .12), (.15, .12), (.13, .155), (.08, .165), (0, .165)], m, 128, 4); return shoot(name)
def pawn(name, col): # ludo and the bazaar
    top(1.6, px=224, el=34, exp=-.25, key=(-2.2, -2.6, 7), z=.5, ksize=2.0); m = mat(col, .22, coat=.9)
    lathe([(0, 0), (.40, 0), (.40, 0), (.43, .05), (.41, .11), (.34, .14), (.34, .14), (.30, .2), (.19, .36), (.135, .54), (.13, .62), (.13, .62), (.21, .64), (.225, .675), (.21, .71), (.13, .73), (.13, .73)], m, 96, 7); ball(0, 0, .88, .21, m); return shoot(name)
PIPS = {1: [(0, 0)], 2: [(-1, 1), (1, -1)], 3: [(-1, 1), (0, 0), (1, -1)], 4: [(-1, 1), (1, 1), (-1, -1), (1, -1)], 5: [(-1, 1), (1, 1), (0, 0), (-1, -1), (1, -1)], 6: [(-1, 1), (1, 1), (-1, 0), (1, 0), (-1, -1), (1, -1)]}
def die(name, n, col, pip):
    top(1.36, px=212, exp=-.1); m = mat(col, .18, coat=.9, sub=.1); b = box(0, 0, .5, 1, 1, 1, m, .13); d = b.modifiers["b"]; d.segments = 8; p = mat(pip, .35)
    for x, y in PIPS[n]: # hollows
        c = ball(x * .26, y * .26, 1.045, .105, p, seg=32); c.scale = (1, 1, 1); c.hide_render = True; o = b.modifiers.new("h", "BOOLEAN"); o.object = c; o.operation = "DIFFERENCE"; o.solver = "EXACT"; o.material_mode = "TRANSFER"
    return shoot(name)
def chip(name, col, pale="#f6f0e2"):
    top(1.24, px=192); a = mat(col, .4, coat=.3); b = mat(pale, .4, coat=.3); lathe([(0, 0), (.45, 0), (.45, 0), (.47, .02), (.47, .1), (.45, .12), (.45, .12), (0, .12)], a, 128, 4)
    for k in range(8):
        t = k * math.pi / 4; q = [(math.cos(t + d) * r, math.sin(t + d) * r) for r, ds in ((.474, (-.15, -.075, 0, .075, .15)), (.37, (.15, .075, 0, -.075, -.15))) for d in ds]; plate(q, .126, b, .002, 0)
    torus(0, 0, .12, .335, .008, b); torus(0, 0, .12, .23, .008, b); plate([(0, .17), (.11, 0), (0, -.17), (-.11, 0)], .02, b, .005, .112); return shoot(name)
def bone(name, back=False):
    s = top(2.3, px=460, exp=-.05); s.render.resolution_y = 260; m = mat("#fdf0cf", .2, coat=.8, sub=.15) if not back else wood("#5a3a26", "#33200f", 5, (1, 7, 1), .3, .7); b = box(0, 0, .17, 1.96, .98, .34, m, .09); b.modifiers["b"].segments = 6
    if back: plate([(-.5, 0), (0, .28), (.5, 0), (0, -.28)], .02, mat("#ffc23a", .36, metal=.5), .005, .33)
    else:
        g = box(0, 0, .35, .035, .78, .06, mat("#9d875a", .5), 0); g.hide_render = True; o = b.modifiers.new("h", "BOOLEAN"); o.object = g; o.operation = "DIFFERENCE"; o.solver = "EXACT"; o.material_mode = "TRANSFER"; ball(0, 0, .335, .055, mat("#ffc23a", .3, metal=.6), (1, 1, .5), 32)
    return shoot(name)
JOBS = {"dr_a": lambda: draught("dr_a", "#c23a26", "#8f1f14"), "dr_ak": lambda: draught("dr_ak", "#c23a26", "#8f1f14", True), "dr_b": lambda: draught("dr_b", "#f9dca0", "#dfae66"), "dr_bk": lambda: draught("dr_bk", "#f9dca0", "#dfae66", True), "go_b": lambda: stone("go_b", False), **{f"go_w{i}": (lambda i=i: stone(f"go_w{i}", True, i * 1.9)) for i in range(3)},
  "four0": lambda: four("four0", "#ffc61a", ""), "four1": lambda: four("four1", "#e8382c", ""), **{f"ca_{k}": (lambda k=k: carrom(f"ca_{k}", k)) for k in "abqs"},
  **{f"pw{i}": (lambda i=i, c=c: pawn(f"pw{i}", c)) for i, c in enumerate(["#e0263c", "#168a52", "#f2a90f", "#2468d8", "#8a3fd1", "#12a7a0"])}, **{f"die{c}{n}": (lambda c=c, n=n: die(f"die{c}{n}", n, "#fdf2d6" if c == "w" else "#c8281e", "#1b1830" if c == "w" else "#fff6e0")) for c in "wr" for n in range(1, 7)},
  **{f"chip{i}": (lambda i=i, c=c: chip(f"chip{i}", c)) for i, c in enumerate(["#c8281e", "#1f58b8", "#18784a", "#1d1b28", "#e0a21a"])}, "bone": lambda: bone("bone"), "boneb": lambda: bone("boneb", True)}
if __name__ == "__main__":
    for a in sys.argv[1:] or JOBS:
        if not (len(sys.argv) < 2 and os.path.exists(f"{OUT}/{a}.png")): JOBS[a]()

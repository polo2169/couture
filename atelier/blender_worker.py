"""Blender background entry point. Draft coordinates in cm, Blender physics in metres."""
import bisect
import json
import math
from pathlib import Path
import sys

# Along each dart-closed quarter panel, keep enough edges to resolve pleats.
COLS = 20
ROWS = 22
FRAMES = 32


def _width_at(panel, depth):
    """Outer intersection of a horizontal line with the true stitching contour."""
    outline = panel["seam"]
    hits = []
    for a, b in zip(outline, outline[1:] + outline[:1]):
        if min(a[1], b[1]) - 1e-6 <= depth <= max(a[1], b[1]) + 1e-6:
            if abs(b[1] - a[1]) < 1e-6:
                hits.extend([a[0], b[0]])
            else:
                hits.append(a[0] + (b[0] - a[0]) * (depth - a[1]) / (b[1] - a[1]))
    if not hits:
        raise ValueError("Panneau sans intersection horizontale.")
    return max(hits)


def _row(panel, depth):
    width = _width_at(panel, depth)
    darts = []
    pleats = []
    for mark in panel.get("marks", []):
        pts = mark.get("points", [])
        if len(pts) < 3:
            continue
        if mark["type"] == "dart" and pts[1][1] > depth:
            remaining = 1 - depth / pts[1][1]
            center = pts[1][0]
            darts.append((center + (pts[0][0] - center) * remaining,
                          center + (pts[-1][0] - center) * remaining))
        elif mark["type"] == "pleat":
            pleats.append(sorted((pts[0][0], pts[1][0], pts[-1][0])))
    # Project out the dart take-up. Its closure becomes a sewn shape in the
    # outer shell. Internal dart allowances aren't layers in this simulation.
    def sewn_x(x):
        return x - sum(max(0, min(x, b) - a) for a, b in darts)

    return sewn_x(width), [tuple(sewn_x(x) for x in tri) for tri in pleats]


def _fold_x(x, pleats, height):
    """Map material distance to an initial knife fold, keeping the rest panel flat."""
    folded = x
    lift = 0.0
    for a, mid, b in pleats:
        if b <= a or min(mid - a, b - mid) <= 0:
            continue
        uptake = b - a
        if x >= b:
            folded -= uptake * (1 - height * 0.20)
        elif x > a:
            local = (x - a) / (b - a)
            rel = (x - a) / (mid - a) if x < mid else (b - x) / (b - mid)
            fold_position = -(mid - a) * rel + uptake * height * 0.20 * local
            folded += fold_position - (x - a)
            lift += (0.16 + height * 0.45) * math.sin(math.pi * local)
    return folded, lift


def _ellipse_table(ratio):
    """Arc-distance to angle on an ellipse, so a panel width stays in centimetres."""
    count = 256
    arcs = [0.0]
    for i in range(count):
        theta = (i + 0.5) * math.tau / count
        speed = math.hypot(ratio * math.cos(theta), math.sin(theta))
        arcs.append(arcs[-1] + speed * math.tau / count)
    return arcs


def _locate(ratio, table, circumference, u, lift=0.0):
    target = (u % 1) * table[-1]
    n = min(len(table)-2, max(0, bisect.bisect_right(table, target)-1))
    frac = (target - table[n]) / (table[n+1] - table[n])
    theta = math.tau * (n + frac) / (len(table)-1)
    radius = circumference / table[-1]
    return (ratio * radius + lift) * math.sin(theta), (radius + lift) * math.cos(theta)


def _convert(x, y, z):
    # View space: X right, Y up, Z front. Blender: Z up, front toward -Y.
    return x/100, -z/100, y/100


def _initial(data, material_uvs=None):
    panels = {p["id"]: p for p in data["panels"] if p["id"] in ("front", "back")}
    length = float(data["bodyLength"])
    hip_depth = float(data["measures"].get("hipDepth", 20))
    # Duplicate boundaries support separate flat pattern rest shapes connected
    # by Blender sewing springs. Every quarter uses its own cutting geometry.
    vertices, planar, faces, springs, uvs = [], [], [], [], []
    quarters = [("front", 1), ("back", -1), ("back", 1), ("front", -1)]
    offsets, grid = [], []
    for panel_id, direction in quarters:
        panel = panels[panel_id]
        marking = _row(panel, 0)
        # Include folds and their crests even if the uniform grid misses them.
        splits = {i / COLS for i in range(COLS+1)}
        for a, mid, b in marking[1]:
            splits.update(v/marking[0] for v in (a, mid, b) if 0 < v < marking[0])
        columns = sorted(splits)
        offsets.append(len(vertices))
        grid.append(len(columns))
        for j in range(ROWS+1):
            v = j / ROWS
            depth = length * v
            ratio = 1.40 + 0.08 * min(1, depth / max(hip_depth, 1))
            arcs = _ellipse_table(ratio)
            front, fp = _row(panels["front"], depth)
            back, bp = _row(panels["back"], depth)
            front_folded = _fold_x(front, fp, v)[0]
            back_folded = _fold_x(back, bp, v)[0]
            circumference = 2 * (front_folded + back_folded)
            raw, folds = (front, fp) if panel_id == "front" else (back, bp)
            start = (0 if direction == 1 else 1) if panel_id == "front" else 0.5
            for k, t in enumerate(columns):
                x_flat = raw * t
                # Pattern coordinates survive sewing, dart closing and cloth
                # folds, so the print retains its grain and scale in cm.
                if material_uvs is not None:
                    material_uvs.extend((round(direction * x_flat, 5), round(-depth, 5)))
                x_arc, lift = _fold_x(x_flat, folds, v)
                u = start + direction * x_arc / circumference
                # Open the slit slightly and avoid perfectly coincident seam edges.
                slit = data.get("slitHeight", 0)
                if slit and panel_id == "back" and depth > length-slit:
                    taper = (depth - length + slit) / slit
                    u += direction * 0.006 * taper * (1-t)**4
                x, z = _locate(ratio, arcs, circumference, u, lift)
                vertices.append(_convert(x, -depth, z))
                planar.append((x_flat/100, 0, -depth/100))
                uvs.extend([round(u, 6), round(v, 6)])
                if j and k:
                    end = len(vertices) - 1
                    a = end - len(columns) - 1
                    quad = (a, end-1, end, a+1)
                    faces.append(quad if direction == 1 else tuple(reversed(quad)))
    pin, hems = [], []
    for i, offset in enumerate(offsets):
        cols = grid[i]
        pin.extend(range(offset, offset + cols))
        hems.extend(range(offset + ROWS*cols, offset + (ROWS+1)*cols))
    # Connected pairs: two side seams, front fold and centre back, optionally slit.
    for j in range(ROWS+1):
        starts = [off + j*cols for off, cols in zip(offsets,grid)]
        ends = [first + cols - 1 for first, cols in zip(starts,grid)]
        springs.extend([(ends[0], ends[1]), (ends[2], ends[3]), (starts[3], starts[0])])
        if not data.get("slitHeight") or length*j/ROWS <= length - data["slitHeight"]:
            springs.append((starts[1], starts[2]))
    return vertices, planar, faces, springs, pin, hems, uvs


def _body(bpy, measures):
    hip_y = float(measures.get("hipDepth", 20))
    waist = float(measures.get("waist", 72))
    hip = float(measures.get("hip", 96))
    rows = [(6, waist*1.04), (2, waist*1.005), (0, waist)]
    for j in range(1, 13):
        f = j / 12
        smooth = f*f*(3-2*f)
        rows.append((-hip_y*f, waist + (hip-waist)*smooth))
    rows.extend([(-hip_y*1.25,hip*0.985), (-hip_y*1.65,hip*0.91), (-hip_y*2.3,hip*0.74)])
    vertices, faces = [], []
    count = 48
    for j, (y, circ) in enumerate(rows):
        ratio = 1.40 + 0.08*min(1, max(0,-y/hip_y))
        arcs = _ellipse_table(ratio)
        for k in range(count):
            x,z = _locate(ratio, arcs, circ, k/count)
            vertices.append(_convert(x,y,z))
            if j:
                a = (j-1)*count+k
                b = (j-1)*count+(k+1)%count
                faces.append((a,a+count,b+count,b))
    faces.append(tuple(range(count)))
    faces.append(tuple(reversed(range(len(vertices)-count,len(vertices)))))
    mesh = bpy.data.meshes.new("Collision du mannequin")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Bassin", mesh)
    bpy.context.collection.objects.link(obj)
    obj.modifiers.new("Corps", "COLLISION")
    obj.collision.thickness_outer = 0.0015


def simulate(data):
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    _body(bpy, data["measures"])
    material_uvs = []
    verts, flat, quads, springs, waist, hem, uvs = _initial(data, material_uvs)
    mesh = bpy.data.meshes.new("Surfaces cousues")
    mesh.from_pydata(verts, springs, quads)
    mesh.update()
    obj = bpy.data.objects.new("Jupe coton", mesh)
    bpy.context.collection.objects.link(obj)
    obj.shape_key_add(name="Placement")
    paper = obj.shape_key_add(name="Pièces à plat")
    for v, coord in zip(paper.data, flat):
        v.co = coord
    group = obj.vertex_groups.new(name="Taille maintenue")
    group.add(waist, 1.0, "REPLACE")
    cloth = obj.modifiers.new("Tissu du patron", "CLOTH")
    props = cloth.settings
    props.rest_shape_key = paper
    props.vertex_group_mass = group.name
    props.use_sewing_springs = True
    props.sewing_force_max = 12
    props.quality = 7
    # Blender assigns a mass to each vertex. Stiffness is an indicative
    # mapping for woven fabrics, relative to the original cotton calibration.
    physical = data.get("physics", {"weight": 165, "stretch": 3, "suppleness": 3})
    area = sum(poly.area for poly in mesh.polygons)
    props.mass = max(0.00001, physical["weight"] / 1000 * area / len(verts))
    resistance = 104 / (1 + physical["stretch"])
    props.tension_stiffness = resistance
    props.compression_stiffness = resistance
    props.shear_stiffness = resistance * (14 / 26)
    props.bending_stiffness = 0.025 * 3 ** (3 - physical["suppleness"])
    cloth.collision_settings.distance_min = 0.002
    cloth.collision_settings.collision_quality = 3
    cloth.collision_settings.use_self_collision = True
    cloth.collision_settings.self_distance_min = 0.001
    sc.frame_end = FRAMES
    for frame in range(1, FRAMES+1):
        sc.frame_set(frame)
        obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    final = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    positions = []
    for v in final.vertices:
        x, y, z = v.co
        if any(not math.isfinite(a) or abs(a)>3 for a in (x,y,z)):
            raise ValueError("Simulation instable.")
        positions.extend([round(100*x,4), round(100*z,4), round(-100*y,4)])
    final.calc_loop_triangles()
    indices = [i for tri in final.loop_triangles for i in tri.vertices]
    return {"positions":positions,"indices":indices,"uvs":uvs,"materialUVs":material_uvs,
            "waistIndices":sorted(waist,key=lambda i:uvs[2*i]),
            "hemIndices":sorted(hem,key=lambda i:uvs[2*i])}


if __name__ == "__main__":
    source, dest = map(Path, sys.argv[sys.argv.index("--")+1:])
    dest.write_text(json.dumps(simulate(json.loads(source.read_text())), allow_nan=False, separators=(",",":")))

"""Prepare display forms from the CC0 Blender Studio Human Base Meshes 1.4.1.

    blender -b human_base_meshes_bundle.blend -P scripts/build-mannequin-bases.py

Coordinates in the saved asset are 0.01 cm integers, Y up, Z forward. The arm
blend weights follow the deltoid. The display head grows out of the body's cut
neck ring, so it remains closed when the mannequin is viewed from below.
"""

import base64
import json
import math
import sys
from array import array
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Landmarks measured on the source, before moving its soles to y=0.
LANDMARKS = {
    "male": {
        "ankle": 7.8,
        "knee": 46,
        "thigh": 72,
        "crotch": 75.84,
        "hip": 84.2,
        "highHip": 93.4,
        "waist": 105.1,
        "underBust": 114.3,
        "chest": 119.7,
        "upperBust": 121.35,
        "underarm": 121.7,
        "shoulder": 135.2,
        "neckBase": 142.5,
        "neck": 145.1,
        "chin": 147.1,
        "shoulderX": 19.4,
        "elbow": 108.0,
        "wrist": 89.8,
        "cut": 144.3,
        "close": 12,
    },
    "female": {
        "ankle": 7.4,
        "knee": 44.4,
        "thigh": 73.0,
        "crotch": 76.03,
        "hip": 84.1,
        "highHip": 93.2,
        "waist": 105.2,
        "underBust": 113.2,
        "chest": 119.4,
        "upperBust": 121.35,
        "underarm": 121.9,
        "shoulder": 133.8,
        "neckBase": 139.0,
        "neck": 141.7,
        "chin": 143.1,
        "shoulderX": 16.8,
        "elbow": 105.8,
        "wrist": 86.4,
        "cut": 140.8,
        "close": 12,
    },
}


def smooth(t):
    t = max(0, min(1, t))
    return t * t * (3 - 2 * t)


def blend(a, b, t):
    return tuple(p + t * (q - p) for p, q in zip(a, b))


def encode(data, code):
    values = array(code, data)
    if sys.byteorder != "little":
        values.byteswap()
    return base64.b64encode(values.tobytes()).decode("ascii")


def read_blender(gender):
    import bpy

    data = bpy.data.objects["GEO-body_" + gender + "_realistic"].data
    data.calc_loop_triangles()
    return [v.co[:] for v in data.vertices], [
        tri.vertices[:] for tri in data.loop_triangles
    ]


def cut_head(vertices, faces, cut):
    kept, polys, intersections, border = [], [], {}, {}
    original = {}

    def keep(i):
        if i not in original:
            original[i] = len(kept)
            kept.append(vertices[i])
        return original[i]

    def split(i, j):
        edge = tuple(sorted((i, j)))
        if edge not in intersections:
            a, b = vertices[i], vertices[j]
            intersections[edge] = len(kept)
            kept.append(blend(a, b, (cut - a[1]) / (b[1] - a[1])))
        return intersections[edge]

    for triangle in faces:
        clipped, boundary = [], []
        for i, j in zip(triangle, triangle[1:] + triangle[:1]):
            if vertices[i][1] <= cut:
                clipped.append(keep(i))
            if (vertices[i][1] <= cut) != (vertices[j][1] <= cut):
                k = split(i, j)
                clipped.append(k)
                boundary.append(k)
        polys.extend(
            (clipped[0], clipped[n - 1], clipped[n]) for n in range(2, len(clipped))
        )
        if len(boundary) == 2:
            a, b = boundary
            border.setdefault(a, []).append(b)
            border.setdefault(b, []).append(a)
    ring = [next(iter(border))]
    while True:
        k = next(i for i in border[ring[-1]] if len(ring) < 2 or i != ring[-2])
        if k == ring[0]:
            break
        ring.append(k)
    assert len(ring) == len(border)
    return kept, polys, ring


def spline(rows, u):
    i = next((i for i in range(len(rows) - 1) if u <= rows[i + 1][0]), len(rows) - 2)
    a, b = rows[i : i + 2]
    left, right = rows[max(0, i - 1)], rows[min(len(rows) - 1, i + 2)]
    t = (u - a[0]) / (b[0] - a[0])
    out = []
    for k in range(1, len(a)):
        dl = (b[k] - left[k]) / (b[0] - left[0]) * (b[0] - a[0])
        dr = (right[k] - a[k]) / (right[0] - a[0]) * (b[0] - a[0])
        out.append(
            a[k] + smooth(t) * (b[k] - a[k]) + t * (1 - t) * ((1 - t) * dl - t * dr)
        )
    return out


def make_head(points, faces, ring, top):
    base = [points[i] for i in ring]
    cut = base[0][1]
    xmin, xmax = min(p[0] for p in base), max(p[0] for p in base)
    zmin, zmax = min(p[2] for p in base), max(p[2] for p in base)
    cx, cz = (xmin + xmax) / 2, (zmin + zmax) / 2
    rx, rz = (xmax - xmin) / 2, (zmax - zmin) / 2
    start = math.atan2((base[0][0] - cx) / rx, (base[0][2] - cz) / rz)
    # The chin sits lower at the front than it does beneath the ears.
    # The round cranial dome has vertical tangents at the sides and a horizontal crown.
    scale = (top - cut) / 24
    rows = [
        (0, rx, cz - rz, cz + rz, 0),
        (0.06, rx * 0.92, cz - rz + 0.1, cz + rz + 0.38, 0),
        (0.12, 4.85 * scale, cz - 5.35 * scale, cz + 7.25 * scale, -0.62 * scale),
        (0.20, 5.2 * scale, cz - 5.9 * scale, cz + 9.02 * scale, -2.35 * scale),
        (0.29, 6.25 * scale, cz - 7.0 * scale, cz + 9.55 * scale, -1.55 * scale),
        (0.40, 7.15 * scale, cz - 8.4 * scale, cz + 9.95 * scale, -0.45 * scale),
        (0.56, 7.95 * scale, cz - 9.2 * scale, cz + 10.25 * scale, 0),
        (0.70, 7.95 * scale, cz - 9.35 * scale, cz + 9.95 * scale, 0),
    ]
    last = ring
    # Positive angle goes from +Z to +X; angle then height winds outwards.
    area = sum(p[2] * q[0] - q[2] * p[0] for p, q in zip(base, base[1:] + base[:1]))
    perimeter = [0.0]
    for p, q in zip(base, base[1:] + base[:1]):
        perimeter.append(
            perimeter[-1] + math.hypot((q[0] - p[0]) / rx, (q[2] - p[2]) / rz)
        )
    previous = [s / perimeter[-1] for s in perimeter]
    count = 48
    regular = [i / count for i in range(count + 1)]
    angles = [start + (1 if area > 0 else -1) * f * 2 * math.pi for f in regular[:-1]]
    for row in range(1, 25):
        u = row / 25
        if u <= 0.70:
            w, back, front, jaw = spline(rows, u)
        else:
            cap = (u - 0.7) / 0.3 * math.pi / 2
            w = rows[-1][1] * math.cos(cap)
            z0 = (rows[-1][2] + rows[-1][3]) * 0.5
            dz = (rows[-1][3] - rows[-1][2]) * 0.5 * math.cos(cap)
            back, front, jaw = z0 - dz, z0 + dz, 0
        level = cut + (top - cut) * (u if u <= 0.7 else 0.7 + 0.3 * math.sin(cap))
        nxt = []
        for f, a in zip(regular[:-1], angles):
            c = math.cos(a)
            z = (back + front) * 0.5 + (front - back) * 0.5 * c
            p = (cx + w * math.sin(a), level + jaw * max(0, c) ** 2, z)
            # Keep the contour and tangent of the real neck at the first ring.
            if u < 0.15:
                sample = next(
                    j for j in range(len(base)) if f <= perimeter[j + 1] / perimeter[-1]
                )
                delta = (f * perimeter[-1] - perimeter[sample]) / (
                    perimeter[sample + 1] - perimeter[sample]
                )
                pt = blend(base[sample], base[(sample + 1) % len(base)], delta)
                residue = 1 - smooth(u / 0.15)
                p = (
                    p[0] + residue * (pt[0] - cx - rx * math.sin(a)),
                    p[1],
                    p[2] + residue * (pt[2] - cz - rz * c),
                )
            nxt.append(len(points))
            points.append(p)
        # Stitch the irregular cross-section to 48 uniformly sampled meridians.
        i = j = 0
        while i < len(last) or j < count:
            if i < len(last) and (j == count or previous[i + 1] <= regular[j + 1]):
                tri = (last[i], last[(i + 1) % len(last)], nxt[j % count])
                i += 1
            else:
                tri = (last[i % len(last)], nxt[(j + 1) % count], nxt[j])
                j += 1
            faces.append(tri if area > 0 else tri[::-1])
        last, previous = nxt, regular
    apex = len(points)
    points.append((cx, top, (rows[-1][2] + rows[-1][3]) * 0.5))
    for i, k in enumerate(last):
        tri = (k, last[(i + 1) % len(last)], apex)
        faces.append(tri if area > 0 else tri[::-1])


def arm_weight(x, y, l):
    # Below the axilla the arm's contour is disconnected from the trunk.
    # Above it fade towards the clavicle. Values at either edge are constant.
    distance = l["underarm"] - y
    if distance >= 0:
        cutoff = l["shoulderX"] * 0.91 + min(distance, 42) * 0.24
        return float(x > cutoff and y > l["crotch"] - 13)
    width = max(0.01, 2 * (y - l["underarm"]) / 7)
    t = (x - (l["shoulderX"] * 0.91 - width)) / (width * 2)
    return smooth(t) * (1 - smooth((y - l["shoulder"] - 2) / 6))


def shoulder_weights(points, faces, l):
    neighbors = [set() for _ in points]
    for tri in faces:
        for i, j in zip(tri, tri[1:] + tri[:1]):
            neighbors[i].add(j)
            neighbors[j].add(i)
    cap = l["underarm"] - 4
    below = {i for i, p in enumerate(points) if p[1] < cap}
    weights = [arm_weight(abs(x), y, l) for x, y, z in points]
    anchors = set(below)
    # The arms and trunk are distinct surface components below the axilla.
    # Using topology here avoids stretching the medial arm across the chest.
    while below:
        seed = below.pop()
        todo = [seed]
        group = [seed]
        while todo:
            for i in neighbors[todo.pop()]:
                if i in below:
                    below.remove(i)
                    group.append(i)
                    todo.append(i)
        center = abs(sum(points[i][0] for i in group) / len(group))
        arm = float(center > l["shoulderX"])
        for i in group:
            weights[i] = arm
    for i, (x, y, z) in enumerate(points):
        if i in anchors:
            continue
        if abs(x) < l["shoulderX"] * 0.56 or y > l["shoulder"] + 5:
            anchors.add(i)
            weights[i] = 0.0
        elif abs(x) > l["shoulderX"] + 4 and y < l["shoulder"]:
            anchors.add(i)
            weights[i] = 1.0
    free = [
        (i, [(j, 1 / max(0.01, math.dist(points[i], points[j]))) for j in neighbors[i]])
        for i in range(len(points))
        if i not in anchors
    ]
    for _ in range(60):
        avg = [
            sum(weights[j] * w for j, w in adj) / sum(w for j, w in adj)
            for i, adj in free
        ]
        for value, (i, _) in zip(avg, free):
            weights[i] = value
    return weights


def straighten(raw, l, w=None):
    x, y, z = raw
    side, xx = (1 if x >= 0 else -1), abs(x)
    if w is None:
        w = arm_weight(xx, y, l)
    # Relax the distal fingers toward the palm while retaining each digit.
    curl = smooth((l["wrist"] - 6 - y) / 11) * w
    xx -= 1.8 * curl
    y += 0.55 * curl
    angle = l["close"] * math.pi / 180 * w
    px, py = l["shoulderX"], l["shoulder"]
    x1, y1 = xx - px, y - py
    xx, y = (
        px + x1 * math.cos(angle) + y1 * math.sin(angle),
        py - x1 * math.sin(angle) + y1 * math.cos(angle),
    )
    # Narrow the base model's spread stance, preserving its medial thigh seam.
    stance = smooth((l["crotch"] - y) / (l["crotch"] - l["ankle"])) * (1 - w)
    xx -= stance * (4.4 if l["shoulderX"] > 18 else 1.6)
    # Bring the outward pointing toes a little closer to the sagittal plane.
    foot = smooth((l["ankle"] - y) / l["ankle"]) * (1 - w)
    theta = (0.16 if l["shoulderX"] > 18 else 0.08) * foot
    ankle = 13 if l["shoulderX"] > 18 else 11
    xx, z = (
        ankle + (xx - ankle) * math.cos(theta) - (z + 4) * math.sin(theta),
        -4 + (xx - ankle) * math.sin(theta) + (z + 4) * math.cos(theta),
    )
    return (side * xx, y, z), w


def cross_sections(points, faces, y):
    # Each edge intersection occurs on exactly two triangles of this closed mesh.
    graph, intersections = {}, {}
    for tri in faces:
        cuts = []
        for i, j in zip(tri, tri[1:] + tri[:1]):
            a, b = points[i], points[j]
            if (a[1] <= y) == (b[1] <= y):
                continue
            edge = tuple(sorted((i, j)))
            cuts.append(edge)
            if edge not in intersections:
                intersections[edge] = blend(a, b, (y - a[1]) / (b[1] - a[1]))
        if cuts:
            a, b = cuts
            graph.setdefault(a, []).append(b)
            graph.setdefault(b, []).append(a)
    loops = []
    while graph:
        first = next(iter(graph))
        edge = first
        path = []
        while edge in graph:
            path.append(intersections[edge])
            candidates = graph.pop(edge)
            edge = next((k for k in candidates if k in graph), first)
        if len(path) > 2:
            loops.append(path)
    return sorted(loops, key=lambda path: sum(p[0] for p in path) / len(path))


def dimensions(loop, key, y):
    lo = [min(p[i] for p in loop) for i in (0, 2)]
    hi = [max(p[i] for p in loop) for i in (0, 2)]
    fl = lambda x: round(x, 4)
    return {
        "key": key,
        "y": fl(y),
        "circumference": fl(
            sum(math.dist(p, q) for p, q in zip(loop, loop[1:] + loop[:1]))
        ),
        "cx": fl((lo[0] + hi[0]) / 2),
        "cz": fl((lo[1] + hi[1]) / 2),
        "rx": fl((hi[0] - lo[0]) / 2),
        "rz": fl((hi[1] - lo[1]) / 2),
    }


def make(gender, verts, faces):
    l = LANDMARKS[gender]
    raw = [(x * 100, z * 100, -y * 100) for x, y, z in verts]
    floor = min(p[1] for p in raw)
    crown = max(p[1] for p in raw)
    points, faces, ring = cut_head(raw, faces, l["cut"])
    make_head(points, faces, ring, crown)
    original = points
    weights = shoulder_weights(original, faces, l)
    points = [straighten(p, l, w)[0] for p, w in zip(original, weights)]
    points = [(x, y - floor, z) for x, y, z in points]
    levels = {
        k: round(l[k] - floor, 4)
        for k in (
            "ankle",
            "knee",
            "thigh",
            "crotch",
            "hip",
            "highHip",
            "waist",
            "underBust",
            "chest",
            "upperBust",
            "underarm",
            "shoulder",
            "neckBase",
            "neck",
            "chin",
        )
    }
    levels.update(floor=0, crown=round(crown - floor, 4))
    torso, legs, arms = [], [], []
    for k in (
        "ankle",
        "knee",
        "thigh",
        "hip",
        "highHip",
        "waist",
        "underBust",
        "chest",
        "upperBust",
        "neck",
    ):
        y = levels[k]
        loops = cross_sections(points, faces, y)
        if k in ("ankle", "knee", "thigh"):
            loops = [
                path
                for path in loops
                if min(p[0] for p in path) > 0 and min(p[0] for p in path) < 20
            ]
            legs.append(dimensions(max(loops, key=len), k, y))
        else:
            loop = next(
                path
                for path in loops
                if min(p[0] for p in path) < 0 < max(p[0] for p in path)
            )
            torso.append(dimensions(loop, k, y))
    joints = {"shoulder": [l["shoulderX"], levels["shoulder"], -0.1]}
    for key, raw_y in [
        ("wrist", l["wrist"]),
        ("elbow", l["elbow"]),
        ("biceps", (l["elbow"] + l["shoulder"]) / 2 - 3),
    ]:
        raw_path = cross_sections(original, faces, raw_y)[-1]
        section = dimensions(raw_path, key, raw_y)
        local, _ = straighten((section["cx"], raw_y, section["cz"]), l)
        y = local[1] - floor
        arm_loops = [
            p for p in cross_sections(points, faces, y) if min(v[0] for v in p) > 0
        ]
        ring = max(arm_loops, key=lambda p: sum(v[0] for v in p) / len(p))
        arm = dimensions(ring, key, y)
        arms.append(arm)
        if key in ("elbow", "wrist"):
            joints[key] = [arm["cx"], arm["y"], arm["cz"]]
    body = {
        "levels": levels,
        "torso": torso,
        "legs": legs,
        "arms": arms,
        "joints": joints,
    }
    regions = [
        1 if w >= 0.5 else 2 if original[i][1] < l["crotch"] else 0
        for i, w in enumerate(weights)
    ]
    # Intersections very close to an original neck vertex may round to the
    # same 0.01 cm point. Weld before packing so normal calculation stays stable.
    coordinates = [tuple(round(n * 100) for n in p) for p in points]
    lookup, keep, remap = {}, [], []
    for i, key in enumerate(coordinates):
        if key not in lookup:
            lookup[key] = len(keep)
            keep.append(i)
        remap.append(lookup[key])
    compact = [tuple(remap[i] for i in tri) for tri in faces]
    result = {
        "source": body,
        "position": encode((n for i in keep for n in coordinates[i]), "h"),
        "triangles": encode(
            (i for tri in compact if len(set(tri)) == 3 for i in tri), "H"
        ),
        "armWeight": encode((round(weights[i] * 255) for i in keep), "B"),
        "region": encode((regions[i] for i in keep), "B"),
    }
    if gender == "male":
        # Smooth the adult chest, abdominal and pelvic surface for the child
        # base before taking its own circumferences. A depth delta reuses all
        # vertices, fingers, triangle indices and the continuous head ring.
        neighbors = [set() for _ in points]
        for face in faces:
            for i, j in zip(face, face[1:] + face[:1]):
                neighbors[i].add(j)
                neighbors[j].add(i)
        z = [p[2] for p in points]
        result_arm_weights, weights = weights, []
        for i, (x, y, depth) in enumerate(points):
            torso_weight = smooth((y - levels["crotch"] + 4) / 9) * smooth(
                (levels["neckBase"] - y) / 11
            )
            weights.append(
                torso_weight * (1 - result_arm_weights[i]) * smooth((depth + 6) / 10)
            )
        for _ in range(18):
            z = [
                depth
                + 0.5
                * weights[i]
                * (sum(z[j] for j in neighbors[i]) / len(neighbors[i]) - depth)
                if weights[i]
                else depth
                for i, depth in enumerate(z)
            ]
        delta = [
            max(-127, min(127, round((z[i] - p[2]) * 40))) for i, p in enumerate(points)
        ]
        neutral = [(x, y, depth + q / 40) for (x, y, depth), q in zip(points, delta)]
        calibrated = []
        for ring in torso:
            y = ring["y"]
            loop = next(
                path
                for path in cross_sections(neutral, faces, y)
                if min(p[0] for p in path) < 0 < max(p[0] for p in path)
            )
            calibrated.append(dimensions(loop, ring["key"], y))
        result["childTorso"] = calibrated
        result["childDepth"] = encode((delta[i] for i in keep), "b")
    return result


if __name__ == "__main__":
    for name in ("female", "male"):
        verts, faces = read_blender(name)
        dest = ROOT / "web" / "assets" / ("mannequin-" + name + ".json")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(
            json.dumps(make(name, verts, faces), separators=(",", ":")) + "\n"
        )

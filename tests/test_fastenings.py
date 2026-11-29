import math
import unittest

from atelier.pattern import pattern


def configured(button=None, zipper=None, **settings):
    return {"settings": {"buttons": button is not None, "buttonConfig": button or {},
                         "fly": zipper is not None, "zipConfig": zipper or {}, **settings}}


def by_id(draft):
    return {p["id"]: p for p in draft["pieces"]}


def marks(piece, name):
    return [m for m in piece["marks"] if m["type"] == name]


class FastenerPatternTest(unittest.TestCase):
    def test_decorative_row_is_metric_and_keeps_handedness_on_half_pattern(self):
        button = dict(position="back", orientation="horizontal", count=4, start=11,
                      spacing=2, offset=-3, diameter=1)
        draft = pattern(configured(button))
        pts = draft["fasteners"]["buttons"]["points"]
        self.assertEqual([p["offset"] for p in pts], [-3, -1, 1, 3])
        self.assertEqual({p["depth"] for p in pts}, {11})
        panel = by_id(draft)["back"]
        buttons = marks(panel, "button")
        self.assertEqual([b["points"][0][0] for b in buttons], [3, 1, 1, 3])
        self.assertEqual(sum("gauche" in b["label"] for b in buttons), 2)
        self.assertFalse(any(marks(p, "buttonhole") for p in draft["pieces"]))
        self.assertIn("hook-stand", by_id(draft))

    def test_working_seam_changes_fold_and_includes_independently_oriented_buttonholes(self):
        project = configured(dict(mode="opening", count=4, start=3, spacing=5, diameter=1.3,
                                  holeDirection="horizontal"))
        draft = pattern(project)
        parts = by_id(draft)
        self.assertFalse(parts["front"]["fold"])
        self.assertEqual(parts["front"]["quantity"], 2)
        self.assertTrue(marks(parts["front"], "placket"))
        holes = marks(parts["buttonholes"], "buttonhole")
        studs = marks(parts["button-stand"], "button")
        self.assertEqual(len(holes), len(studs))
        for i, (hole, stud) in enumerate(zip(holes, studs)):
            (x1, y1), (x2, y2) = hole["points"]
            self.assertAlmostEqual(x2-x1, 1.5)
            self.assertEqual(y1, y2)
            self.assertEqual(stud["points"][0], [(x1+x2)/2, y1])
            self.assertAlmostEqual(y1, 3+5*i)
        self.assertNotIn("hook-stand", parts)
        self.assertTrue({"button-stand", "buttonholes"}.issubset(
            {p["pieceId"] for p in draft["layout"]["placements"]}))

    def test_diagonal_inset_placket_and_horizontal_holes(self):
        project = configured(dict(mode="opening", orientation="diagonal", holeDirection="horizontal",
                                  start=10, offset=7, count=3, spacing=4))
        draft = pattern(project)
        b = draft["fasteners"]["buttons"]
        line = marks(by_id(draft)["front"], "placket")[0]["points"]
        for first, second in zip(b["points"], b["points"][1:]):
            self.assertAlmostEqual(math.dist(list(first.values()), list(second.values())), 4, places=4)
        self.assertLess(line[0][1], b["points"][0]["depth"])
        for mark in marks(by_id(draft)["buttonholes"], "buttonhole"):
            (x1,y1),(x2,y2) = mark["points"]
            self.assertAlmostEqual(x2-x1,y2-y1, places=4)
            self.assertAlmostEqual(math.dist(*mark["points"]), 1.4, places=4)
        with self.assertRaisesRegex(ValueError, "Décalez"):
            pattern(configured(dict(mode="opening", position="back", orientation="horizontal", start=8, offset=0)))

    def test_inset_slit_crossing_a_fold_has_handed_transfer_lines(self):
        d = pattern(configured(dict(mode="opening", orientation="horizontal", start=16, offset=-3,
                                    count=3, spacing=3)))
        parts = by_id(d)
        self.assertTrue(parts["front"]["fold"])
        left, right = marks(parts["front"], "placket")
        self.assertIn("gauche",left["label"])
        self.assertIn("droite",right["label"])
        self.assertEqual(left["points"][-1], right["points"][0])
        self.assertEqual(left["points"][-1][0], 0)
        stud = marks(parts["button-stand"],"button")
        self.assertAlmostEqual(stud[-1]["points"][0][1] - stud[0]["points"][0][1], 6)

    def test_reverse_progression_and_matching_local_buttonhole_angle(self):
        for orientation in ("horizontal", "diagonal"):
            config = dict(mode="opening", orientation=orientation, holeDirection="horizontal",
                          start=12, offset=15, count=3, spacing=3, reverse=True)
            d = pattern(configured(config))
            path = d["fasteners"]["buttons"]["points"]
            self.assertTrue(all(p["offset"] > q["offset"] for p,q in zip(path,path[1:])))
            self.assertGreaterEqual(path[-1]["depth"], path[0]["depth"])
            for hole in marks(by_id(d)["buttonholes"], "buttonhole"):
                (x1,y1),(x2,y2) = hole["points"]
                self.assertLess(y2,y1)
                if orientation == "diagonal":
                    self.assertAlmostEqual(x2-x1,y1-y2,places=4)
                else:
                    self.assertEqual(x1,x2)

    def test_side_zip_length_is_walked_along_both_sewing_lines(self):
        for position in ("left", "right", "front", "back"):
            for visible in (False, True):
                with self.subTest(position=position, visible=visible):
                    draft = pattern(configured(zipper=dict(position=position, visible=visible, length=16.5)))
                    parts = by_id(draft)
                    carriers = ["front","back"] if position in ("left","right") else [position]
                    for pid in carriers:
                        path = marks(parts[pid], "zip")[0]["points"]
                        self.assertAlmostEqual(sum(math.dist(a,b) for a,b in zip(path,path[1:])), 16.5, places=4)
                    self.assertEqual("zip-facing" in parts, visible)
                    self.assertEqual("zip-shield" in parts, position == "front")
                    self.assertAlmostEqual(draft["fasteners"]["zip"]["endDepth"], path[-1][1])
                    self.assertEqual(parts["front"]["fold"], position != "front")

    def test_opposite_sides_are_distinct_and_collisions_rejected(self):
        project = configured(dict(position="left", mode="opening"), dict(position="right", length=12))
        draft = pattern(project)
        self.assertTrue(marks(by_id(draft)["front"], "placket"))
        self.assertTrue(marks(by_id(draft)["back"], "zip"))
        bands = [p for p in draft["pieces"] if p["id"].startswith("waistband-")]
        self.assertEqual(len(bands), 2)
        self.assertAlmostEqual(sum(p["seam"][2][1]-3 for p in bands), draft["finishedWaist"])
        project["settings"]["zipConfig"]["position"] = "left"
        with self.assertRaisesRegex(ValueError, "superposent"):
            pattern(project)
        with self.assertRaisesRegex(ValueError, "découpe traverse"):
            pattern(configured(zipper={"length":25}, cut=dict(panel="front",centerY=20,sideY=20)))

    def test_invalid_settings_and_impossible_geometry(self):
        for config in (dict(count=True), dict(count=2.4), dict(spacing=.5,diameter=1.2), dict(position="side"),
                       dict(orientation="radial"), dict(holeDirection=[]), dict(offset=40),
                       dict(start=54,count=3), dict(diameter=float("nan")), dict(reverse=1)):
            with self.subTest(config=config), self.assertRaises(ValueError):
                pattern(configured(config))
        for config in (dict(length=90), dict(visible="false"), dict(position="end")):
            with self.subTest(config=config), self.assertRaises(ValueError):
                pattern(configured(zipper=config))
        with self.assertRaisesRegex(ValueError, "glissière dépasse"):
            pattern(configured(zipper=dict(position="back",length=49), slit=True))

    def test_legacy_projects_keep_zip_waist_button_and_revision_behaviour(self):
        old = pattern({"settings":{"buttons":True}})
        self.assertNotIn("fasteners", old)
        self.assertTrue(marks(by_id(old)["waistband"], "buttonhole"))
        self.assertTrue(marks(by_id(old)["back"], "zip"))
        edited_zip = pattern({"settings":{"buttons":True, "zipConfig":{"position":"left"}, "fly":True}})
        self.assertIsNone(edited_zip["fasteners"]["buttons"])
        self.assertTrue(marks(by_id(edited_zip)["waistband"], "buttonhole"))
        unbanded = pattern({"settings":{"buttons":True, "zipConfig":{}, "fly":True, "waistband":False}})
        self.assertEqual(len(marks(by_id(unbanded)["front"], "button")),1)
        self.assertIn("2 boutons décoratifs", unbanded["supplies"])
        first = pattern(configured(dict(spacing=3)))
        second = pattern(configured(dict(spacing=4)))
        self.assertNotEqual(first["revision"], second["revision"])


if __name__ == "__main__":
    unittest.main()

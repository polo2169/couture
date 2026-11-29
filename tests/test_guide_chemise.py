import unittest

from atelier.guide_chemise import shirt_steps
from atelier.pattern import pattern


class ShirtGuideTests(unittest.TestCase):
    def instructions(self, model=None, **settings):
        project = {"garment": "shirt", "settings": settings}
        if model:
            project["patternId"] = model
        draft = pattern(project)
        steps = shirt_steps(project, draft)
        self.assertEqual(
            {p["id"] for p in draft["pieces"]},
            {piece for step in steps for piece in step["pieces"]},
        )
        return {step["title"]: step for step in steps}

    def test_construction_follows_the_selected_sleeve_and_collar(self):
        classic = self.instructions(pocket=True)
        self.assertIn("Préparer le col à pointes", classic)
        self.assertIn("manches", classic["Essayer et piquer les ourlets"]["text"])
        self.assertNotIn("Monter les poignets", classic)
        for model in ("band-blouse", "overshirt"):
            with self.subTest(model=model):
                guide = self.instructions(model, pocket=True)
                order = list(guide)
                def before(first, second):
                    self.assertLess(order.index(first), order.index(second))
                before("Former le pli du dos", "Prendre le dos entre les empiècements")
                before("Prendre le dos entre les empiècements", "Assembler les épaules")
                before("Poser les poches sur le devant à plat", "Fermer les manches et les côtés")
                before("Border les fentes de poignets", "Monter les manches à plat")
                before("Fermer les manches et les côtés", "Monter les poignets")
                before("Monter les poignets", "Boutonner les poignets")
                if model == "band-blouse":
                    self.assertIn("Préparer le col officier", guide)
                    self.assertNotIn("Préparer le col à pointes", guide)
                    before("Froncer le bas des manches", "Monter les poignets")
                else:
                    self.assertIn("Préparer le col à pointes", guide)
                    self.assertNotIn("Froncer le bas des manches", guide)
                    before("Former les deux plis de chaque manche", "Monter les poignets")

    def test_back_opening_and_decorative_front_follow_the_cut_pieces(self):
        decorative = self.instructions("overshirt", buttonConfig={"mode": "decorative"})
        self.assertEqual(decorative["Border la fente d’encolure"]["pieces"], ["back-yoke", "back"])
        self.assertIn("au milieu dos", decorative["Monter le col à l’encolure"]["text"])
        self.assertIn("demi-cols", decorative["Préparer le col à pointes"]["text"])
        self.assertIn("Boutonner les poignets", decorative)
        guide = self.instructions("overshirt", buttons=False, fly=True,
                                  zipConfig={"position": "back", "visible": False, "length": 5})
        self.assertNotIn("Border la fente d’encolure", guide)
        self.assertEqual(guide["Fermer le milieu dos sous la glissière"]["pieces"], ["back-yoke", "back"])
        order = list(guide)
        self.assertLess(order.index("Poser la glissière invisible au milieu dos"),
                        order.index("Fermer le milieu dos sous la glissière"))
        front = self.instructions("band-blouse", buttons=False)
        self.assertEqual(front["Border la fente d’encolure"]["pieces"], ["front"])
        self.assertIn("au milieu devant", front["Monter le col à l’encolure"]["text"])

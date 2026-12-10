"""Tests du moteur MarketSup.  Lancer : python3 -m unittest discover tests"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import planner  # noqa: E402
from data import PRODUCTS, RECIPES  # noqa: E402

BASE = {"chain": "carrefour", "members": [{"profile": "normal"}], "meals": ["dej", "diner"], "styles": ["eco"]}


def plan(**kw):
    return planner.evaluate({**BASE, **kw})


class DataTests(unittest.TestCase):
    def test_recipes_use_known_products(self):
        for r in RECIPES:
            for pid in r["ing"]:
                self.assertIn(pid, PRODUCTS, f"{r['id']} utilise un produit inconnu : {pid}")

    def test_every_product_has_a_price(self):
        for p in PRODUCTS.values():
            self.assertGreater(p["best_unit"], 0)


class PricingTests(unittest.TestCase):
    def test_small_quantity_uses_small_pack(self):
        pricer = planner.Pricer(planner.normalize_settings(BASE))
        self.assertLess(pricer.pack_cost("riz", 150), pricer.unit_price("riz"))  # 500 g plutôt que 1 kg

    def test_loose_vegetables_are_bought_by_weight(self):
        pricer = planner.Pricer(planner.normalize_settings(BASE))
        self.assertTrue(pricer.buy("carotte", 120)["bulk"])
        self.assertLess(pricer.pack_cost("carotte", 120), 0.5)

    def test_cheaper_chain_is_cheaper(self):
        lidl = plan(chain="lidl", budget=60)
        mono = planner.evaluate({**lidl["settings"], "chain": "monoprix"}, lidl["assignment"])
        self.assertLess(lidl["total"], mono["total"])


class PlannerTests(unittest.TestCase):
    def test_short_week_with_small_budget_fits(self):
        for days, budget in ((1, 8), (2, 10), (3, 15)):
            r = plan(days=days, budget=budget)
            self.assertFalse(r["over_budget"], f"{days} j / {budget} € : {r['total']} €")

    def test_week_respects_budget(self):
        r = plan(days=7, budget=35)
        self.assertLessEqual(r["total"], 35)

    def test_impossible_budget_gives_a_clear_warning(self):
        r = plan(days=7, budget=5)
        self.assertTrue(r["over_budget"])
        self.assertIn("Budget trop juste", r["warnings"][0])

    def test_never_same_dish_twice_a_day(self):
        r = plan(days=7, budget=20)
        for d in r["days"]:
            mains = [m["recipe"] for m in d["meals"] if m["meal"] in ("dej", "diner")]
            self.assertEqual(len(mains), len(set(mains)), d["name"])

    def test_vegetarian_plan_has_no_meat(self):
        r = plan(days=7, budget=60, diet="vegetarien")
        for rid in filter(None, r["assignment"]):
            self.assertTrue(planner.FLAGS[rid]["vegetarien"], rid)

    def test_athlete_gets_more_protein(self):
        normal = plan(budget=200, styles=["proteine"])
        sport = planner.evaluate({**normal["settings"], "members": [{"profile": "sportif"}]}, normal["assignment"])
        self.assertGreater(sport["nutrition"][0]["prot"], normal["nutrition"][0]["prot"] * 1.5)


if __name__ == "__main__":
    unittest.main()

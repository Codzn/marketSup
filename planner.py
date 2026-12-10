"""Moteur de planification MarketSup.

À partir d'un budget, d'un foyer (profils de mangeurs), d'une enseigne et de préférences,
compose une semaine de repas et la liste de courses correspondante (en paquets réels).
"""
from __future__ import annotations

import math
import random
from collections import Counter, defaultdict

from data import CHAINS, DAYS, MEALS, PRODUCTS, PROFILES, RAYONS, RECIPES, STYLES

RECIPES_BY_ID = {r["id"]: r for r in RECIPES}
LIQUIDS = {"lait", "lait_avoine", "creme", "lait_coco", "sauce_soja", "huile"}
MEAL_ORDER = ["petitdej", "dej", "collation", "diner"]


# --------------------------------------------------------------------------- #
# Utilitaires
# --------------------------------------------------------------------------- #
def fmt_qty(pid: str, qty: float) -> str:
    p = PRODUCTS[pid]
    if p["unit"] == "pc":
        n = math.ceil(qty - 0.05)
        return f"{n} œuf{'s' if n > 1 else ''}" if pid == "oeuf" else f"{n} pièce(s)"
    if pid in LIQUIDS:
        if qty >= 1000:
            return f"{qty / 1000:.2f}".rstrip("0").rstrip(".").replace(".", ",") + " L"
        return f"{round(qty / 5) * 5:.0f} ml" if qty >= 20 else f"{max(1, round(qty)):.0f} ml"
    if qty >= 1000:
        return f"{qty / 1000:.2f}".rstrip("0").rstrip(".").replace(".", ",") + " kg"
    if qty >= 20:
        return f"{round(qty / 5) * 5:.0f} g"
    return f"{max(1, round(qty)):.0f} g"


def plural(name: str) -> str:
    """« pomme de terre » → « pommes de terre », « patate douce » → « patates douces »."""
    out, stop = [], False
    for w in name.split():
        if w == "de" or "'" in w:
            stop = True
        out.append(w if stop or w.endswith(("s", "x")) else w + "s")
    return " ".join(out)


def recipe_nutrition(r: dict) -> dict:
    """Valeurs nutritionnelles pour une portion standard."""
    n = {"kcal": 0.0, "prot": 0.0, "carbs": 0.0, "fat": 0.0, "veg": 0.0, "fruit": 0.0}
    for pid, q in r["ing"].items():
        p = PRODUCTS[pid]
        mult = q if p["unit"] == "pc" else q / 100
        for k in ("kcal", "prot", "carbs", "fat"):
            n[k] += p[k] * mult
        if "veg" in p["tags"]:
            n["veg"] += q
        if "fruit" in p["tags"]:
            n["fruit"] += q
    return {k: round(v, 1) for k, v in n.items()}


NUTRITION = {r["id"]: recipe_nutrition(r) for r in RECIPES}


def recipe_flags(r: dict) -> dict:
    tags = set()
    for pid in r["ing"]:
        tags |= PRODUCTS[pid]["tags"]
    vegetarien = not (tags & {"meat", "fish"})
    return {
        "vegetarien": vegetarien,
        "vegan": vegetarien and not (tags & {"dairy", "egg", "honey"}),
        "porc": "pork" in tags,
        "poisson": "fish" in tags,
        "lactose": "dairy" in tags,
        "gluten": "gluten" in tags,
    }


FLAGS = {r["id"]: recipe_flags(r) for r in RECIPES}


def ref_cost_per_portion(r: dict) -> float:
    """Coût « au prorata » d'une portion standard (prix de référence)."""
    return round(sum(PRODUCTS[pid]["best_unit"] * q for pid, q in r["ing"].items()), 2)


REF_COST = {r["id"]: ref_cost_per_portion(r) for r in RECIPES}


# --------------------------------------------------------------------------- #
# Paramètres
# --------------------------------------------------------------------------- #
def normalize_settings(s: dict) -> dict:
    members = [m for m in (s.get("members") or []) if m.get("profile") in PROFILES] or [{"profile": "normal"}]
    meals = [m for m in MEAL_ORDER if m in (s.get("meals") or ["dej", "diner"])] or ["diner"]
    chain = s.get("chain") if s.get("chain") in CHAINS else "carrefour"
    return {
        "chain": chain,
        "store": s.get("store"),
        "budget": max(5.0, float(s.get("budget") or 50)),
        "members": members,
        "days": min(7, max(1, int(s.get("days") or 7))),
        "meals": meals,
        "styles": [x for x in (s.get("styles") or []) if x in STYLES],
        "diet": s.get("diet") if s.get("diet") in ("all", "vegetarien", "vegan") else "all",
        "exclusions": [x for x in (s.get("exclusions") or []) if x in ("porc", "poisson", "lactose", "gluten")],
        "have_basics": bool(s.get("have_basics", True)),
        "batch": bool(s.get("batch", False)),
        "seed": int(s.get("seed") or 0),
    }


def household_factors(settings: dict) -> tuple[float, float]:
    base = sum(PROFILES[m["profile"]]["base"] for m in settings["members"])
    prot = sum(PROFILES[m["profile"]]["prot"] for m in settings["members"])
    return base, prot


def allowed(rid: str, settings: dict) -> bool:
    f = FLAGS[rid]
    if settings["diet"] == "vegetarien" and not f["vegetarien"]:
        return False
    if settings["diet"] == "vegan" and not f["vegan"]:
        return False
    return not any(f[x] for x in settings["exclusions"])


def quality(rid: str, settings: dict) -> float:
    r = RECIPES_BY_ID[rid]
    n = NUTRITION[rid]
    tags = set(r["tags"])
    styles = settings["styles"] or ["equilibre"]
    q = 1.0
    for st in styles:
        if st in tags:
            q += 1.2
    if "equilibre" in styles:
        veg_target = 200 if r["meal"] == "main" else 100
        q += min((n["veg"] + n["fruit"]) / veg_target, 1) * 1.3
        if r["meal"] == "main" and n["kcal"] > 900:
            q -= 0.6
    if "proteine" in styles:
        target = 45 if r["meal"] == "main" else 25
        q += min(n["prot"] / target, 1) * 2.0
    if "gourmand" in styles and n["fat"] > 20:
        q += 0.4
    if "rapide" in styles:
        q += 1.0 if r["time"] <= 20 else (0.2 if r["time"] <= 30 else -1.0)
    if "vege_plus" in styles and FLAGS[rid]["vegetarien"]:
        q += 1.2
    if "eco" in styles:
        q += max(0.0, 1.5 - REF_COST[rid])  # bonus pour les recettes peu chères
    return q


# --------------------------------------------------------------------------- #
# Créneaux de repas
# --------------------------------------------------------------------------- #
def build_groups(settings: dict) -> list[dict]:
    """Un groupe = un plat cuisiné, servi sur 1 ou 2 créneaux (restes)."""
    days, meals, batch = settings["days"], settings["meals"], settings["batch"]
    groups = []
    for m in ("petitdej", "collation"):
        if m in meals:
            for d in range(days):
                groups.append({"type": m, "slots": [(d, m)]})
    mains = [m for m in ("dej", "diner") if m in meals]
    if not batch or days == 1:
        for d in range(days):
            for m in mains:
                groups.append({"type": "main", "slots": [(d, m)]})
    elif len(mains) == 2:
        groups.append({"type": "main", "slots": [(0, "dej")]})
        for d in range(days):
            if d + 1 < days:
                groups.append({"type": "main", "slots": [(d, "diner"), (d + 1, "dej")]})
            else:
                groups.append({"type": "main", "slots": [(d, "diner")]})
    else:
        m = mains[0]
        d = 0
        while d < days:
            slots = [(d, m)] + ([(d + 1, m)] if d + 1 < days else [])
            groups.append({"type": "main", "slots": slots})
            d += 2
    # Ordre chronologique pour un affichage naturel
    groups.sort(key=lambda g: (g["slots"][0][0], MEAL_ORDER.index(g["slots"][0][1])))
    return groups


# --------------------------------------------------------------------------- #
# Panier & coûts
# --------------------------------------------------------------------------- #
class Pricer:
    def __init__(self, settings: dict):
        self.index = CHAINS[settings["chain"]]["index"]
        self.have_basics = settings["have_basics"]
        self.fb, self.fp = household_factors(settings)
        self.need_cache: dict[str, dict[str, float]] = {}
        self.buy_cache: dict[tuple, dict] = {}

    def price(self, ref_price: float) -> float:
        return round(ref_price * self.index, 2)

    def unit_price(self, pid: str) -> float:
        """Prix du format principal (affichage)."""
        return self.price(PRODUCTS[pid]["price"])

    def best_unit(self, pid: str) -> float:
        """Meilleur prix au gramme (ou à la pièce) tous formats confondus."""
        return PRODUCTS[pid]["best_unit"] * self.index

    def is_free(self, pid: str) -> bool:
        return self.have_basics and "staple" in PRODUCTS[pid]["tags"]

    def buy(self, pid: str, qty: float) -> dict:
        """Achat le moins cher couvrant qty : combinaison de formats, ou vrac pour les fruits & légumes."""
        key = (pid, math.ceil(qty - 1e-6))
        if key in self.buy_cache:
            return self.buy_cache[key]
        p = PRODUCTS[pid]
        q = key[1]
        best = None
        # 1) combinaisons de paquets (au plus 3 formats)
        opts = p["options"]

        def rec(i, remaining, lines, cost, bought):
            nonlocal best
            if remaining <= 0:
                if best is None or cost < best["cost"] - 1e-9:
                    best = {"cost": cost, "lines": list(lines), "bought": bought, "bulk": False}
                return
            if i >= len(opts):
                return
            o = opts[i]
            price = self.price(o["price"])
            last = i == len(opts) - 1
            max_n = math.ceil(remaining / o["size"])
            for n in (range(max_n, max_n + 1) if last else range(max_n, -1, -1)):
                if best is not None and cost + n * price >= best["cost"] and n:
                    continue
                rec(i + 1, remaining - n * o["size"], lines + ([(o, n, price)] if n else []),
                    cost + n * price, bought + n * o["size"])

        rec(0, q, [], 0.0, 0)
        # 2) vrac (fruits & légumes au poids, arrondi à la pièce)
        if "bulk" in p:
            b = p["bulk"]
            pieces = max(1, math.ceil(q / b["piece"] - 0.15))
            grams = max(q, pieces * b["piece"])
            cost = round(grams / 1000 * b["price_kg"] * self.index, 2)
            if best is None or cost < best["cost"]:
                best = {"cost": cost, "lines": [], "bought": grams, "bulk": True, "pieces": pieces,
                        "price_kg": round(b["price_kg"] * self.index, 2)}
        self.buy_cache[key] = best
        return best

    def pack_cost(self, pid: str, qty: float) -> float:
        if qty <= 0 or self.is_free(pid):
            return 0.0
        return self.buy(pid, qty)["cost"]

    def needs(self, rid: str) -> dict[str, float]:
        """Quantités pour UN repas de tout le foyer."""
        if rid not in self.need_cache:
            out = {}
            for pid, q in RECIPES_BY_ID[rid]["ing"].items():
                f = self.fp if "prot" in PRODUCTS[pid]["tags"] else self.fb
                out[pid] = q * f
            self.need_cache[rid] = out
        return self.need_cache[rid]

    def cart_cost(self, cart: dict[str, float]) -> float:
        return sum(self.pack_cost(pid, q) for pid, q in cart.items())


def cart_from(assignment: list, groups: list, pricer: Pricer, skip: int | None = None) -> dict:
    cart: dict[str, float] = defaultdict(float)
    for gi, (g, rid) in enumerate(zip(groups, assignment)):
        if rid is None or gi == skip:
            continue
        for pid, q in pricer.needs(rid).items():
            cart[pid] += q * len(g["slots"])
    return cart


# --------------------------------------------------------------------------- #
# Optimisation
# --------------------------------------------------------------------------- #
def candidates_by_type(settings: dict) -> dict[str, list[str]]:
    out = {}
    for t in ("main", "petitdej", "collation"):
        out[t] = [r["id"] for r in RECIPES if r["meal"] == t and allowed(r["id"], settings)]
    return out


def _construct(groups, cands, Q, pricer, unit, lam, rng, noise=0.7, main_rep=2.5):
    cart: dict[str, float] = defaultdict(float)
    uses: Counter = Counter()
    days_used: dict[str, set] = defaultdict(set)
    assignment = []
    n_main = sum(1 for g in groups if g["type"] == "main")
    for gi, g in enumerate(groups):
        pool = cands[g["type"]]
        if not pool:
            assignment.append(None)
            continue
        if g["type"] == "main":
            max_use = max(3, math.ceil(n_main / len(pool)))
            rep_pen = main_rep
        else:
            max_use = 99
            rep_pen = 0.45
        prev = assignment[gi - 1] if gi else None
        best, best_s = None, -1e9
        k = len(g["slots"])
        day = g["slots"][0][0]
        for rid in pool:
            if uses[rid] >= max_use:
                continue
            marginal = 0.0
            for pid, q in pricer.needs(rid).items():
                cur = cart.get(pid, 0.0)
                marginal += pricer.pack_cost(pid, cur + q * k) - pricer.pack_cost(pid, cur)
            s = Q[rid] * k + rng.random() * noise - lam * marginal / unit - rep_pen * uses[rid]
            if rid == prev:
                s -= 1.0
            if g["type"] == "main":
                du = days_used[rid]
                if day in du:
                    continue  # jamais deux fois le même plat dans la journée
                if (day - 1) in du or (day + 1) in du:
                    s -= 1.5
            if s > best_s:
                best, best_s = rid, s
        if best is None:  # tout a été utilisé : on relâche la contrainte
            best = min(pool, key=lambda r: uses[r])
        assignment.append(best)
        uses[best] += 1
        days_used[best].update(d for d, _ in g["slots"])
        for pid, q in pricer.needs(best).items():
            cart[pid] += q * k
    return assignment, pricer.cart_cost(cart)


def optimize(settings: dict) -> list:
    groups = build_groups(settings)
    cands = candidates_by_type(settings)
    pricer = Pricer(settings)
    Q = {rid: quality(rid, settings) for t in cands.values() for rid in t}
    n_slots = sum(len(g["slots"]) for g in groups) or 1
    budget = settings["budget"]
    unit = budget / n_slots
    eco = "eco" in settings["styles"]
    eco_w = 2.0 if eco else 0.6
    rng = random.Random(settings["seed"])

    best, best_obj = None, -1e18
    cheapest, cheapest_cost = None, 1e18
    n_main = sum(1 for g in groups if g["type"] == "main")
    tried = []
    runs = [(mr, lam, 0.7) for mr in (3.0, 1.2, 0.4) for lam in (0, 0.3, 0.7, 1.2, 2, 3.2, 5, 8, 13) for _ in range(7)]
    # passes déterministes très axées sur le prix : garantissent de trouver un panier vraiment minimal
    runs += [(mr, lam, 0.0) for mr in (1.2, 0.4, 0.1) for lam in (20, 50, 200)]
    runs += [(0.2, 60, 0.25) for _ in range(20)]
    for main_rep, lam, noise in runs:
        if True:
            if True:
                a, cost = _construct(groups, cands, Q, pricer, unit, lam, rng, noise=noise, main_rep=main_rep)
                qual = sum(Q[r] * len(g["slots"]) for g, r in zip(groups, a) if r)
                mains = [r for g, r in zip(groups, a) if g["type"] == "main" and r]
                qual -= (2.2 if eco else 3.0) * (len(mains) - len(set(mains)))  # on préfère la variété
                tried.append((a, cost, qual))
                if cost < cheapest_cost:
                    cheapest, cheapest_cost = a, cost
                if cost <= budget:
                    obj = qual - eco_w * (cost / budget) * n_slots * 0.5
                    if obj > best_obj:
                        best, best_obj = a, obj
    if best is not None:
        return best
    # Budget impossible : meilleur compromis parmi les paniers proches du moins cher
    near = [t for t in tried if t[1] <= cheapest_cost * 1.06]
    return max(near, key=lambda t: t[2])[0] if near else cheapest


# --------------------------------------------------------------------------- #
# Construction du résultat complet
# --------------------------------------------------------------------------- #
def evaluate(settings: dict, assignment: list | None = None) -> dict:
    settings = normalize_settings(settings)
    groups = build_groups(settings)
    if assignment is None or len(assignment) != len(groups):
        assignment = optimize(settings)
    assignment = [a if a in RECIPES_BY_ID else None for a in assignment]
    pricer = Pricer(settings)
    cart = cart_from(assignment, groups, pricer)
    n_people = len(settings["members"])
    warnings = []

    # ---- Liste de courses
    used_in: dict[str, set] = defaultdict(set)
    for rid in assignment:
        if rid:
            for pid in RECIPES_BY_ID[rid]["ing"]:
                used_in[pid].add(RECIPES_BY_ID[rid]["name"])
    by_rayon: dict[str, list] = defaultdict(list)
    staples_owned = []
    total = 0.0
    consumed = 0.0
    for pid, qty in cart.items():
        p = PRODUCTS[pid]
        if pricer.is_free(pid):
            staples_owned.append({"id": pid, "name": p["name"], "needed": fmt_qty(pid, qty)})
            continue
        b = pricer.buy(pid, qty)
        line_total = round(b["cost"], 2)
        total += line_total
        consumed += qty * pricer.best_unit(pid)
        if b["bulk"]:
            n = b["pieces"]
            pname = p["bulk"]["piece_name"]
            label = f"au détail : {n} {plural(pname) if n > 1 else pname} ≈ {fmt_qty(pid, b['bought'])}, {b['price_kg']:.2f} €/kg".replace(".", ",")
            packs, unit = 1, line_total
        elif len(b["lines"]) == 1:
            o, n, price = b["lines"][0]
            label, packs, unit = o["label"], n, price
        else:
            label = " + ".join(f"{n} × {o['label']}" for o, n, _ in b["lines"])
            packs, unit = 1, line_total
        leftover = b["bought"] - qty
        smallest = min(o["size"] for o in p["options"])
        by_rayon[p["rayon"]].append({
            "id": pid, "name": p["name"], "pack_label": label, "packs": packs,
            "unit_price": unit, "total": line_total, "loose": b["bulk"],
            "needed": fmt_qty(pid, qty),
            "leftover": fmt_qty(pid, leftover) if (not b["bulk"] and leftover > smallest * 0.08) else None,
            "used_in": sorted(used_in[pid]),
        })
    shopping = []
    for key, label, emoji in RAYONS:
        if by_rayon.get(key):
            items = sorted(by_rayon[key], key=lambda x: x["name"])
            shopping.append({"rayon": key, "label": label, "emoji": emoji, "items": items,
                             "subtotal": round(sum(i["total"] for i in items), 2)})
    total = round(total, 2)

    # ---- Planning jour par jour
    days = [{"index": d, "name": DAYS[d], "meals": []} for d in range(settings["days"])]
    for gi, (g, rid) in enumerate(zip(groups, assignment)):
        for si, (d, m) in enumerate(g["slots"]):
            note = None
            if len(g["slots"]) > 1:
                note = "Cuisinez en double : restes pour demain midi" if si == 0 else "Restes d'hier soir 🍱"
            days[d]["meals"].append({"meal": m, "label": MEALS[m]["label"], "emoji": MEALS[m]["emoji"],
                                     "recipe": rid, "group": gi, "note": note, "cook": si == 0})
    for day in days:
        day["meals"].sort(key=lambda x: MEAL_ORDER.index(x["meal"]))

    # ---- Détail des recettes utilisées (quantités pour le foyer)
    recipes = {}
    for gi, (g, rid) in enumerate(zip(groups, assignment)):
        if rid and rid not in recipes:
            recipes[rid] = recipe_public(rid, pricer, settings)
    for g, rid in zip(groups, assignment):
        if rid is None:
            warnings.append(f"Aucune recette compatible avec vos restrictions pour : {MEALS[g['slots'][0][1]]['label'].lower()}.")
            break

    # ---- Nutrition par membre (moyenne / jour sur les repas planifiés)
    nutrition = []
    for idx, m in enumerate(settings["members"]):
        prof = PROFILES[m["profile"]]
        kcal = prot = 0.0
        for g, rid in zip(groups, assignment):
            if not rid:
                continue
            for _ in g["slots"]:
                for pid, q in RECIPES_BY_ID[rid]["ing"].items():
                    p = PRODUCTS[pid]
                    f = prof["prot"] if "prot" in p["tags"] else prof["base"]
                    mult = (q * f) if p["unit"] == "pc" else (q * f / 100)
                    kcal += p["kcal"] * mult
                    prot += p["prot"] * mult
        d = settings["days"]
        nutrition.append({"member": idx, "profile": m["profile"], "label": prof["label"], "emoji": prof["emoji"],
                          "name": m.get("name") or f"Personne {idx + 1}",
                          "kcal": round(kcal / d), "prot": round(prot / d),
                          "kcal_target": prof["kcal"], "prot_target": prof["protein"]})

    # ---- Statistiques
    veg = fruit = 0.0
    n_main_slots = 0
    for g, rid in zip(groups, assignment):
        if rid:
            veg += NUTRITION[rid]["veg"] * len(g["slots"])
            fruit += NUTRITION[rid]["fruit"] * len(g["slots"])
            if g["type"] == "main":
                n_main_slots += len(g["slots"])
    n_meals = sum(len(g["slots"]) for g in groups)
    portions_fl = (veg + fruit) / 80 / settings["days"]
    stats = {
        "meals": n_meals,
        "distinct_recipes": len({r for r in assignment if r}),
        "cost_per_meal_person": round(total / max(1, n_meals) / n_people, 2),
        "cost_per_day_person": round(total / settings["days"] / n_people, 2),
        "fruits_veg_portions": round(portions_fl, 1),
        "items": sum(len(s["items"]) for s in shopping),
    }

    budget = settings["budget"]
    if total > budget:
        tips = []
        if "eco" not in settings["styles"]:
            tips.append("le style « Petit budget »")
        if not settings["batch"] and settings["days"] > 1:
            tips.append("l'option restes")
        if settings["chain"] not in ("lidl", "aldi", "leclerc"):
            tips.append("une enseigne moins chère (Lidl, Leclerc, Aldi)")
        if not settings["have_basics"]:
            tips.append("cocher « J'ai déjà les basiques »")
        warnings.insert(0, f"Budget trop juste : pour ces repas, le panier le moins cher coûte {total:.2f} € "
                           f"(il manque {total - budget:.2f} €)."
                           + (f" Essaie {', '.join(tips)}, ou retire un repas." if tips else " Retire un repas ou un jour."))

    # ---- Comparaison des enseignes (même panier)
    base_total = total / pricer.index
    compare = sorted(
        ({"chain": cid, "name": c["name"], "color": c["color"], "total": round(base_total * c["index"], 2)}
         for cid, c in CHAINS.items()),
        key=lambda x: x["total"])

    return {
        "settings": settings,
        "assignment": assignment,
        "groups": [{"type": g["type"], "slots": [[d, m] for d, m in g["slots"]]} for g in groups],
        "days": days,
        "recipes": recipes,
        "shopping": shopping,
        "staples_owned": sorted(staples_owned, key=lambda x: x["name"]),
        "total": total,
        "budget": budget,
        "remaining": round(budget - total, 2),
        "consumed": round(consumed, 2),
        "leftover_value": round(max(0.0, total - consumed), 2),
        "over_budget": total > budget,
        "chain": {"id": settings["chain"], **{k: v for k, v in CHAINS[settings["chain"]].items() if k != "match"}},
        "compare": compare,
        "nutrition": nutrition,
        "stats": stats,
        "warnings": warnings,
    }


def recipe_public(rid: str, pricer: Pricer | None = None, settings: dict | None = None) -> dict:
    r = RECIPES_BY_ID[rid]
    out = {
        "id": rid, "name": r["name"], "emoji": r["emoji"], "meal": r["meal"], "time": r["time"],
        "tags": r["tags"], "steps": r["steps"], "flags": FLAGS[rid], "nutrition": NUTRITION[rid],
        "ref_cost": REF_COST[rid],
        "ingredients": [{"id": pid, "name": PRODUCTS[pid]["name"], "qty": q, "unit": PRODUCTS[pid]["unit"],
                         "liquid": pid in LIQUIDS, "prot": "prot" in PRODUCTS[pid]["tags"],
                         "display": fmt_qty(pid, q)} for pid, q in r["ing"].items()],
    }
    if pricer is not None:
        needs = pricer.needs(rid)
        out["household"] = [{"id": pid, "name": PRODUCTS[pid]["name"], "display": fmt_qty(pid, q)}
                            for pid, q in needs.items()]
        cost = sum(pricer.best_unit(pid) * q for pid, q in needs.items()
                   if not pricer.is_free(pid))
        out["meal_cost"] = round(cost, 2)
        out["cost_per_person"] = round(cost / len(settings["members"]), 2)
    return out


def alternatives(settings: dict, assignment: list, group_index: int, limit: int = 8) -> list:
    settings = normalize_settings(settings)
    groups = build_groups(settings)
    if not (0 <= group_index < len(groups)) or len(assignment) != len(groups):
        return []
    pricer = Pricer(settings)
    g = groups[group_index]
    current = assignment[group_index]
    base_cart = cart_from(assignment, groups, pricer, skip=group_index)
    cur_total = pricer.cart_cost(cart_from(assignment, groups, pricer))
    used = Counter(a for a in assignment if a)
    out = []
    k = len(g["slots"])
    for rid in candidates_by_type(settings)[g["type"]]:
        if rid == current:
            continue
        cart = dict(base_cart)
        for pid, q in pricer.needs(rid).items():
            cart[pid] = cart.get(pid, 0) + q * k
        total = pricer.cart_cost(cart)
        rp = recipe_public(rid, pricer, settings)
        rp.update({"new_total": round(total, 2), "delta": round(total - cur_total, 2),
                   "fits": total <= settings["budget"], "already_used": used[rid] > 0,
                   "score": round(quality(rid, settings), 2)})
        out.append(rp)
    out.sort(key=lambda x: (not x["fits"], x["already_used"], -x["score"] + x["delta"] * 0.15))
    return out[:limit]


def meta() -> dict:
    return {
        "chains": [{"id": k, "name": v["name"], "index": v["index"], "color": v["color"]} for k, v in CHAINS.items()],
        "profiles": [{"id": k, **v} for k, v in PROFILES.items()],
        "styles": [{"id": k, **v} for k, v in STYLES.items()],
        "meals": [{"id": k, **v} for k, v in MEALS.items()],
        "rayons": [{"id": k, "label": l, "emoji": e} for k, l, e in RAYONS],
        "recipes": [recipe_public(r["id"]) for r in RECIPES],
    }

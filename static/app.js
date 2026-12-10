/* MarketSup — interface */
"use strict";

const STORE_KEY = "marketsup.v1";
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const eur = (n) => (Math.round(n * 100) / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR" });

const DEFAULT_SETTINGS = {
  chain: "carrefour", store: null, budget: 50,
  members: [{ profile: "normal", name: "" }],
  days: 7, meals: ["dej", "diner"], styles: ["equilibre"],
  diet: "all", exclusions: [], have_basics: true, batch: false, seed: 1,
};

const PRESETS = [
  { id: "etudiant", e: "🎓", t: "Étudiant", d: "1 pers · 35 € · pas cher & rapide",
    s: { budget: 35, members: [{ profile: "normal", name: "" }], styles: ["eco", "rapide"], meals: ["dej", "diner"], batch: true, diet: "all" } },
  { id: "sportif", e: "💪", t: "Sportif", d: "1 pers · 80 € · protéiné, 4 repas/j",
    s: { budget: 80, members: [{ profile: "sportif", name: "" }], styles: ["proteine", "equilibre"], meals: ["petitdej", "dej", "diner", "collation"], batch: false, diet: "all" } },
  { id: "couple", e: "💑", t: "Couple", d: "2 pers · 90 € · équilibré & gourmand",
    s: { budget: 90, members: [{ profile: "normal", name: "" }, { profile: "normal", name: "" }], styles: ["equilibre", "gourmand"], meals: ["dej", "diner"], batch: false, diet: "all" } },
  { id: "famille", e: "👨‍👩‍👧‍👦", t: "Famille", d: "4 pers · 140 € · familial, restes",
    s: { budget: 140, members: [{ profile: "normal", name: "" }, { profile: "normal", name: "" }, { profile: "enfant", name: "" }, { profile: "enfant", name: "" }], styles: ["famille", "equilibre"], meals: ["dej", "diner"], batch: true, diet: "all" } },
];

const EXCLUSIONS = [
  { id: "porc", label: "Sans porc", e: "🐖" },
  { id: "poisson", label: "Sans poisson", e: "🐟" },
  { id: "lactose", label: "Sans produits laitiers", e: "🥛" },
  { id: "gluten", label: "Sans gluten", e: "🌾" },
];

let META = null;
let state = load();
let ui = { tab: state.plan ? "week" : "plan", stores: [], storeMsg: "", geoResults: [], recipeQuery: "", recipeFilters: [], recipeMeal: "main", recipeSort: "score" };

/* ------------------------------------------------------------------ */
/* Persistance                                                          */
/* ------------------------------------------------------------------ */
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (raw && raw.settings) return { settings: { ...DEFAULT_SETTINGS, ...raw.settings }, plan: raw.plan || null, checked: raw.checked || {} };
  } catch (e) { /* stockage indisponible */ }
  return { settings: structuredClone(DEFAULT_SETTINGS), plan: null, checked: {} };
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
}

/* ------------------------------------------------------------------ */
/* API                                                                  */
/* ------------------------------------------------------------------ */
async function api(path, body) {
  const opts = body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {};
  const r = await fetch(path, opts);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return j;
}
function loading(on, text) {
  $("#loading").hidden = !on;
  if (text) $("#loadingText").textContent = text;
}
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2600);
}

/* ------------------------------------------------------------------ */
/* Helpers métier                                                       */
/* ------------------------------------------------------------------ */
const chainById = (id) => META.chains.find((c) => c.id === id) || META.chains[0];
const profileById = (id) => META.profiles.find((p) => p.id === id);
const recipeById = (id) => META.recipes.find((r) => r.id === id);
const priceLevel = (idx) => (idx < 0.93 ? "€" : idx < 1.03 ? "€€" : "€€€");
const initials = (name) => name.replace(/[^A-Za-zÀ-ÿ ]/g, " ").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

function factors(settings = state.settings) {
  let base = 0, prot = 0;
  for (const m of settings.members) { const p = profileById(m.profile); base += p.base; prot += p.prot; }
  return { base, prot };
}
function fmtQty(ing, qty) {
  if (ing.unit === "pc") { const n = Math.ceil(qty - 0.05); return ing.id === "oeuf" ? `${n} œuf${n > 1 ? "s" : ""}` : `${n} pièce(s)`; }
  const u = ing.liquid ? ["ml", "L"] : ["g", "kg"];
  if (qty >= 1000) return `${(qty / 1000).toFixed(2).replace(/\.?0+$/, "").replace(".", ",")} ${u[1]}`;
  if (qty >= 20) return `${Math.round(qty / 5) * 5} ${u[0]}`;
  return `${Math.max(1, Math.round(qty))} ${u[0]}`;
}
function recipeFits(r, s = state.settings) {
  const f = r.flags;
  if (s.diet === "vegetarien" && !f.vegetarien) return false;
  if (s.diet === "vegan" && !f.vegan) return false;
  return !s.exclusions.some((x) => f[x]);
}
function tagLabel(t) {
  const st = META.styles.find((s) => s.id === t);
  return st ? `${st.emoji} ${st.label}` : t;
}

/* ------------------------------------------------------------------ */
/* Navigation                                                           */
/* ------------------------------------------------------------------ */
function setTab(tab) {
  ui.tab = tab;
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${tab}`));
  render();
  window.scrollTo({ top: 0, behavior: "instant" });
}
function render() {
  const fn = { plan: renderPlan, week: renderWeek, list: renderList, recipes: renderRecipes }[ui.tab];
  $(`#view-${ui.tab}`).innerHTML = fn();
  renderBadge();
}
function renderBadge() {
  const b = $("#listBadge");
  if (!state.plan) { b.hidden = true; return; }
  const all = state.plan.shopping.flatMap((s) => s.items);
  const left = all.filter((i) => !state.checked[i.id]).length;
  b.textContent = left; b.hidden = left === 0;
}

/* ------------------------------------------------------------------ */
/* Vue : Planifier                                                      */
/* ------------------------------------------------------------------ */
function renderPlan() {
  const s = state.settings;
  const f = factors();
  const days = s.days;
  const perDay = s.budget / days / s.members.length;
  return `
  <div class="hero">
    <h1>Ton budget. Ta liste de courses. <span>Zéro prise de tête.</span></h1>
    <p>Choisis ton supermarché, dis-nous combien vous êtes et ce que vous aimez : MarketSup compose les repas de la semaine et la liste de courses qui rentre dans ton budget.</p>
    <div class="presets">
      ${PRESETS.map((p) => `<button class="preset" data-action="preset" data-id="${p.id}"><span class="e">${p.e}</span><b>${p.t}</b><small>${p.d}</small></button>`).join("")}
    </div>
  </div>

  <div class="grid-2">
    <div class="card">
      <h2><span class="num">1</span> Ton supermarché</h2>
      <p class="sub">Trouve les magasins autour de toi, ou choisis simplement une enseigne.</p>
      ${renderStoreSelected()}
      <div class="row" style="margin-top:12px">
        <button class="btn primary" data-action="geolocate">📍 Autour de moi</button>
        <form class="row" style="flex:1" data-form="geocode">
          <input class="input" style="flex:1" name="q" placeholder="Ville ou code postal" autocomplete="postal-code">
          <button class="btn" type="submit">🔎</button>
        </form>
      </div>
      ${ui.storeMsg ? `<p class="small muted" style="margin:10px 0 0">${esc(ui.storeMsg)}</p>` : ""}
      ${ui.geoResults.length ? `<div class="store-list">${ui.geoResults.map((g, i) => `<button class="store-item" data-action="pick-place" data-i="${i}"><span>📍</span><div class="info"><b>${esc(g.label)}</b></div></button>`).join("")}</div>` : ""}
      ${ui.stores.length ? `<div class="store-list">${ui.stores.map((st, i) => {
        const c = chainById(st.chain);
        return `<button class="store-item" data-action="pick-store" data-i="${i}">
          <span class="store-dot" style="background:${c.color}">${initials(c.name)}</span>
          <div class="info"><b>${esc(st.name)}</b><span class="small muted">${esc(st.address || c.name)} · ${priceLevel(c.index)}</span></div>
          <span class="dist">${st.distance < 1000 ? st.distance + " m" : (st.distance / 1000).toFixed(1).replace(".", ",") + " km"}</span>
        </button>`; }).join("")}</div>` : ""}
      <div class="divider">ou choisis une enseigne</div>
      <div class="chain-grid">
        ${META.chains.map((c) => `<button class="chain-btn ${c.id === s.chain && !s.store ? "on" : ""}" data-action="pick-chain" data-id="${c.id}">
          <span class="store-dot" style="background:${c.color}">${initials(c.name)}</span><span class="cn">${esc(c.name)}</span><i>${priceLevel(c.index)}</i></button>`).join("")}
      </div>
    </div>

    <div>
      <div class="card">
        <h2><span class="num">2</span> Qui mange ?</h2>
        <p class="sub">Les portions s'adaptent à chacun : un sportif aura plus de protéines, un enfant des portions plus petites.</p>
        ${s.members.map((m, i) => {
          const p = profileById(m.profile);
          return `<div class="member">
            <span class="em">${p.emoji}</span>
            <input class="input" data-member-name="${i}" placeholder="Prénom (optionnel)" value="${esc(m.name)}" maxlength="20">
            <select class="input" data-member-profile="${i}">${META.profiles.map((pp) => `<option value="${pp.id}" ${pp.id === m.profile ? "selected" : ""}>${pp.emoji} ${pp.label}</option>`).join("")}</select>
            ${s.members.length > 1 ? `<button class="icon-btn" data-action="del-member" data-i="${i}" aria-label="Retirer">✕</button>` : ""}
          </div>`; }).join("")}
        <div class="row" style="justify-content:space-between">
          <button class="btn sm" data-action="add-member" ${s.members.length >= 10 ? "disabled" : ""}>＋ Ajouter une personne</button>
          <span class="small muted">${s.members.length} pers. · ≈ ${f.base.toFixed(1).replace(".", ",")} portions/repas</span>
        </div>
      </div>

      <div class="card">
        <h2><span class="num">3</span> Ton budget</h2>
        <div class="budget-box"><input type="number" min="5" max="600" step="1" value="${s.budget}" style="width:${String(s.budget).length + 1.2}ch" data-field="budget" inputmode="numeric" aria-label="Budget en euros"><span>€</span></div>
        <input type="range" min="5" max="400" step="1" value="${Math.min(400, s.budget)}" data-field="budget-range" aria-label="Budget">
        <p class="small muted" style="margin:4px 0 0">≈ <b>${eur(perDay)}</b> par personne et par jour sur ${days} jour${days > 1 ? "s" : ""}</p>
      </div>
    </div>
  </div>

  <div class="card">
    <h2><span class="num">4</span> Ta semaine</h2>
    <div class="grid-2" style="margin-top:12px">
      <div>
        <p class="small muted" style="margin:0 0 6px">Nombre de jours</p>
        <div class="stepper"><button data-action="days" data-d="-1">−</button><b>${days} jour${days > 1 ? "s" : ""}</b><button data-action="days" data-d="1">+</button></div>
      </div>
      <div>
        <p class="small muted" style="margin:0 0 6px">Repas à prévoir</p>
        <div class="chips">${META.meals.map((m) => `<button class="chip ${s.meals.includes(m.id) ? "on" : ""}" data-action="toggle-meal" data-id="${m.id}">${m.emoji} ${m.label}</button>`).join("")}</div>
      </div>
    </div>
  </div>

  <div class="card">
    <h2><span class="num">5</span> Ton style de cuisine</h2>
    <p class="sub">Combine plusieurs styles : on cherche les recettes qui collent le mieux.</p>
    <div class="chips">${META.styles.map((st) => `<button class="chip style-chip ${s.styles.includes(st.id) ? "on" : ""}" data-action="toggle-style" data-id="${st.id}"><span class="t">${st.emoji} ${st.label}</span><small>${st.desc}</small></button>`).join("")}</div>
  </div>

  <div class="grid-2">
    <div class="card">
      <h2><span class="num">6</span> Régime & allergies</h2>
      <div class="seg" style="margin:12px 0">
        ${[["all", "🍽️ Tout"], ["vegetarien", "🥕 Végétarien"], ["vegan", "🌱 Vegan"]].map(([id, l]) => `<button class="${s.diet === id ? "on" : ""}" data-action="diet" data-id="${id}">${l}</button>`).join("")}
      </div>
      <div class="chips">${EXCLUSIONS.map((x) => `<button class="chip ${s.exclusions.includes(x.id) ? "on" : ""}" data-action="toggle-excl" data-id="${x.id}">${x.e} ${x.label}</button>`).join("")}</div>
    </div>
    <div class="card">
      <h2><span class="num">7</span> Options</h2>
      <label class="switch"><input type="checkbox" data-field="have_basics" ${s.have_basics ? "checked" : ""}><span class="knob"></span>
        <span><b>J'ai déjà les basiques</b><small>Huile, farine, épices… ne sont pas ajoutés à la liste.</small></span></label>
      <label class="switch"><input type="checkbox" data-field="batch" ${s.batch ? "checked" : ""}><span class="knob"></span>
        <span><b>Cuisiner en double (restes)</b><small>Le dîner sert aussi de déjeuner le lendemain : moins de cuisine, moins cher.</small></span></label>
    </div>
  </div>

  <div class="cta-bar no-print">
    <button class="btn primary big" data-action="generate">✨ Générer ma semaine & ma liste de courses</button>
  </div>
  <p class="footer-note">Prix estimés (produits marque distributeur, moyennes 2025-2026) ajustés selon l'indice de prix de chaque enseigne. Les prix réels varient selon le magasin et les promos.</p>`;
}

function renderStoreSelected() {
  const s = state.settings;
  const c = chainById(s.chain);
  const st = s.store;
  return `<div class="store-selected">
    <span class="store-dot" style="background:${c.color}">${initials(c.name)}</span>
    <div style="flex:1;min-width:0">
      <b>${esc(st ? st.name : c.name)}</b>
      <div class="small muted">${st ? esc(st.address || c.name) + " · " : ""}Niveau de prix ${priceLevel(c.index)} (indice ${c.index.toFixed(2).replace(".", ",")})</div>
    </div>
  </div>`;
}

/* ------------------------------------------------------------------ */
/* Vue : Ma semaine                                                     */
/* ------------------------------------------------------------------ */
function emptyView(e, title, text) {
  return `<div class="empty"><div class="e">${e}</div><h2>${title}</h2><p>${text}</p><button class="btn primary" data-action="tab" data-tab="plan">🧭 Planifier ma semaine</button></div>`;
}

function renderWeek() {
  const p = state.plan;
  if (!p) return emptyView("📅", "Pas encore de semaine", "Entre ton budget et tes préférences pour obtenir tes repas et ta liste de courses.");
  const pct = Math.min(100, (p.total / p.budget) * 100);
  const store = p.settings.store;
  const maxCmp = Math.max(...p.compare.map((c) => c.total));
  const notCovered = META.meals.filter((m) => !p.settings.meals.includes(m.id)).map((m) => m.label.toLowerCase());
  return `
  <div class="summary">
    <div class="card">
      <div class="row" style="justify-content:space-between">
        <span class="small muted">🏪 ${esc(store ? store.name : p.chain.name)} · ${p.settings.days} jours · ${p.settings.members.length} pers.</span>
        <span class="tag ${p.over_budget ? "o" : "g"}">${p.over_budget ? "Au-dessus du budget" : "Dans le budget ✓"}</span>
      </div>
      <div class="total-big" style="margin-top:8px">${eur(p.total)} <small>/ ${eur(p.budget)}</small></div>
      <div class="gauge ${p.over_budget ? "over" : ""}"><div style="width:${pct}%"></div></div>
      <div class="small muted">${p.over_budget ? `Dépassement de ${eur(-p.remaining)}` : `Il te reste <b>${eur(p.remaining)}</b> pour les extras (café, goûters, produits ménagers…)`}</div>
      ${p.leftover_value > 0.5 ? `<div class="small muted" style="margin-top:4px">🧺 Tu consommes ≈ <b>${eur(p.consumed)}</b> cette semaine ; il te restera ≈ <b>${eur(p.leftover_value)}</b> de produits (riz, pâtes, épices…) pour la suite.</div>` : ""}
      <div class="stat-row">
        <div class="stat"><b>${p.stats.meals}</b><small>repas planifiés</small></div>
        <div class="stat"><b>${eur(p.stats.cost_per_meal_person)}</b><small>par repas / pers.</small></div>
        <div class="stat"><b>${p.stats.distinct_recipes}</b><small>recettes</small></div>
        <div class="stat"><b>${String(p.stats.fruits_veg_portions).replace(".", ",")}</b><small>portions fruits & légumes / j</small></div>
      </div>
      ${p.warnings.map((w) => `<div class="alert ${p.over_budget ? "danger" : ""}">⚠️ ${esc(w)}</div>`).join("")}
      <div class="row no-print" style="margin-top:14px">
        <button class="btn primary" data-action="tab" data-tab="list">🧾 Voir la liste de courses</button>
        <button class="btn" data-action="regenerate">🔀 Autre proposition</button>
        <button class="btn ghost" data-action="tab" data-tab="plan">⚙️ Modifier</button>
      </div>
    </div>
    <div>
      <div class="card">
        <h2>💪 Apports par personne</h2>
        <p class="sub">Moyenne par jour sur les repas planifiés${notCovered.length ? ` (hors ${notCovered.join(", ")})` : ""}.</p>
        <div class="nutri">${p.nutrition.map((n) => `
          <div class="nutri-item">
            <div class="nutri-head"><b>${n.emoji} ${esc(p.settings.members[n.member]?.name || n.name)} <span class="muted small">· ${n.label}</span></b></div>
            <div class="nutri-head small"><span>🔥 ${n.kcal} kcal</span><span class="muted">repère ${n.kcal_target}</span></div>
            <div class="mini-bar"><div style="width:${Math.min(100, (n.kcal / n.kcal_target) * 100)}%"></div></div>
            <div class="nutri-head small"><span>🥩 ${n.prot} g protéines</span><span class="muted">repère ${n.prot_target} g</span></div>
            <div class="mini-bar p"><div style="width:${Math.min(100, (n.prot / n.prot_target) * 100)}%"></div></div>
          </div>`).join("")}</div>
      </div>
      <div class="card">
        <h2>🏷️ Même panier ailleurs</h2>
        <p class="sub">Touche une enseigne pour recalculer ta liste chez elle.</p>
        ${p.compare.map((c) => `<button class="compare-row ${c.chain === p.chain.id ? "cur" : ""}" data-action="switch-chain" data-id="${c.chain}">
          <span class="nm">${esc(c.name)}</span><span class="bar"><div style="width:${(c.total / maxCmp) * 100}%;background:${c.color}"></div></span><span class="pr">${eur(c.total)}</span></button>`).join("")}
      </div>
    </div>
  </div>

  <h2 style="margin:22px 4px 10px">🗓️ Tes repas</h2>
  <div class="days">${p.days.map((d) => `
    <div class="card day">
      <h3>${d.name}<small>${d.meals.length} repas</small></h3>
      ${d.meals.map((m) => {
        const r = m.recipe ? p.recipes[m.recipe] : null;
        if (!r) return `<div class="meal"><span class="remoji">🤷</span><div class="mi"><span class="ml">${m.label}</span><span class="mn muted">Aucune recette compatible</span></div></div>`;
        return `<div class="meal">
          <span class="remoji">${r.emoji}</span>
          <div class="mi" data-action="show-recipe" data-id="${r.id}">
            <span class="ml">${m.emoji} ${m.label}</span>
            <span class="mn">${esc(r.name)}</span>
            <span class="mx">${m.cook ? `⏱ ${r.time} min · ` : ""}${eur(r.cost_per_person)}/pers.</span>
            ${m.note ? `<div class="note">${m.note}</div>` : ""}
          </div>
          ${m.cook ? `<button class="btn sm swap no-print" data-action="swap" data-group="${m.group}" title="Changer de recette">🔄</button>` : ""}
        </div>`; }).join("")}
    </div>`).join("")}
  </div>`;
}

/* ------------------------------------------------------------------ */
/* Vue : Liste de courses                                               */
/* ------------------------------------------------------------------ */
function renderList() {
  const p = state.plan;
  if (!p) return emptyView("🧾", "Ta liste est vide", "Génère ta semaine pour obtenir une liste de courses toute faite, rangée par rayon.");
  const all = p.shopping.flatMap((s) => s.items);
  const done = all.filter((i) => state.checked[i.id]).length;
  const store = p.settings.store;
  return `
  <div class="card">
    <div class="list-head">
      <div>
        <h2>🧾 Liste de courses</h2>
        <p class="small muted" style="margin:4px 0 0">🏪 ${esc(store ? store.name + (store.address ? " — " + store.address : "") : p.chain.name)}</p>
      </div>
      <div style="text-align:right">
        <div class="total-big" style="font-size:30px">${eur(p.total)}</div>
        <span class="progress-txt">${done}/${all.length} articles dans le caddie</span>
      </div>
    </div>
    <div class="gauge"><div style="width:${all.length ? (done / all.length) * 100 : 0}%"></div></div>
    <div class="row no-print" style="margin-top:10px">
      <button class="btn sm" data-action="copy-list">📋 Copier</button>
      ${navigator.share ? `<button class="btn sm" data-action="share-list">📤 Partager</button>` : ""}
      <button class="btn sm" data-action="print">🖨️ Imprimer</button>
      ${done ? `<button class="btn sm ghost" data-action="uncheck-all">↺ Tout décocher</button>` : ""}
    </div>
  </div>
  ${p.shopping.map((s) => `
    <div class="card rayon">
      <h3><span>${s.emoji} ${s.label}</span><small>${eur(s.subtotal)}</small></h3>
      ${s.items.map((i) => `
        <div class="item ${state.checked[i.id] ? "done" : ""}" data-action="check" data-id="${i.id}">
          <span class="box">${state.checked[i.id] ? "✓" : ""}</span>
          <div class="ib">
            <div class="iname">${i.packs > 1 ? `<b>${i.packs} ×</b> ` : ""}${esc(i.name)} <span class="muted small">(${esc(i.pack_label)})</span></div>
            <div class="imeta">Besoin : ${i.needed}${i.leftover ? ` · il restera ≈ ${i.leftover}` : ""}</div>
            <div class="imeta">Pour : ${i.used_in.map(esc).join(", ")}</div>
          </div>
          <div class="iprice">${eur(i.total)}${i.packs > 1 ? `<small>${eur(i.unit_price)} l'unité</small>` : ""}</div>
        </div>`).join("")}
    </div>`).join("")}
  ${p.staples_owned.length ? `<div class="card"><h3>🧂 Vérifie tes placards</h3><p class="small muted">Tu as indiqué avoir les basiques. Assure-toi d'en avoir assez :</p>
    <div class="chips">${p.staples_owned.map((x) => `<span class="chip">${esc(x.name)} <small>${x.needed}</small></span>`).join("")}</div></div>` : ""}
  <p class="footer-note">Prix estimés pour ${esc(p.chain.name)}. Les prix réels varient selon le magasin et les promotions.</p>`;
}

function listAsText() {
  const p = state.plan;
  const lines = [`🛒 Liste de courses MarketSup — ${p.chain.name} — total estimé ${eur(p.total)}`, ""];
  for (const s of p.shopping) {
    lines.push(`${s.emoji} ${s.label.toUpperCase()}`);
    for (const i of s.items) lines.push(`${state.checked[i.id] ? "☑" : "☐"} ${i.packs > 1 ? i.packs + " × " : ""}${i.name} (${i.pack_label}) — ${eur(i.total)}`);
    lines.push("");
  }
  lines.push("🗓️ MENUS");
  for (const d of p.days) lines.push(`${d.name} : ${d.meals.map((m) => `${m.label} — ${m.recipe ? p.recipes[m.recipe].name : "—"}`).join(" | ")}`);
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* Vue : Recettes                                                       */
/* ------------------------------------------------------------------ */
function renderRecipes() {
  const s = state.settings;
  const idx = chainById(s.chain).index;
  const q = ui.recipeQuery.trim().toLowerCase();
  let list = META.recipes.filter((r) => r.meal === ui.recipeMeal);
  if (q) list = list.filter((r) => (r.name + " " + r.ingredients.map((i) => i.name).join(" ")).toLowerCase().includes(q));
  for (const f of ui.recipeFilters) {
    if (f === "vegetarien") list = list.filter((r) => r.flags.vegetarien);
    else if (f === "vegan") list = list.filter((r) => r.flags.vegan);
    else if (f === "mine") list = list.filter((r) => recipeFits(r));
    else list = list.filter((r) => r.tags.includes(f));
  }
  const sorters = {
    score: (a, b) => a.name.localeCompare(b.name, "fr"),
    price: (a, b) => a.ref_cost - b.ref_cost,
    time: (a, b) => a.time - b.time,
    prot: (a, b) => b.nutrition.prot - a.nutrition.prot,
  };
  list.sort(sorters[ui.recipeSort]);
  const filterChips = [...META.styles.map((st) => [st.id, `${st.emoji} ${st.label}`]), ["vegetarien", "🥕 Végétarien"], ["vegan", "🌱 Vegan"], ["mine", "✅ Compatibles avec mon régime"]];
  return `
  <div class="hero"><h1>📖 Recettes</h1><p>${META.recipes.length} recettes simples avec des produits de supermarché. Prix calculés pour <b>${esc(chainById(s.chain).name)}</b>.</p></div>
  <div class="card filters">
    <div class="row">
      <input class="input" style="flex:1 1 220px" placeholder="🔎 Chercher une recette ou un ingrédient (poulet, lentilles…)" value="${esc(ui.recipeQuery)}" data-field="recipe-q">
      <select class="input" data-field="recipe-sort">
        ${[["score", "A → Z"], ["price", "Moins cher"], ["time", "Plus rapide"], ["prot", "Plus protéiné"]].map(([v, l]) => `<option value="${v}" ${ui.recipeSort === v ? "selected" : ""}>${l}</option>`).join("")}
      </select>
    </div>
    <div class="seg">${[["main", "🍽️ Plats"], ["petitdej", "☕ Petits-déj"], ["collation", "🍌 Collations"]].map(([id, l]) => `<button class="${ui.recipeMeal === id ? "on" : ""}" data-action="recipe-meal" data-id="${id}">${l}</button>`).join("")}</div>
    <div class="chips">${filterChips.map(([id, l]) => `<button class="chip ${ui.recipeFilters.includes(id) ? "on" : ""}" data-action="recipe-filter" data-id="${id}">${l}</button>`).join("")}</div>
  </div>
  <p class="small muted" style="margin:0 4px">${list.length} recette${list.length > 1 ? "s" : ""}</p>
  <div class="recipe-grid">${list.map((r) => `
    <button class="rcard" data-action="show-recipe" data-id="${r.id}">
      <span class="big">${r.emoji}</span>
      <b>${esc(r.name)}</b>
      <div class="kv"><span>⏱ <b>${r.time} min</b></span><span>💶 <b>${eur(r.ref_cost * idx)}</b>/portion</span></div>
      <div class="kv"><span>🔥 ${Math.round(r.nutrition.kcal)} kcal</span><span>🥩 ${Math.round(r.nutrition.prot)} g prot.</span></div>
      <div class="tags">${r.flags.vegan ? `<span class="tag g">🌱 Vegan</span>` : r.flags.vegetarien ? `<span class="tag g">🥕 Végé</span>` : ""}${r.tags.slice(0, 3).map((t) => `<span class="tag">${tagLabel(t)}</span>`).join("")}</div>
    </button>`).join("") || `<div class="empty"><div class="e">🤔</div><p>Aucune recette ne correspond à ces filtres.</p></div>`}
  </div>`;
}

/* ------------------------------------------------------------------ */
/* Modales                                                              */
/* ------------------------------------------------------------------ */
function openModal(html) { $("#modalBody").innerHTML = html; $("#modal").hidden = false; document.body.style.overflow = "hidden"; }
function closeModal() { $("#modal").hidden = true; document.body.style.overflow = ""; }

function showRecipe(id) {
  const r = recipeById(id);
  const inPlan = state.plan && state.plan.recipes[id];
  const f = factors(inPlan ? state.plan.settings : state.settings);
  const n = r.nutrition;
  const idx = chainById((inPlan ? state.plan.settings : state.settings).chain).index;
  const household = r.ingredients.map((i) => ({ name: i.name, display: fmtQty(i, i.qty * (i.prot ? f.prot : f.base)) }));
  const nb = (inPlan ? state.plan.settings : state.settings).members.length;
  openModal(`
    <div class="r-emoji">${r.emoji}</div>
    <h2>${esc(r.name)}</h2>
    <div class="tags" style="margin:8px 0">
      ${r.flags.vegan ? `<span class="tag g">🌱 Vegan</span>` : r.flags.vegetarien ? `<span class="tag g">🥕 Végétarien</span>` : ""}
      ${r.tags.map((t) => `<span class="tag">${tagLabel(t)}</span>`).join("")}
      ${r.flags.gluten ? "" : `<span class="tag">Sans gluten</span>`}${r.flags.lactose ? "" : `<span class="tag">Sans lactose</span>`}
    </div>
    <div class="kv" style="font-size:14px"><span>⏱ <b>${r.time} min</b></span><span>💶 <b>${eur(inPlan ? inPlan.cost_per_person : r.ref_cost * idx)}</b> /pers.</span></div>
    <div class="macro-grid">
      <div><b>${Math.round(n.kcal)}</b><small>kcal</small></div>
      <div><b>${Math.round(n.prot)} g</b><small>protéines</small></div>
      <div><b>${Math.round(n.carbs)} g</b><small>glucides</small></div>
      <div><b>${Math.round(n.fat)} g</b><small>lipides</small></div>
    </div>
    <p class="small muted" style="margin-top:-4px">Valeurs pour une portion « appétit normal ».</p>
    <h3 style="margin-top:16px">🛒 Ingrédients pour ton foyer <span class="muted small">(${nb} pers.)</span></h3>
    <ul class="ing-list">${household.map((i) => `<li><span>${esc(i.name)}</span><b>${i.display}</b></li>`).join("")}</ul>
    <p class="small muted">Portions ajustées selon chaque profil (sportif, enfant, gros mangeur…). + sel & poivre.</p>
    <h3 style="margin-top:16px">👩‍🍳 Préparation</h3>
    <ol class="steps">${r.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>`);
}

async function showAlternatives(group) {
  const p = state.plan;
  loading(true, "On cherche d'autres idées…");
  try {
    const { alternatives } = await api("/api/alternatives", { settings: p.settings, assignment: p.assignment, group });
    const cur = p.recipes[p.assignment[group]];
    openModal(`
      <h2>🔄 Remplacer « ${esc(cur ? cur.name : "")} »</h2>
      <p class="small muted">L'écart de prix tient compte des ingrédients déjà achetés pour tes autres repas.</p>
      <div style="margin-top:12px">${alternatives.map((a) => `
        <button class="alt" data-action="choose-alt" data-group="${group}" data-id="${a.id}">
          <span class="remoji">${a.emoji}</span>
          <div class="ai"><b>${esc(a.name)}</b>
            <div class="kv"><span>⏱ ${a.time} min</span><span>🥩 ${Math.round(a.nutrition.prot)} g</span><span>🔥 ${Math.round(a.nutrition.kcal)} kcal</span>${a.already_used ? `<span>· déjà au menu</span>` : ""}</div>
            ${a.fits ? "" : `<div class="small" style="color:var(--danger)">Dépasse le budget</div>`}
          </div>
          <span class="delta ${a.delta <= 0 ? "minus" : "plus"}">${Math.abs(a.delta) < 0.01 ? "même prix" : (a.delta < 0 ? "−" : "+") + eur(Math.abs(a.delta))}</span>
        </button>`).join("") || `<p class="muted">Aucune autre recette compatible.</p>`}</div>`);
  } catch (e) { toast("😕 " + e.message); }
  loading(false);
}

/* ------------------------------------------------------------------ */
/* Actions                                                              */
/* ------------------------------------------------------------------ */
async function generate() {
  const s = state.settings;
  if (!s.meals.length) return toast("Choisis au moins un repas à prévoir");
  loading(true, "On compose ta semaine…");
  try {
    const plan = await api("/api/plan", { settings: s });
    state.plan = plan; state.checked = {};
    save();
    setTab("week");
    toast(plan.over_budget ? "⚠️ Budget un peu juste, regarde les conseils" : "✅ Semaine prête !");
  } catch (e) { toast("😕 " + e.message); }
  loading(false);
}

async function reevaluate(assignment, settingsPatch = {}) {
  const settings = { ...state.plan.settings, ...settingsPatch };
  loading(true, "Mise à jour de ta liste…");
  try {
    const plan = await api("/api/evaluate", { settings, assignment });
    state.plan = plan;
    Object.assign(state.settings, settingsPatch);
    save(); render();
  } catch (e) { toast("😕 " + e.message); }
  loading(false);
}

function locate() {
  if (!navigator.geolocation) { ui.storeMsg = "La géolocalisation n'est pas disponible sur ce navigateur."; return render(); }
  ui.storeMsg = "📡 Localisation en cours…"; ui.geoResults = []; render();
  navigator.geolocation.getCurrentPosition(
    (pos) => searchStores(pos.coords.latitude, pos.coords.longitude, "autour de toi"),
    (err) => { ui.storeMsg = "Impossible d'obtenir ta position (" + (err.code === 1 ? "permission refusée" : "indisponible") + "). Essaie avec ta ville ou ton code postal."; render(); },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
}

async function searchStores(lat, lon, where) {
  ui.storeMsg = "🔎 Recherche des supermarchés…"; ui.stores = []; ui.geoResults = []; render();
  try {
    let { stores } = await api(`/api/nearby?lat=${lat}&lon=${lon}&radius=3000`);
    if (stores.length < 3) ({ stores } = await api(`/api/nearby?lat=${lat}&lon=${lon}&radius=10000`));
    ui.stores = stores;
    ui.storeMsg = stores.length ? `${stores.length} supermarché${stores.length > 1 ? "s" : ""} trouvé${stores.length > 1 ? "s" : ""} ${where}. Touche celui où tu vas.` : "Aucun supermarché trouvé à proximité. Choisis une enseigne ci-dessous.";
  } catch (e) {
    ui.storeMsg = "Recherche impossible pour le moment (connexion ?). Choisis une enseigne ci-dessous.";
  }
  render();
}

function applyPreset(id) {
  const p = PRESETS.find((x) => x.id === id);
  Object.assign(state.settings, structuredClone(p.s), { exclusions: [], days: 7 });
  save(); render();
  toast(`${p.e} Profil « ${p.t} » appliqué — ajuste puis génère !`);
}

const toggleIn = (arr, v) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

document.addEventListener("click", async (ev) => {
  const el = ev.target.closest("[data-action]");
  if (!el) return;
  const a = el.dataset.action;
  const s = state.settings;
  switch (a) {
    case "tab": return setTab(el.dataset.tab);
    case "preset": return applyPreset(el.dataset.id);
    case "geolocate": return locate();
    case "pick-place": { const g = ui.geoResults[+el.dataset.i]; return searchStores(g.lat, g.lon, "près de " + g.label); }
    case "pick-store": {
      const st = ui.stores[+el.dataset.i];
      s.chain = st.chain; s.store = { name: st.name, address: st.address, lat: st.lat, lon: st.lon };
      ui.stores = []; ui.storeMsg = ""; save(); render(); return toast(`🏪 ${st.name} sélectionné`);
    }
    case "pick-chain": s.chain = el.dataset.id; s.store = null; save(); return render();
    case "add-member": s.members.push({ profile: "normal", name: "" }); save(); return render();
    case "del-member": s.members.splice(+el.dataset.i, 1); save(); return render();
    case "days": s.days = Math.min(7, Math.max(1, s.days + +el.dataset.d)); save(); return render();
    case "toggle-meal": s.meals = toggleIn(s.meals, el.dataset.id); save(); return render();
    case "toggle-style": s.styles = toggleIn(s.styles, el.dataset.id); save(); return render();
    case "toggle-excl": s.exclusions = toggleIn(s.exclusions, el.dataset.id); save(); return render();
    case "diet": s.diet = el.dataset.id; save(); return render();
    case "generate": return generate();
    case "regenerate": s.seed = (s.seed || 1) + 1; return generate();
    case "show-recipe": return showRecipe(el.dataset.id);
    case "close-modal": return closeModal();
    case "swap": return showAlternatives(+el.dataset.group);
    case "choose-alt": {
      const asg = [...state.plan.assignment]; asg[+el.dataset.group] = el.dataset.id;
      closeModal(); await reevaluate(asg); return toast("✅ Recette remplacée, liste mise à jour");
    }
    case "switch-chain": {
      const id = el.dataset.id;
      if (id === state.plan.chain.id) return;
      const keepStore = state.plan.settings.store && state.plan.settings.chain === id;
      await reevaluate(state.plan.assignment, { chain: id, store: keepStore ? state.plan.settings.store : null });
      return toast(`🏪 Prix recalculés pour ${chainById(id).name}`);
    }
    case "check": state.checked[el.dataset.id] = !state.checked[el.dataset.id]; save(); return render();
    case "uncheck-all": state.checked = {}; save(); return render();
    case "copy-list":
      try { await navigator.clipboard.writeText(listAsText()); toast("📋 Liste copiée"); } catch { toast("Copie impossible"); }
      return;
    case "share-list":
      try { await navigator.share({ title: "Ma liste de courses", text: listAsText() }); } catch { /* annulé */ }
      return;
    case "print": return window.print();
    case "recipe-meal": ui.recipeMeal = el.dataset.id; return render();
    case "recipe-filter": ui.recipeFilters = toggleIn(ui.recipeFilters, el.dataset.id); return render();
  }
});

document.addEventListener("submit", async (ev) => {
  const form = ev.target.closest("[data-form=geocode]");
  if (!form) return;
  ev.preventDefault();
  const q = form.q.value.trim();
  if (q.length < 2) return;
  ui.storeMsg = "🔎 Recherche du lieu…"; ui.stores = []; render();
  try {
    const { results } = await api(`/api/geocode?q=${encodeURIComponent(q)}`);
    if (!results.length) { ui.storeMsg = "Lieu introuvable. Essaie un code postal (ex. 75011)."; return render(); }
    if (results.length === 1) return searchStores(results[0].lat, results[0].lon, "près de " + results[0].label);
    ui.geoResults = results; ui.storeMsg = "Précise le lieu :"; render();
  } catch (e) { ui.storeMsg = "Recherche impossible pour le moment (connexion ?)."; render(); }
});

let budgetTimer;
document.addEventListener("input", (ev) => {
  const el = ev.target;
  const s = state.settings;
  if (el.dataset.memberName !== undefined) { s.members[+el.dataset.memberName].name = el.value; save(); return; }
  const f = el.dataset.field;
  if (f === "budget" || f === "budget-range") {
    const v = Math.max(0, Math.round(+el.value || 0));
    s.budget = v; save();
    const inpB = $("[data-field=budget]"); if (inpB) inpB.style.width = `${String(v).length + 1.2}ch`;
    if (f === "budget-range") { if (inpB) inpB.value = v; }
    else { const rg = $("[data-field=budget-range]"); if (rg) rg.value = Math.min(400, v); }
    clearTimeout(budgetTimer);
    budgetTimer = setTimeout(() => { if (s.budget >= 5) { const focused = document.activeElement?.dataset.field; render(); if (focused === "budget") { const i = $("[data-field=budget]"); i.focus(); i.setSelectionRange?.(99, 99); } } }, 500);
    return;
  }
  if (f === "recipe-q") {
    ui.recipeQuery = el.value;
    const pos = el.selectionStart;
    render();
    const i = $("[data-field=recipe-q]"); i.focus(); i.setSelectionRange(pos, pos);
  }
});

document.addEventListener("change", (ev) => {
  const el = ev.target;
  const s = state.settings;
  if (el.dataset.memberProfile !== undefined) { s.members[+el.dataset.memberProfile].profile = el.value; save(); return render(); }
  const f = el.dataset.field;
  if (f === "have_basics" || f === "batch") { s[f] = el.checked; save(); return; }
  if (f === "recipe-sort") { ui.recipeSort = el.value; return render(); }
  if (f === "budget" && s.budget < 5) { s.budget = 5; save(); render(); }
});

document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") closeModal(); });

/* ------------------------------------------------------------------ */
(async function init() {
  try {
    META = await api("/api/meta");
  } catch (e) {
    document.getElementById("app").innerHTML = `<div class="empty"><div class="e">🔌</div><h2>Serveur injoignable</h2><p>Lance <code>python3 server.py</code> puis recharge la page.</p></div>`;
    return;
  }
  if (!META.chains.find((c) => c.id === state.settings.chain)) state.settings.chain = "carrefour";
  setTab(ui.tab);
})();

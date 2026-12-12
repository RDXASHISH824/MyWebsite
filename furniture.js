// HP INTERIORS — Furniture catalogue UI
(function () {
  const data = window.HP_FURNITURE;
  if (!data) return;

  const wa = (text) => `https://wa.me/${data.whatsapp}?text=${encodeURIComponent(text)}`;
  const catName = (id) => (data.categories.find(c => c.id === id) || {}).name || "Furniture";

  // Populate nav dropdown menu (all pages)
  const menu = document.getElementById("furnitureMenu");
  if (menu) {
    menu.innerHTML = data.categories.map(c =>
      `<a href="furniture.html?category=${encodeURIComponent(c.id)}#products">${c.name}</a>`
    ).join("");
  }

  // Dropdown accessibility
  document.querySelectorAll(".nav-dropdown").forEach(dd => {
    const toggle = dd.querySelector(".nav-dropdown-toggle");
    if (!toggle) return;
    const open = (v) => { dd.classList.toggle("open", v); toggle.setAttribute("aria-expanded", v ? "true" : "false"); };
    toggle.addEventListener("click", (e) => { if (window.matchMedia("(max-width: 700px)").matches) { e.preventDefault(); open(!dd.classList.contains("open")); } });
    toggle.addEventListener("keydown", (e) => { if (e.key === "Escape") { open(false); toggle.focus(); } if (e.key === "Enter" || e.key === " ") { if (window.matchMedia("(max-width: 700px)").matches) { e.preventDefault(); open(!dd.classList.contains("open")); } } });
    dd.addEventListener("mouseenter", () => { if (!window.matchMedia("(max-width: 700px)").matches) open(true); });
    dd.addEventListener("mouseleave", () => { if (!window.matchMedia("(max-width: 700px)").matches) open(false); });
    dd.addEventListener("focusin", () => open(true));
    dd.addEventListener("focusout", (e) => { if (!dd.contains(e.relatedTarget)) open(false); });
  });

  // Category grid
  const cg = document.getElementById("categoryGrid");
  if (cg) {
    cg.innerHTML = data.categories.map(c => `
      <article class="category-card">
        <img src="${c.image}" alt="${c.name} — HP INTERIORS" loading="lazy">
        <div class="category-body">
          <h3>${c.name}</h3>
          <p>${c.desc}</p>
          <a class="button" href="furniture.html?category=${encodeURIComponent(c.id)}#products">View Collection</a>
        </div>
      </article>`).join("");
  }

  // Catalogue
  const grid = document.getElementById("productGrid");
  const search = document.getElementById("productSearch");
  const filter = document.getElementById("categoryFilter");
  const empty = document.getElementById("emptyState");

  if (grid && filter) {
    data.categories.forEach(c => {
      const o = document.createElement("option");
      o.value = c.id; o.textContent = c.name; filter.appendChild(o);
    });
    const params = new URLSearchParams(location.search);
    if (params.get("category")) filter.value = params.get("category");

    function render() {
      const q = (search ? search.value : "").trim().toLowerCase();
      const cat = filter.value;
      const list = data.products.filter(p =>
        (!cat || p.category === cat) &&
        (!q || p.name.toLowerCase().includes(q) || catName(p.category).toLowerCase().includes(q))
      );
      grid.innerHTML = list.map(p => `
        <article class="product-card">
          <a href="product.html?id=${encodeURIComponent(p.id)}" class="product-image-link">
            <img src="${p.image}" alt="${p.name} — ${catName(p.category)}" loading="lazy">
          </a>
          <div class="product-body">
            <span class="product-category">${catName(p.category)}</span>
            <h3>${p.name}</h3>
            <p>${p.desc}</p>
            <div class="product-actions">
              <a class="button" href="product.html?id=${encodeURIComponent(p.id)}">View Details</a>
              <button type="button" class="button fav-btn" data-fav="${p.id}" aria-label="Save ${p.name} to wishlist">♡ Wishlist</button>
              <a class="button whatsapp-button" href="${wa(`Hello HP INTERIORS, I would like to enquire about ${p.name} (${catName(p.category)}). Reference: furniture catalogue.`)}" target="_blank" rel="noopener">Enquire on WhatsApp</a>
            </div>
          </div>
        </article>`).join("");
      if (empty) empty.hidden = list.length > 0;
      if(window.HP_ACCOUNT && HP_ACCOUNT.configured()) bindFavs(list);
    }
    async function bindFavs(list){ try{ const favs=await HP_ACCOUNT.listFavourites(); const ids=new Set(favs.map(f=>f.product_id)); grid.querySelectorAll('[data-fav]').forEach(btn=>{ const on=ids.has(btn.dataset.fav); btn.textContent=on?'♥ Saved':'♡ Wishlist'; btn.setAttribute('aria-pressed',on); btn.onclick=async()=>{ const prod=list.find(x=>x.id===btn.dataset.fav); const r=await HP_ACCOUNT.toggleFavourite(prod); if(r.ok){ btn.textContent=r.added?'♥ Saved':'♡ Wishlist'; btn.setAttribute('aria-pressed',!!r.added);} }; }); }catch(e){} }
    render();
    if (search) search.addEventListener("input", render);
    filter.addEventListener("change", () => { const u = new URL(location); if (filter.value) u.searchParams.set("category", filter.value); else u.searchParams.delete("category"); history.replaceState(null, "", u); render(); });
  }
})();
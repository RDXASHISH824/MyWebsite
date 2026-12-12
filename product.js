// HP INTERIORS — Product detail page
(function () {
  const data = window.HP_FURNITURE;
  if (!data) return;

  const wa = (text) => `https://wa.me/${data.whatsapp}?text=${encodeURIComponent(text)}`;
  const catName = (id) => (data.categories.find(c => c.id === id) || {}).name || "Furniture";

  // Populate nav dropdown menu
  const menu = document.getElementById("furnitureMenu");
  if (menu) {
    menu.innerHTML = data.categories.map(c =>
      `<a href="furniture.html?category=${encodeURIComponent(c.id)}#products">${c.name}</a>`
    ).join("");
  }
  document.querySelectorAll(".nav-dropdown").forEach(dd => {
    const toggle = dd.querySelector(".nav-dropdown-toggle");
    if (!toggle) return;
    const open = (v) => { dd.classList.toggle("open", v); toggle.setAttribute("aria-expanded", v ? "true" : "false"); };
    toggle.addEventListener("click", (e) => { if (window.matchMedia("(max-width: 700px)").matches) { e.preventDefault(); open(!dd.classList.contains("open")); } });
    toggle.addEventListener("keydown", (e) => { if (e.key === "Escape") { open(false); toggle.focus(); } });
    dd.addEventListener("mouseenter", () => { if (!window.matchMedia("(max-width: 700px)").matches) open(true); });
    dd.addEventListener("mouseleave", () => { if (!window.matchMedia("(max-width: 700px)").matches) open(false); });
    dd.addEventListener("focusin", () => open(true));
    dd.addEventListener("focusout", (e) => { if (!dd.contains(e.relatedTarget)) open(false); });
  });

  const params = new URLSearchParams(location.search);
  const product = data.products.find(p => p.id === params.get("id"));
  const detail = document.getElementById("productDetail");
  const bc = document.getElementById("breadcrumbName");

  if (!product || !detail) {
    if (detail) detail.innerHTML = `<h1>Product not found</h1><p>The requested product could not be found. <a href="furniture.html">Return to the catalogue</a>.</p>`;
    return;
  }

  document.title = `${product.name} | HP INTERIORS`;
  if (bc) bc.textContent = product.name;

  const gallery = (product.gallery && product.gallery.length ? product.gallery : [product.image]);
  const cat = catName(product.category);
  const waLink = wa(`Hello HP INTERIORS, I would like to enquire about ${product.name} (${cat}). Reference: product page ${location.href}`);

  detail.innerHTML = `
    <div class="product-gallery">
      <img id="mainProductImage" src="${gallery[0]}" alt="${product.name} — ${cat}" loading="lazy">
      ${gallery.length > 1 ? `<div class="product-thumbs">${gallery.map((src, i) => `<button type="button" class="thumb ${i===0?'active':''}" data-src="${src}" aria-label="View image ${i+1}"><img src="${src}" alt="" loading="lazy"></button>`).join("")}</div>` : ""}
    </div>
    <div class="product-info-panel">
      <p class="eyebrow">${cat.toUpperCase()}</p>
      <h1>${product.name}</h1>
      <p class="product-lead">${product.desc}</p>
      <dl class="product-specs">
        <dt>Category</dt><dd>${cat}</dd>
        <dt>Material</dt><dd>Enquire for Custom Options</dd>
        <dt>Dimensions</dt><dd>Enquire for Custom Options</dd>
        <dt>Finishes / Colours</dt><dd>Enquire for Custom Options</dd>
        <dt>Customisation</dt><dd>${product.custom || "Available on enquiry."}</dd>
      </dl>
      <div class="product-actions">
        <a class="button whatsapp-button" href="${waLink}" target="_blank" rel="noopener">Enquire on WhatsApp</a>
        <button type="button" class="button" id="favProductBtn">♡ Save to Wishlist</button>
        <a class="button" href="quote.html?product=${encodeURIComponent(product.name)}">Request a Quote</a>
        ${window.HP_VISUALIZER && window.HP_VISUALIZER.products && window.HP_VISUALIZER.products[product.id] && window.HP_VISUALIZER.products[product.id].ready ? `<a class="button viz-cta" href="visualizer.html?product=${encodeURIComponent(product.id)}">Customize in 3D</a>` : ""}
        <a class="premium-button" href="furniture.html">Back to Catalogue</a>
      </div>
      <p id="favMsg" class="acct-msg" hidden></p>
    </div>`;

  detail.querySelectorAll(".thumb").forEach(btn => {
    btn.addEventListener("click", () => {
      const img = document.getElementById("mainProductImage");
      if (img) img.src = btn.dataset.src;
      detail.querySelectorAll(".thumb").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
    });
  });

  // Related
  const related = data.products.filter(p => p.category === product.category && p.id !== product.id).slice(0, 3);
  const relSection = document.getElementById("relatedSection");
  const relGrid = document.getElementById("relatedGrid");
  if (related.length && relSection && relGrid) {
    relSection.hidden = false;
    relGrid.innerHTML = related.map(p => `
      <article class="product-card">
        <a href="product.html?id=${encodeURIComponent(p.id)}" class="product-image-link">
          <img src="${p.image}" alt="${p.name} — ${catName(p.category)}" loading="lazy">
        </a>
        <div class="product-body">
          <span class="product-category">${catName(p.category)}</span>
          <h3>${p.name}</h3>
          <div class="product-actions">
            <a class="button" href="product.html?id=${encodeURIComponent(p.id)}">View Details</a>
          </div>
        </div>
      </article>`).join("");
  }

  // Wishlist (Supabase-authenticated)
  (async function(){
    const A=window.HP_ACCOUNT; const btn=document.getElementById('favProductBtn'); const fm=document.getElementById('favMsg');
    if(!A||!btn||!A.configured()) return;
    try{ const on=await A.isFavourite(product.id); btn.textContent=on?'♥ Saved to Wishlist':'♡ Save to Wishlist'; }catch(e){}
    btn.onclick=async()=>{ const r=await A.toggleFavourite({id:product.id,name:product.name,image:product.image,category:product.category},fm); if(r&&r.ok) btn.textContent=r.added?'♥ Saved to Wishlist':'♡ Save to Wishlist'; };
  })();
})();

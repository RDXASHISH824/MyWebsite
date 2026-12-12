// HP INTERIORS — Furniture catalogue data (static, client-side)
// Only use verified image references and non-invented product details.
window.HP_FURNITURE = {
  whatsapp: "919657826473",
  categories: [
    { id: "sofas-seating", name: "Sofas & Seating", image: "optimized_images/sofa.webp", desc: "Comfortable seating designed for refined living spaces." },
    { id: "beds-bedroom", name: "Beds & Bedroom Furniture", image: "optimized_images/bed.webp", desc: "Restful bedroom pieces crafted for comfort and elegance." },
    { id: "wardrobes-storage", name: "Wardrobes & Storage", image: "optimized_images/wardrobe.webp", desc: "Smart storage solutions tailored to your space." },
    { id: "dining-tables-chairs", name: "Dining Tables & Chairs", image: "optimized_images/after.webp", desc: "Dining furniture designed for everyday living and hosting." },
    { id: "tv-units-living", name: "TV Units & Living Room Furniture", image: "optimized_images/interior.webp", desc: "Living room units that balance style and function." },
    { id: "modular-kitchen", name: "Modular Kitchen Furniture", image: "optimized_images/Modularkitchen.webp", desc: "Modular kitchen layouts planned for efficient daily use." },
    { id: "custom-furniture", name: "Custom Furniture", image: "optimized_images/interior-bg.webp", desc: "Bespoke furniture designed and built to your requirements." }
  ],
  products: [
    { id: "modern-sofa", name: "Modern Sofa", category: "sofas-seating", image: "optimized_images/sofa.webp", gallery: ["optimized_images/sofa.webp"], desc: "A modern sofa design suited to contemporary living rooms. Custom sizing, upholstery, and finish options can be discussed.", custom: "Custom dimensions, fabric, and finish options available on enquiry." },
    { id: "designer-bed", name: "Designer Bed", category: "beds-bedroom", image: "optimized_images/bed.webp", gallery: ["optimized_images/bed.webp"], desc: "A bedroom bed design with a refined, modern look. Tailored to your room layout and storage needs.", custom: "Headboard style, storage, and finish can be customised on enquiry." },
    { id: "premium-wardrobe", name: "Premium Wardrobe", category: "wardrobes-storage", image: "optimized_images/wardrobe.webp", gallery: ["optimized_images/wardrobe.webp"], desc: "A wardrobe design focused on organised storage and clean lines. Planned to suit your available space.", custom: "Internal layout, shutters, and finishes available on enquiry." },
    { id: "modular-kitchen-classic", name: "Modular Kitchen Layout", category: "modular-kitchen", image: "optimized_images/Modularkitchen.webp", gallery: ["optimized_images/Modularkitchen.webp", "optimized_images/kitchen1.webp", "optimized_images/kitchen2.webp"], desc: "A modular kitchen concept designed for practical workflow and storage. Layout can be adapted to your site.", custom: "Layout, shutters, hardware, and finishes available on enquiry." },
    { id: "kitchen-design-1", name: "Modern Kitchen Design", category: "modular-kitchen", image: "optimized_images/kitchen1.webp", gallery: ["optimized_images/kitchen1.webp", "optimized_images/kitchen3.webp"], desc: "A modern kitchen design reference showcasing clean cabinetry and storage planning.", custom: "Enquire for layout and finish options suited to your kitchen." },
    { id: "kitchen-design-2", name: "Kitchen Interior Concept", category: "modular-kitchen", image: "optimized_images/kitchen2.webp", gallery: ["optimized_images/kitchen2.webp", "optimized_images/kitchen1.webp"], desc: "A kitchen interior concept highlighting smart storage and a contemporary look.", custom: "Enquire for custom sizing, materials, and finishes." },
    { id: "living-room-unit", name: "Living Room Interior Unit", category: "tv-units-living", image: "optimized_images/interior.webp", gallery: ["optimized_images/interior.webp"], desc: "A living room interior reference suitable for TV unit and storage planning within a cohesive space.", custom: "TV unit size, storage, and finish options available on enquiry." },
    { id: "custom-furniture-consult", name: "Custom Furniture Solution", category: "custom-furniture", image: "optimized_images/interior-bg.webp", gallery: ["optimized_images/interior-bg.webp", "optimized_images/sofa.webp", "optimized_images/wardrobe.webp"], desc: "Bespoke furniture designed around your space, usage, and style preferences. Share your requirements to discuss options.", custom: "Fully custom — design, materials, and finishes discussed on enquiry." }
  ]
};
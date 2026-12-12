// =========================================
// ACCESSIBILITY: REDUCED MOTION PREFERENCE
// Anchor navigation uses one native CSS smooth-scroll implementation.
// This avoids competing JavaScript and browser scroll animations.
// =========================================
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// =========================================
// HP INTERIORS STYLE AND COLOUR CHOICES
// =========================================
const colourChoices = [...document.querySelectorAll(".colour-choice")];
const selectionSummary = document.querySelector("#selectionSummary");
function selectedValues(nodes, attribute) {
    return nodes.filter(node => node.getAttribute("aria-pressed") === "true").map(node => node.dataset[attribute]);
}
function updateSelectionSummary() {
    if (!selectionSummary) return;
    const colours = selectedValues(colourChoices, "colour");
    selectionSummary.textContent = [
        colours.length ? `Colours: ${colours.join(", ")}` : "No colours selected"
    ].join("  ·  ");
}
colourChoices.forEach(choice => {
    choice.addEventListener("click", () => {
        const active = choice.getAttribute("aria-pressed") === "true";
        choice.setAttribute("aria-pressed", String(!active));
        updateSelectionSummary();
    });
});
updateSelectionSummary();

// Keep photos usable if an individual file is unavailable.
document.querySelectorAll('img[src*="optimized_images/"]').forEach(image => {
    image.addEventListener("error", function recoverImage() {
        image.removeEventListener("error", recoverImage);
        if (!image.dataset.fallbackTried) {
            image.dataset.fallbackTried = "true";
            image.src = "interior.jpg";
            return;
        }
        image.hidden = true;
        image.closest(".gallery-item, .featured-image, .about-image")?.classList.add("image-unavailable");
    });
});

// =========================================
// Show a lightweight shimmer until project photos have actually loaded.
document.querySelectorAll(".gallery-item img, .featured-image img, .about-image img").forEach(image => {
    const frame = image.closest(".gallery-item, .featured-image, .about-image");
    if (!frame) return;

    const markLoaded = () => frame.classList.add("image-loaded");
    image.addEventListener("load", markLoaded, { once: true });
    if (image.complete && image.naturalWidth > 0) markLoaded();
});

// =========================================
// // CUSTOMER INQUIRY → SECURE SERVER API
// =========================================
const enquiryForm = document.querySelector("#enquiryForm");
if (enquiryForm) {
    enquiryForm.addEventListener("submit", async event => {
        event.preventDefault();
        const status = document.querySelector("#inquiryStatus");
        const submitButton = enquiryForm.querySelector('[type="submit"]');
        const name = document.querySelector("#customerName").value.trim();
        const email = document.querySelector("#customerEmail").value.trim();
        const phone = document.querySelector("#customerPhone").value.trim();
        const location = document.querySelector("#projectLocation").value.trim();
        const message = document.querySelector("#customerMessage").value.trim();
        const customColour = document.querySelector("#customColour").value.trim();
        const budget = document.querySelector("#projectBudget").value;
            const colours = selectedValues(colourChoices, "colour");
        const description = [
            `Project location: ${location}`,
            `Selected colours: ${colours.length ? colours.join(", ") : "Not specified"}`,
            customColour ? `Custom colour details: ${customColour}` : "",
            budget ? `Budget: ${budget}` : "",
            `Project description: ${message}`
        ].filter(Boolean).join("\n");
        status.textContent = "Sending your inquiry…";
        status.classList.remove("is-error", "is-success");
        submitButton.disabled = true;
        try {
            const response = await fetch("/api/inquiries", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    customer_name: name,
                    contact: `${phone} | ${email}`,
                    preferred_contact: "whatsapp",
                    product_category: "Interior design inquiry",
                    description,
                    privacy_accepted: document.querySelector("#privacyAccepted").checked,
                    source: "hp-interiors-homepage"
                })
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok || !result.ok) throw new Error(result.error || "We could not send your inquiry right now.");
            status.textContent = "Thank you. Your inquiry has been received.";
            status.classList.add("is-success");
            enquiryForm.reset();
            colourChoices.forEach(choice => choice.setAttribute("aria-pressed", "false"));
            updateSelectionSummary();
        } catch (error) {
            status.textContent = `${error.message} Please try again later or call HP INTERIORS at 9657826473.`;
            status.classList.add("is-error");
        } finally {
            submitButton.disabled = false;
        }
    });
}

// =========================================
// HERO BACKGROUND PARALLAX
// =========================================

if (!prefersReducedMotion) {

    const heroParallax = document.querySelector(".hero-bg-parallax");
    const heroSection = document.querySelector(".hero");

    if (heroParallax && heroSection) {

        function updateParallax() {

            const rect = heroSection.getBoundingClientRect();
            const viewportHeight = window.innerHeight;

            // Only apply parallax while hero is in view
            if (rect.top < viewportHeight && rect.bottom > 0) {

                const scrolled = -rect.top;
                const parallaxOffset = scrolled * 0.3;

                heroParallax.style.transform =
                    `translateY(${parallaxOffset}px)`;
            }
        }

        // Throttle scroll events with requestAnimationFrame
        let ticking = false;

        window.addEventListener("scroll", function() {

            if (!ticking) {

                requestAnimationFrame(function() {
                    updateParallax();
                    ticking = false;
                });

                ticking = true;
            }
        });

    }
}


// =========================================
// SCROLL REVEAL — PREMIUM STAGGERED ANIMATIONS
// =========================================

if (!prefersReducedMotion && "IntersectionObserver" in window) {

    // Add .js-enabled only when scroll reveal can be observed
    document.documentElement.classList.add("js-enabled");

    // Helper: add class when element enters viewport
    function revealOnScroll(elements, className) {
        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add(className);
                        observer.unobserve(entry.target);
                    }
                });
            },
            { threshold: 0.15 }
        );

        elements.forEach(el => observer.observe(el));
    }

    // 1. Sections (skip hero — it has its own load animation)
    const sections = document.querySelectorAll("section:not(#home)");
    sections.forEach(section => {
        section.classList.add("reveal-section");
    });
    revealOnScroll(
        document.querySelectorAll(".reveal-section"),
        "is-visible"
    );

    // 2. Custom Carpentry cards — staggered (CSS keyframes animation)
    const customWorkGrid = document.querySelector(".custom-work-grid");
    if (customWorkGrid) {
        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add("is-visible");
                        observer.unobserve(entry.target);
                    }
                });
            },
            { threshold: 0.1 }
        );
        observer.observe(customWorkGrid);
    }

    // 3. Our Process steps — staggered (CSS keyframes animation)
    const processTimeline = document.querySelector(".process-timeline");
    if (processTimeline) {
        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add("is-visible");
                        observer.unobserve(entry.target);
                    }
                });
            },
            { threshold: 0.1 }
        );
        observer.observe(processTimeline);
    }

    // 3. Gallery items — staggered (CSS keyframes animation)
    const galleryGrid = document.querySelector(".gallery-grid");
    if (galleryGrid) {
        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add("is-visible");
                        observer.unobserve(entry.target);
                    }
                });
            },
            { threshold: 0.1 }
        );
        observer.observe(galleryGrid);
    }

    // 4. About image
    const aboutImage = document.querySelector(".about-image");
    if (aboutImage) {
        aboutImage.classList.add("reveal-img");
        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add("is-visible");
                        observer.unobserve(entry.target);
                    }
                });
            },
            { threshold: 0.2 }
        );
        observer.observe(aboutImage);
    }

    // 5. About content children
    const aboutContent = document.querySelector(".about-content");
    if (aboutContent) {
        const children = aboutContent.querySelectorAll(":scope > *");
        children.forEach(child => {
            child.classList.add("reveal-child");
        });
        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add("is-visible");
                        observer.unobserve(entry.target);
                    }
                });
            },
            { threshold: 0.2 }
        );
        children.forEach(child => observer.observe(child));
    }

    // 6. Section headings — subtle reveal (single shared observer)
    const sectionHeadings = document.querySelectorAll(
        ".section h2, .section .eyebrow, .section-intro, .section p"
    );
    sectionHeadings.forEach(heading => {
        heading.classList.add("reveal-child");
    });
    const headingObserver = new IntersectionObserver(
        (entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add("is-visible");
                    headingObserver.unobserve(entry.target);
                }
            });
        },
        { threshold: 0.2 }
    );
    sectionHeadings.forEach(heading => headingObserver.observe(heading));

}




// =========================================
// MOBILE MENU
// =========================================

const menuToggle =
    document.querySelector("#menuToggle");

const luxuryNav =
    document.querySelector(".luxury-nav");

if (menuToggle && luxuryNav) {
    const setNavigationOpen = open => {
        luxuryNav.classList.toggle("active", open);
        menuToggle.setAttribute("aria-expanded", String(open));
        menuToggle.setAttribute("aria-label", open ? "Close navigation menu" : "Open navigation menu");
        menuToggle.textContent = open ? "×" : "☰";
    };

    menuToggle.setAttribute("aria-controls", luxuryNav.id || "mainNav");
    menuToggle.addEventListener("click", () => {
        setNavigationOpen(!luxuryNav.classList.contains("active"));
    });

    // Close after choosing a destination on phones and tablets.
    luxuryNav.querySelectorAll("a").forEach(link => {
        link.addEventListener("click", function() {
            if (this.classList.contains("nav-dropdown-toggle")) return;
            if (!this.closest(".nav-dropdown-menu")) setNavigationOpen(false);
        });
    });

    // Close the menu when the user taps outside it or presses Escape.
    document.addEventListener("pointerdown", event => {
        if (luxuryNav.classList.contains("active") && !event.target.closest("header")) {
            setNavigationOpen(false);
        }
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && luxuryNav.classList.contains("active")) {
            setNavigationOpen(false);
            menuToggle.focus();
        }
    });
    window.addEventListener("resize", () => {
        if (window.innerWidth > 900 && luxuryNav.classList.contains("active")) {
            setNavigationOpen(false);
        }
    });
}





/* =========================================
   BEFORE & AFTER SLIDER — AUTO + MANUAL
========================================= */

const comparisonContainer = document.querySelector(".comparison-container");
const comparisonSlider = document.querySelector("#comparisonSlider");
const beforeImage = document.querySelector(".before-image");
const sliderLine = document.querySelector(".slider-line");
const beforePhoto = beforeImage
    ? beforeImage.querySelector("img")
    : null;

let animationValue = 50;
let animationDirection = 1;
let autoAnimation = true;
let resumeTimer;

function updateComparison(value) {
    if (!comparisonContainer || !comparisonSlider ||
        !beforeImage || !sliderLine || !beforePhoto) {
        return;
    }

    const position = Math.max(0, Math.min(100, Number(value)));

    beforePhoto.style.width = comparisonContainer.clientWidth + "px";
    beforeImage.style.width = position + "%";
    sliderLine.style.left = position + "%";
}

if (comparisonContainer && comparisonSlider &&
    beforeImage && sliderLine && beforePhoto) {

    comparisonSlider.value = animationValue;
    updateComparison(animationValue);

    // Manual mouse and touch control
    comparisonSlider.addEventListener("input", function () {
        animationValue = Number(this.value);
        autoAnimation = false;
        updateComparison(animationValue);

        clearTimeout(resumeTimer);
        resumeTimer = setTimeout(function () {
            autoAnimation = true;
        }, 2000);
    });

    // Automatic movement
    setInterval(function () {
        if (!autoAnimation) return;

        animationValue += animationDirection * 0.25;

        if (animationValue >= 90) {
            animationValue = 90;
            animationDirection = -1;
        }

        if (animationValue <= 10) {
            animationValue = 10;
            animationDirection = 1;
        }

        comparisonSlider.value = animationValue;
        updateComparison(animationValue);
    }, 25);

    // Keep images aligned when resized
    window.addEventListener("resize", function () {
        updateComparison(comparisonSlider.value);
    });

    beforePhoto.addEventListener("load", function () {
        updateComparison(comparisonSlider.value);
    });
}
// =========================================
// ANIMATED STAT COUNTERS
// =========================================

const counters =
    document.querySelectorAll(".counter");

const counterObserver =
    new IntersectionObserver(
        (entries, observer) => {

            entries.forEach(entry => {

                if (entry.isIntersecting) {

                    const counter =
                        entry.target;

                    const target =
                        Number(counter.dataset.target);

                    let current = 0;

                    const speed =
                        Math.max(
                            1,
                            Math.floor(target / 60)
                        );

                    const updateCounter = () => {

                        current += speed;

                        if (current >= target) {

                            counter.textContent =
                                target;

                            return;

                        }

                        counter.textContent =
                            current;

                        requestAnimationFrame(
                            updateCounter
                        );

                    };

                    updateCounter();

                    observer.unobserve(counter);

                }

            });

        },
        {
            threshold: 0.5
        }
    );

counters.forEach(counter => {

    counterObserver.observe(counter);

});


// =========================================
// FULL SCREEN PROJECT GALLERY
// =========================================

const galleryItems =
    document.querySelectorAll(".gallery-item");

const galleryViewer =
    document.querySelector("#galleryViewer");

const galleryViewerImage =
    document.querySelector("#galleryViewerImage");

const viewerTitle =
    document.querySelector("#viewerTitle");

const viewerDescription =
    document.querySelector("#viewerDescription");

const galleryClose =
    document.querySelector(".gallery-close");

const galleryPrev =
    document.querySelector(".gallery-prev");

const galleryNext =
    document.querySelector(".gallery-next");

let currentGalleryIndex = 0;
let galleryTrigger = null;


// Gallery data

const galleryData =
    Array.from(galleryItems).map(item => {

        const image =
            item.querySelector("img");

        const title =
            item.querySelector("h3");

        const description =
            item.querySelector("p");

        return {

            image: image.src,

            title: title
                ? title.textContent
                : "",

            description: description
                ? description.textContent
                : ""

        };

    });


// Open gallery

function openGallery(index) {

    if (!galleryViewer) return;

    currentGalleryIndex = index;
    if (!galleryViewer.classList.contains("active")) galleryTrigger = document.activeElement;

    galleryViewerImage.src =
        galleryData[index].image;

    viewerTitle.textContent =
        galleryData[index].title;

    viewerDescription.textContent =
        galleryData[index].description;

    galleryViewer.classList.add("active");

    document.body.style.overflow =
        "hidden";

}


// Close gallery

function closeGallery() {

    if (!galleryViewer) return;

    galleryViewer.classList.remove("active");

    document.body.style.overflow =
        "";
    galleryTrigger?.focus();

}


// Next image

function showNextImage() {

    currentGalleryIndex++;

    if (
        currentGalleryIndex >=
        galleryData.length
    ) {

        currentGalleryIndex = 0;

    }

    openGallery(currentGalleryIndex);

}


// Previous image

function showPreviousImage() {

    currentGalleryIndex--;

    if (currentGalleryIndex < 0) {

        currentGalleryIndex =
            galleryData.length - 1;

    }

    openGallery(currentGalleryIndex);

}


// Gallery item click

galleryItems.forEach((item, index) => {

    item.setAttribute("role", "button");
    item.setAttribute("tabindex", "0");
    item.setAttribute("aria-label", `Open ${item.querySelector("h3")?.textContent || "project"} image preview`);
    item.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openGallery(index); }
    });
    item.addEventListener(
        "click",
        function() {

            openGallery(index);

        }
    );

});


// Gallery buttons

if (galleryClose) {

    galleryClose.addEventListener(
        "click",
        closeGallery
    );

}

if (galleryNext) {

    galleryNext.addEventListener(
        "click",
        showNextImage
    );

}

if (galleryPrev) {

    galleryPrev.addEventListener(
        "click",
        showPreviousImage
    );

}


// Click outside image

if (galleryViewer) {

    galleryViewer.addEventListener(
        "click",
        function(event) {

            if (
                event.target ===
                galleryViewer
            ) {

                closeGallery();

            }

        }
    );

}


// =========================================
// KEYBOARD CONTROLS
// =========================================

document.addEventListener(
    "keydown",
    function(event) {

        if (
            !galleryViewer ||
            !galleryViewer.classList.contains("active")
        ) {

            return;

        }

        if (event.key === "Escape") {

            closeGallery();

        }

        if (event.key === "ArrowRight") {

            showNextImage();

        }

        if (event.key === "ArrowLeft") {

            showPreviousImage();

        }

    }
);


// =========================================
// PREMIUM SMOOTH SCROLLING
// =========================================

// Check for reduced motion preference
const prefersReducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
).matches;

// Premium easing function — cubic-bezier(0.22, 1, 0.36, 1)
// Elegant acceleration and deceleration
function easeInOut(t) {
    return t < 0.5
        ? 4 * t * t * t
        : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function premiumScrollTo(target, duration = 1400) {
    const startPosition = window.scrollY;
    const targetPosition = target.getBoundingClientRect().top + window.scrollY;
    const distance = targetPosition - startPosition;
    let startTime = null;

    function animation(currentTime) {
        if (startTime === null) {
            startTime = currentTime;
        }
        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const eased = easeInOut(progress);

        window.scrollTo(0, startPosition + distance * eased);

        if (progress < 1) {
            requestAnimationFrame(animation);
        }
    }

    requestAnimationFrame(animation);
}

// Smooth scroll: only intercept in-page hash links (same-page anchors)
document.querySelectorAll('a[href^="#"]').forEach(link => {
    link.addEventListener("click", function(event) {
        const href = this.getAttribute("href");
        if (href === "#" || href === "") { event.preventDefault(); return; }
        const target = document.querySelector(href);
        if (!target) return; // allow normal navigation if target not on this page
        event.preventDefault();
        if (prefersReducedMotion) { target.scrollIntoView({ behavior: "auto" }); return; }
        const header = document.querySelector("header");
        const headerHeight = header ? header.offsetHeight : 0;
        const targetPosition = target.getBoundingClientRect().top + window.scrollY - headerHeight;
        const start = window.scrollY;
        const distance = targetPosition - start;
        const duration = 1400;
        let startTime = null;
        function animate(currentTime) {
            if (startTime === null) startTime = currentTime;
            const elapsed = currentTime - startTime;
            const progress = Math.min(elapsed / duration, 1);
            const eased = easeInOut(progress);
            window.scrollTo(0, start + distance * eased);
            if (progress < 1) requestAnimationFrame(animate);
        }
        requestAnimationFrame(animate);
    });
});


// =========================================
// HP INTERIORS STYLE AND COLOUR CHOICES
// =========================================
const styleChoices = [...document.querySelectorAll(".style-card")];
const colourChoices = [...document.querySelectorAll(".colour-choice")];
const selectionSummary = document.querySelector("#selectionSummary");
function selectedValues(nodes, attribute) {
    return nodes.filter(node => node.getAttribute("aria-pressed") === "true").map(node => node.dataset[attribute]);
}
function updateSelectionSummary() {
    if (!selectionSummary) return;
    const styles = selectedValues(styleChoices, "style");
    const colours = selectedValues(colourChoices, "colour");
    selectionSummary.textContent = [
        styles.length ? `Styles: ${styles.join(", ")}` : "No styles selected",
        colours.length ? `Colours: ${colours.join(", ")}` : "No colours selected"
    ].join("  ·  ");
}
[...styleChoices, ...colourChoices].forEach(choice => {
    choice.addEventListener("click", () => {
        const active = choice.getAttribute("aria-pressed") === "true";
        choice.setAttribute("aria-pressed", String(!active));
        updateSelectionSummary();
    });
});
updateSelectionSummary();

// One shared reveal system for all content panels and selectable style cards.
const hpPanelCards = document.querySelectorAll(".service-card, .custom-work-card, .why-card, .process-step, .style-card");
const hpReduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (hpReduceMotion || !("IntersectionObserver" in window)) {
    hpPanelCards.forEach(card => card.classList.add("panel-card", "is-visible"));
} else {
    const hpPanelObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add("is-visible");
                observer.unobserve(entry.target);
            }
        });
    }, { threshold: 0.12, rootMargin: "0px 0px -35px 0px" });
    hpPanelCards.forEach(card => {
        card.classList.add("panel-card");
        hpPanelObserver.observe(card);
    });
}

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
        image.closest(".gallery-item, .style-card, .featured-image, .about-image")?.classList.add("image-unavailable");
    });
});

// =========================================
// CUSTOMER INQUIRY → SECURE SERVER API
// =========================================
const enquiryForm = document.querySelector("#enquiryForm");
if (enquiryForm) {
    enquiryForm.addEventListener("submit", async event => {
        event.preventDefault();

        const status = document.querySelector("#inquiryStatus");
        const submitButton = enquiryForm.querySelector('[type="submit"]');
        if (!status || !submitButton) return;

        if (!enquiryForm.reportValidity()) return;

        const field = id => document.getElementById(id);
        const name = field("customerName")?.value.trim() || "";
        const email = field("customerEmail")?.value.trim() || "";
        const phone = field("customerPhone")?.value.trim() || "";
        const location = field("projectLocation")?.value.trim() || "";
        const message = field("customerMessage")?.value.trim() || "";
        const customColour = field("customColour")?.value.trim() || "";
        const budget = field("projectBudget")?.value || "";
        const privacyAccepted = Boolean(field("privacyAccepted")?.checked);

        if (!privacyAccepted) {
            status.textContent = "Please accept the privacy notice before sending your inquiry.";
            status.className = "inquiry-status is-error";
            field("privacyAccepted")?.focus();
            return;
        }

        if (phone.replace(/\D/g, "").length < 7) {
            status.textContent = "Please enter a valid phone number so our team can contact you.";
            status.className = "inquiry-status is-error";
            field("customerPhone")?.focus();
            return;
        }

        const styles = selectedValues(styleChoices, "style");
        const colours = selectedValues(colourChoices, "colour");
        const description = [
            `Project location: ${location}`,
            `Selected design styles: ${styles.length ? styles.join(", ") : "Not specified"}`,
            `Selected colours: ${colours.length ? colours.join(", ") : "Not specified"}`,
            customColour ? `Custom colour details: ${customColour}` : "",
            budget ? `Budget: ${budget}` : "",
            `Project description: ${message}`
        ].filter(Boolean).join("\n");

        const originalLabel = submitButton.textContent;
        const whatsappMessage = [
            "Hello HP INTERIORS, I would like to enquire about an interior design project.",
            `Name: ${name}`,
            `Phone: ${phone}`,
            email ? `Email: ${email}` : "",
            description
        ].filter(Boolean).join("\n");
        const whatsappUrl = `https://wa.me/919657826473?text=${encodeURIComponent(whatsappMessage)}`;

        // Open WhatsApp synchronously inside the submit gesture so browsers
        // do not block it as a delayed popup after the API request.
        const whatsappWindow = window.open(whatsappUrl, "_blank");
        const whatsappOpened = Boolean(whatsappWindow);
        if (whatsappWindow) whatsappWindow.opener = null;

        const showWhatsAppAction = (message, stateClass) => {
            status.replaceChildren(document.createTextNode(message + " "));
            const link = document.createElement("a");
            link.className = "inquiry-whatsapp-link";
            link.href = whatsappUrl;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = "Open WhatsApp and send your enquiry";
            status.appendChild(link);
            status.className = `inquiry-status ${stateClass}`;
        };

        status.textContent = "Sending your inquiry securely…";
        status.className = "inquiry-status";
        submitButton.disabled = true;
        submitButton.textContent = "Sending…";
        enquiryForm.setAttribute("aria-busy", "true");

        try {
            const response = await fetch("/api/inquiries", {
                method: "POST",
                headers: { "Content-Type": "application/json", "Accept": "application/json" },
                body: JSON.stringify({
                    customer_name: name,
                    contact: `${phone} | ${email}`,
                    preferred_contact: "whatsapp",
                    product_category: "Interior design inquiry",
                    description,
                    privacy_accepted: privacyAccepted,
                    client_submission_id: (window.crypto?.randomUUID?.() || `hp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`),
                    source: "hp-interiors-homepage"
                })
            });

            const contentType = response.headers.get("content-type") || "";
            const result = contentType.includes("application/json")
                ? await response.json()
                : { error: "The inquiry service returned an unexpected response." };

            if (!response.ok || result.ok !== true) {
                if (response.status === 429) throw new Error("Too many inquiries were sent from this connection. Please wait a few minutes and try again.");
                if (response.status === 501 || response.status === 503) {
                    if (whatsappOpened) {
                        status.textContent = "WhatsApp is open with your enquiry details. The online save was unavailable; press Send in WhatsApp to contact HP INTERIORS.";
                        status.className = "inquiry-status is-error";
                    } else {
                        showWhatsAppAction(
                            "Your browser blocked WhatsApp and the online save was unavailable. Open WhatsApp using this link:",
                            "is-error"
                        );
                    }
                    return;
                }
                throw new Error(result.error || "We could not send your inquiry. Please check your details and try again.");
            }

            if (whatsappOpened) {
                status.textContent = "WhatsApp has opened with your enquiry details. Review the message and press Send in WhatsApp.";
                status.className = "inquiry-status is-success";
            } else {
                showWhatsAppAction(
                    "Your enquiry has been saved. Your browser blocked the WhatsApp window, so use this link:",
                    "is-success"
                );
            }
            enquiryForm.reset();
            [...styleChoices, ...colourChoices].forEach(choice => choice.setAttribute("aria-pressed", "false"));
            updateSelectionSummary();

        } catch (error) {
            if (whatsappOpened) {
                status.textContent = `WhatsApp is open with your enquiry details. Online saving could not be completed: ${error.message} Press Send in WhatsApp to contact HP INTERIORS.`;
                status.className = "inquiry-status is-error";
            } else if (error instanceof TypeError) {
                showWhatsAppAction(
                    "Your browser blocked WhatsApp and the online service could not be reached. Use this link to send your details:",
                    "is-error"
                );
            } else {
                status.textContent = error.message;
                status.className = "inquiry-status is-error";
            }
        } finally {
            submitButton.disabled = false;
            submitButton.textContent = originalLabel;
            enquiryForm.removeAttribute("aria-busy");
        }
    });
}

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

    // Service cards — staggered premium reveal.
    const serviceContainer = document.querySelector(".service-container");
    if (serviceContainer) {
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
        observer.observe(serviceContainer);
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
    menuToggle.addEventListener("click", function() {
        luxuryNav.classList.toggle("active");
        menuToggle.setAttribute("aria-expanded", luxuryNav.classList.contains("active") ? "true" : "false");
    });
    // Close mobile nav when a non-dropdown link is clicked
    luxuryNav.querySelectorAll("a").forEach(link => {
        link.addEventListener("click", function(e) {
            if (window.matchMedia("(max-width: 700px)").matches && this.classList.contains("nav-dropdown-toggle")) return;
            if (window.matchMedia("(max-width: 700px)").matches && !this.closest(".nav-dropdown-menu")) {
                luxuryNav.classList.remove("active");
                menuToggle.setAttribute("aria-expanded", "false");
            }
        });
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


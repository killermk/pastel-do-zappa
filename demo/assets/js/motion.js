/* Fogo Alto · movimento autoral.
   Um gesto: a luz da chapa acompanha o ponteiro e a régua mostarda
   desenha sob os títulos. O resto é feedback de estado. */

(function () {
  "use strict";

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = window.matchMedia("(pointer: fine)");

  const progress = document.createElement("div");
  progress.className = "scroll-progress";
  progress.setAttribute("aria-hidden", "true");
  document.body.appendChild(progress);

  let scrollTicking = false;
  const updateScroll = () => {
    scrollTicking = false;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const ratio = max > 0 ? Math.min(1, window.scrollY / max) : 0;
    progress.style.transform = `scaleX(${ratio})`;
    const head = document.querySelector(".shop-head");
    if (head) head.classList.toggle("is-scrolled", window.scrollY > 24);
  };

  window.addEventListener(
    "scroll",
    () => {
      if (scrollTicking) return;
      scrollTicking = true;
      requestAnimationFrame(updateScroll);
    },
    { passive: true }
  );
  updateScroll();

  if (!reduced.matches) {
    const sections = document.querySelectorAll(".section-head");
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-drawn");
              observer.unobserve(entry.target);
            }
          });
        },
        { rootMargin: "0px 0px -12% 0px", threshold: 0.15 }
      );
      sections.forEach((section) => observer.observe(section));
    } else {
      sections.forEach((section) => section.classList.add("is-drawn"));
    }
  } else {
    document.querySelectorAll(".section-head").forEach((section) => section.classList.add("is-drawn"));
  }

  if (!reduced.matches && finePointer.matches) {
    document.querySelectorAll(".hero, .shop-hero--cinema").forEach((hero) => {
      let raf = 0;
      hero.addEventListener(
        "pointermove",
        (event) => {
          if (raf) return;
          raf = requestAnimationFrame(() => {
            raf = 0;
            const rect = hero.getBoundingClientRect();
            const x = ((event.clientX - rect.left) / rect.width) * 100;
            const y = ((event.clientY - rect.top) / rect.height) * 100;
            hero.style.setProperty("--mx", `${x}%`);
            hero.style.setProperty("--my", `${y}%`);
          });
        },
        { passive: true }
      );
    });
  }

  if (!reduced.matches) {
    const parallaxItems = Array.from(document.querySelectorAll("[data-parallax]"));
    if (parallaxItems.length) {
      let ticking = false;
      const applyParallax = () => {
        ticking = false;
        const viewport = window.innerHeight;
        parallaxItems.forEach((element) => {
          const rect = element.getBoundingClientRect();
          if (rect.bottom < -80 || rect.top > viewport + 80) return;
          const speed = Number(element.dataset.parallax) || 0.06;
          const offset = (rect.top + rect.height / 2 - viewport / 2) * speed;
          element.style.transform = `translate3d(0, ${Math.max(-24, Math.min(24, offset))}px, 0)`;
        });
      };
      window.addEventListener(
        "scroll",
        () => {
          if (ticking) return;
          ticking = true;
          requestAnimationFrame(applyParallax);
        },
        { passive: true }
      );
      applyParallax();
    }
  }
})();

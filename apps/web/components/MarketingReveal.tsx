"use client";

import { useEffect } from "react";

/** Content stays visible without JS and when reduced motion is requested. */
export function MarketingReveal() {
  useEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    if (!("IntersectionObserver" in window)) return;
    const elements = Array.from(
      document.querySelectorAll<HTMLElement>(".marketing-page [data-reveal]"),
    );
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) {
            (entry.target as HTMLElement).dataset.revealState = "visible";
            observer.unobserve(entry.target);
          }
      },
      { threshold: 0.1, rootMargin: "0px 0px -6% 0px" },
    );
    function update() {
      observer.disconnect();
      for (const element of elements) {
        if (
          preference.matches ||
          element.getBoundingClientRect().top < innerHeight * 0.9
        )
          element.dataset.revealState = "visible";
        else {
          element.dataset.revealState = "waiting";
          observer.observe(element);
        }
      }
    }
    update();
    preference.addEventListener("change", update);
    return () => {
      observer.disconnect();
      preference.removeEventListener("change", update);
      for (const element of elements) delete element.dataset.revealState;
    };
  }, []);
  return null;
}

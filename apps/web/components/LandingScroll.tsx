"use client";

import { useEffect } from "react";

/** Gentle wheel easing on the public page; native touch and keyboard scrolling. */
export function LandingScroll() {
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let target = window.scrollY;
    let written = window.scrollY;
    let position = window.scrollY;
    let previousTime = 0;

    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      target = window.scrollY;
      position = window.scrollY;
    }
    function limit(value: number) {
      return Math.max(
        0,
        Math.min(
          value,
          document.documentElement.scrollHeight - window.innerHeight,
        ),
      );
    }
    function animate(time: number) {
      const elapsed = Math.min(time - previousTime, 32);
      previousTime = time;
      target = limit(target);
      const remaining = target - position;
      const next =
        Math.abs(remaining) < 0.5
          ? target
          : position + remaining * (1 - Math.exp(-elapsed / 130));
      position = next;
      window.scrollTo({ top: next, behavior: "instant" });
      written = window.scrollY;
      if (next !== target) frame = requestAnimationFrame(animate);
      else frame = 0;
    }
    function wheel(event: WheelEvent) {
      if (
        preference.matches ||
        event.defaultPrevented ||
        !event.cancelable ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
      )
        return;
      // Menus, text areas, and other nested scroll regions keep their own behavior.
      let element = event.target instanceof Element ? event.target : null;
      while (
        element &&
        element !== document.body &&
        element !== document.documentElement
      ) {
        if (
          /(auto|scroll)/.test(getComputedStyle(element).overflowY) &&
          element.scrollHeight > element.clientHeight
        ) {
          stop();
          return;
        }
        element = element.parentElement;
      }
      if (!frame) target = window.scrollY;
      // Reverse from the visible position instead of first finishing momentum
      // toward an old target (especially noticeable at the page boundaries).
      if (frame && event.deltaY * (target - position) < 0) target = position;
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 18
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? window.innerHeight
            : 1;
      const next = limit(target + event.deltaY * unit * 0.85);
      if (next === target) {
        // More input can arrive after the target reaches the boundary but
        // before the animation does. Keep that input in the same eased motion.
        if (frame) event.preventDefault();
        return;
      }
      event.preventDefault();
      target = next;
      if (!frame) {
        written = window.scrollY;
        position = window.scrollY;
        previousTime = performance.now();
        frame = requestAnimationFrame(animate);
      }
    }
    function nativeScroll() {
      if (frame && Math.abs(window.scrollY - written) > 2) stop();
    }
    function keyboard(event: KeyboardEvent) {
      if (
        [
          "ArrowUp",
          "ArrowDown",
          "PageUp",
          "PageDown",
          "Home",
          "End",
          " ",
        ].includes(event.key)
      )
        stop();
    }
    window.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("scroll", nativeScroll, { passive: true });
    window.addEventListener("pointerdown", stop, { passive: true });
    window.addEventListener("touchstart", stop, { passive: true });
    window.addEventListener("keydown", keyboard);
    window.addEventListener("hashchange", stop);
    preference.addEventListener("change", stop);
    return () => {
      stop();
      window.removeEventListener("wheel", wheel);
      window.removeEventListener("scroll", nativeScroll);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("touchstart", stop);
      window.removeEventListener("keydown", keyboard);
      window.removeEventListener("hashchange", stop);
      preference.removeEventListener("change", stop);
    };
  }, []);
  return null;
}

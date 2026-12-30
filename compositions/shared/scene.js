/**
 * Shared data and animations. Text arrives in data.js and is only inserted through textContent.
 * WAAPI rather than setTimeout: HyperFrames captures each frame by moving the animation clock.
 */
const scene = window.SCENE;
const totalMs = scene.duration * 1000;

document
  .querySelector(".glow")
  ?.animate(
    [{ transform: "translate(-120px, -160px)" }, { transform: "translate(280px, 420px) scale(1.2)" }],
    { duration: totalMs, fill: "both" },
  );

/** Waits for the font: measuring with the fallback would give another size. HyperFrames does not capture until it ends. */
window.buildScene = (build) => {
  window.__hf ??= {};
  window.__hf.buildReady = { scene: document.fonts.load('900 100px "Archivo"').then(build) };
};

/** Shrinks the font size until the text fits its box. */
window.shrinkToFit = (element, maxPx, maxHeight) => {
  let size = maxPx;
  do {
    element.style.fontSize = `${size}px`;
    size -= 4;
  } while (size > 24 && (element.offsetHeight > maxHeight || element.scrollWidth > element.clientWidth));
  // Last resort for a word wider than the box even at the minimum size.
  element.style.overflowWrap = "anywhere";
};

/** Shows the word groups one after another inside `container`. */
window.showChunks = (container, { maxPx, maxHeight, enter }) => {
  for (const { text, start, end } of scene.chunks) {
    const line = document.createElement("p");
    line.className = "line";
    line.dataset.safe = "";
    line.textContent = text;
    container.append(line);
    shrinkToFit(line, maxPx, maxHeight);
    line.animate(enter, { delay: start, duration: 180, easing: "cubic-bezier(.2, .9, .3, 1)", fill: "both" });
    if (end < totalMs)
      line.animate([{ visibility: "visible" }, { visibility: "hidden" }], {
        delay: end - 1,
        duration: 1,
        fill: "forwards",
      });
  }
};

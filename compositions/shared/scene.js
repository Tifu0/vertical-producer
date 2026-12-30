/**
 * Datos y animaciones comunes. Los textos llegan en data.js y solo entran con textContent.
 * WAAPI y no setTimeout: HyperFrames captura cada fotograma moviendo el reloj de las animaciones.
 */
const scene = window.SCENE;
const totalMs = scene.duration * 1000;

document
  .querySelector(".glow")
  ?.animate(
    [{ transform: "translate(-120px, -160px)" }, { transform: "translate(280px, 420px) scale(1.2)" }],
    { duration: totalMs, fill: "both" },
  );

/** Espera a la tipografía: medir con la de reserva daría otro tamaño. HyperFrames no captura hasta que acaba. */
window.buildScene = (build) => {
  window.__hf ??= {};
  window.__hf.buildReady = { scene: document.fonts.load('900 100px "Archivo"').then(build) };
};

/** Reduce el cuerpo hasta que el texto quepa en su caja. */
window.shrinkToFit = (element, maxPx, maxHeight) => {
  let size = maxPx;
  do {
    element.style.fontSize = `${size}px`;
    size -= 4;
  } while (size > 24 && (element.offsetHeight > maxHeight || element.scrollWidth > element.clientWidth));
  // Último recurso para una palabra más ancha que la caja incluso al mínimo.
  element.style.overflowWrap = "anywhere";
};

/** Muestra los grupos de palabras uno tras otro dentro de `container`. */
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

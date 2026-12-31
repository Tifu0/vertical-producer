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
  // Last resort for a word wider than the box even at the minimum size. Never otherwise: `scrollWidth` is rounded,
  // so a word that seems to fit can be a fraction of a pixel wider, and it would be split.
  if (element.scrollWidth > element.clientWidth) element.style.overflowWrap = "anywhere";
};

/** The word of a group that stands out: a figure or, without one, the longest. */
const keyWord = (words) => {
  const size = (word) => (/\d/.test(word) ? 100 : word.replace(/[^\p{L}]/gu, "").length);
  const top = words.reduce((best, { text }, i) => (size(text) > size(words[best].text) ? i : best), 0);
  return size(words[top].text) > 4 ? top : -1;
};

/** Pixels that a word can grow on each side. Lines that pop leave this padding. */
const POP_PX = 24;

/** Splits the line into words, before measuring it. */
const splitWords = (line, words) => {
  // Whoever chose the key words, chose better.
  const key = words.some((w) => w.key !== undefined) ? null : keyWord(words);
  line.replaceChildren(
    ...words.flatMap(({ text, key: chosen }, i) => {
      const span = document.createElement("span");
      span.className = chosen || i === key ? "word key" : "word";
      span.textContent = text;
      return [span, " "];
    }),
  );
};

/** Each word pops when it is spoken. It only uses transform and opacity, so that the line does not move. */
const popWords = (line, words, waiting) => {
  for (const [i, span] of line.querySelectorAll(".word").entries()) {
    const scale = Math.min(1.16, 1 + (2 * POP_PX) / span.offsetWidth);
    span.animate(
      [
        { opacity: waiting, transform: "none" },
        { opacity: 1, transform: `translateY(-6px) scale(${scale})`, offset: 0.45 },
        { opacity: 1, transform: "none" },
      ],
      { delay: words[i].start, duration: 200, easing: "ease-out", fill: "both" },
    );
  }
};

/**
 * Shows the word groups one after another inside `container`. With `pop`, each word stands out when it is spoken;
 * until then it has the `waiting` opacity.
 */
window.showChunks = (container, { maxPx, maxHeight, enter, pop = false, waiting = 0.28 }) => {
  for (const { text, start, end, words } of scene.chunks) {
    const line = document.createElement("p");
    line.className = "line";
    line.dataset.safe = "";
    line.textContent = text;
    if (pop) splitWords(line, words);
    container.append(line);
    shrinkToFit(line, maxPx, maxHeight);
    if (pop) popWords(line, words, waiting);
    line.animate(enter, { delay: start, duration: 180, easing: "cubic-bezier(.2, .9, .3, 1)", fill: "both" });
    // The entrance may not hide it.
    line.animate([{ visibility: "hidden" }, { visibility: "visible" }], {
      delay: start - 1,
      duration: 1,
      fill: "backwards",
    });
    if (end < totalMs)
      line.animate([{ visibility: "visible" }, { visibility: "hidden" }], {
        delay: end - 1,
        duration: 1,
        fill: "forwards",
      });
  }
};

/**
 * The emoji swings while it is there; the figures fall in one after another. An emoji alone goes to one `side` of the
 * head, so it can have its own `size`.
 */
window.showPopup = async ({ text, emoji, tone, start, end }, { size, side }) => {
  const popup = document.createElement("p");
  popup.className = tone ? `popup tone-${tone}` : "popup";
  popup.dataset.safe = "";
  const add = (content, className, frames, options) => {
    const span = document.createElement("span");
    span.className = className;
    span.textContent = content;
    span.animate(frames, { fill: "both", ...options });
    popup.append(span);
  };
  if (emoji) {
    await document.fonts.load('100px "Noto Color Emoji"', emoji);
    const swing = ["rotate(-25deg) scale(.3)", "rotate(10deg) scale(1.12)", "rotate(-8deg)", "rotate(8deg)"];
    const frames = [...swing, "rotate(-6deg)", "rotate(0)"].map((transform) => ({ transform }));
    add(emoji, "emoji", frames, { delay: start, duration: end - start });
  }
  for (const [i, letter] of [...(text ?? "")].entries())
    add(
      letter,
      "",
      [
        { opacity: 0, transform: "translateY(-16px) scale(1.5)" },
        { opacity: 1, transform: "scale(.92)", offset: 0.7 },
        { opacity: 1, transform: "none" },
      ],
      { delay: start + 60 + i * 35, duration: 180 },
    );
  document.querySelector("#captions").append(popup);
  if (text) shrinkToFit(popup, 140, 175);
  else {
    popup.style.fontSize = `${size}px`;
    popup.style.paddingTop = "6px";
    popup.style.lineHeight = "1";
    popup.style.textAlign = side;
  }
  const hidden = { visibility: "hidden" };
  const shown = { visibility: "visible" };
  popup.animate([hidden, shown], { delay: Math.max(0, start - 1), duration: 1, fill: "both" });
  popup.animate([shown, hidden], { delay: end - 1, duration: 1, fill: "forwards" });
};

import type { Page } from "playwright-core";

export type VisibleText = { title: string; description: string; blocks: string[]; hidden: number };

/**
 * Text of the page that a person would see, by blocks, and how many it hides. Chrome decides, because CSS can hide
 * a text in many ways that cannot be seen in the HTML.
 */
export async function visibleText(page: Page): Promise<VisibleText> {
  // tsx wraps functions with this helper, which does not exist inside the page.
  await page.evaluate("globalThis.__name ??= (value) => value");
  return page.evaluate(() => {
    type Rgba = [number, number, number, number];
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const colors = new Map<string, Rgba>();
    const rgba = (css: string): Rgba => {
      const known = colors.get(css);
      if (known) return known;
      if (!canvas) throw new Error("no canvas to read colours");
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = css;
      canvas.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0, a = 0] = canvas.getImageData(0, 0, 1, 1).data;
      colors.set(css, [r, g, b, a / 255]);
      return [r, g, b, a / 255];
    };

    const isVisible = (node: Text, parent: Element): boolean => {
      if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      let [left, top] = [box.left + scrollX, box.top + scrollY];
      let [right, bottom] = [box.right + scrollX, box.bottom + scrollY];
      const style = getComputedStyle(parent);
      if (Number.parseFloat(style.fontSize) < 6) return false;

      let opacity = 1;
      let background: Rgba | "image" | null = null;
      for (let el: Element | null = parent; el; el = el.parentElement) {
        const css = getComputedStyle(el);
        opacity *= Number(css.opacity);
        if (
          /^(inset\((50|100)%|circle\(0|polygon\(0(px|%)? 0(px|%)?(, 0(px|%)? 0(px|%)?)*\))/.test(
            css.clipPath,
          )
        )
          return false;
        if (css.clip !== "auto" && /^rect\((0|1)px,? (0|1)px,? (0|1)px,? (0|1)px\)$/.test(css.clip))
          return false;
        if (el !== document.body && el !== document.documentElement && css.overflow !== "visible") {
          const clip = el.getBoundingClientRect();
          left = Math.max(left, clip.left + scrollX);
          top = Math.max(top, clip.top + scrollY);
          right = Math.min(right, clip.right + scrollX);
          bottom = Math.min(bottom, clip.bottom + scrollY);
        }
        if (background) continue;
        if (css.backgroundImage !== "none") background = "image";
        else if (rgba(css.backgroundColor)[3] > 0.5) background = rgba(css.backgroundColor);
      }
      if (opacity < 0.1) return false;
      const width = Math.max(document.documentElement.scrollWidth, innerWidth);
      if (Math.min(right, width) - Math.max(left, 0) < 3 || bottom - Math.max(top, 0) < 3) return false;

      // Over an image or a gradient the contrast is unknown, and big headings often use one.
      if (background === "image") return true;
      const back = background ?? [255, 255, 255, 1];
      const ink = rgba(style.webkitTextFillColor);
      const distance = Math.max(...[0, 1, 2].map((i) => Math.abs((ink[i] ?? 0) - (back[i] ?? 0))));
      return distance * ink[3] > 24;
    };

    const inline = (el: Element) => /^(inline|contents|ruby)/.test(getComputedStyle(el).display);
    const blocks: { owner: Element; text: string }[] = [];
    let hidden = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      const text = node.textContent ?? "";
      if (!parent || parent.closest("script, style, noscript, template, iframe, textarea")) continue;
      if (!text.trim()) {
        const last = blocks.at(-1);
        if (last) last.text += text;
        continue;
      }
      if (!isVisible(node as Text, parent)) {
        hidden++;
        continue;
      }
      let owner: Element = parent;
      while (inline(owner) && owner.parentElement) owner = owner.parentElement;
      const last = blocks.at(-1);
      if (last?.owner === owner) last.text += text;
      else blocks.push({ owner, text });
    }
    return {
      title: document.title,
      description: document.querySelector<HTMLMetaElement>('meta[name="description" i]')?.content ?? "",
      blocks: blocks.map((block) => block.text),
      hidden,
    };
  });
}

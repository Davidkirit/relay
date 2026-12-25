import { $, el, replay } from "./dom.js";

let shown = null;

/** Size the word so it fills the stage, without getting taller than its space. */
function fit(span) {
  const box = $("word");
  span.style.fontSize = "100px";
  const wide = (box.clientWidth * 0.93) / span.offsetWidth;
  const tall = (box.clientHeight * 0.98) / 74; // Capitals are about 74% of the font size.
  span.style.fontSize = `${Math.floor(100 * Math.min(wide, tall))}px`;
}

/** Countdown numbers tick in place. Other words blur out as the next one blurs in. */
export function setWord(text, counting) {
  if (shown?.text === text) return;
  const old = shown?.span;
  if (old && counting && shown.counting) {
    old.textContent = text;
    fit(old);
    replay(old, "tick");
    shown.text = text;
    return;
  }
  const span = el("span", { textContent: text, className: old ? "in" : "" });
  $("word").append(span);
  fit(span);
  if (old) {
    old.className = "out";
    old.addEventListener("animationend", () => old.remove(), { once: true });
    setTimeout(() => old.remove(), 600);
  }
  shown = { text, span, counting };
}

export const refit = () => shown && fit(shown.span);
addEventListener("resize", refit);

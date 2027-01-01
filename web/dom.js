export const $ = (id) => document.getElementById(id);

export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((child) => child !== null));
  return node;
}

/** Replay a CSS animation class. */
export function replay(node, name) {
  node.classList.remove(name);
  void node.offsetWidth;
  node.classList.add(name);
  node.addEventListener("animationend", () => node.classList.remove(name), { once: true });
}

/** Change text only when it differs, so each change can be shown happening. */
export function setText(node, text, effect = "swap") {
  if (node.dataset.text === text) return;
  const first = node.dataset.text === undefined;
  node.dataset.text = text;
  node.textContent = text;
  if (!first && effect) replay(node, effect);
}

export const txUrl = (tx) => `https://stellar.expert/explorer/testnet/tx/${tx}`;
export const contractUrl = (id) => `https://stellar.expert/explorer/testnet/contract/${id}`;

export function link(href, text) {
  return el("a", { href, textContent: text, target: "_blank", rel: "noreferrer" });
}

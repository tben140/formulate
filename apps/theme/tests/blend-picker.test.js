import { expect, it } from "vitest";
import "../assets/blend-picker.js";

it.each([
  ["d3,k2,mg", "2,3", ""],
  ["d3,mg", "3", ""],
  ["d3,mg", "2", "data-vegan-only"],
])("preserves choices for an unavailable preset %s %s %s", (codes, sizes, flag) => {
  document.body.innerHTML = `<blend-picker data-max="4" data-sizes="${sizes}">
    <button ref="preset" data-codes="${codes}" ${flag}>Preset</button>
    <input ref="ingredient" type="checkbox" value="d3" checked>
    <input ref="ingredient" type="checkbox" value="mg">
    <input type="hidden" ref="codes">
  </blend-picker>`;
  const button = document.querySelector("button");
  expect(button?.hidden).toBe(true);
  button?.click();
  expect(document.querySelector('input[ref="codes"]')?.getAttribute("value")).toBe("d3");
});

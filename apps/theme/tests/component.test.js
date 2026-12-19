import { describe, expect, it } from "vitest";

import { Component } from "@theme/component";

class OuterThing extends Component {}
class InnerThing extends Component {}
customElements.define("outer-thing", OuterThing);
customElements.define("inner-thing", InnerThing);

describe("Component", () => {
  it("collects its own refs, one or many, and not a nested component's", () => {
    document.body.innerHTML = `
      <outer-thing>
        <button ref="go"></button>
        <input ref="field"><input ref="field">
        <inner-thing><span ref="go"></span></inner-thing>
      </outer-thing>`;
    const outer = /** @type {OuterThing} */ (document.querySelector("outer-thing"));
    const inner = /** @type {InnerThing} */ (document.querySelector("inner-thing"));
    expect(outer.refs.go).toBe(document.querySelector("button"));
    expect(outer.refs.field).toHaveLength(2);
    expect(inner.refs.go).toBe(document.querySelector("span"));
  });

  it("isolates listeners across repeated connections", () => {
    const element = /** @type {OuterThing} */ (document.createElement("outer-thing"));
    let calls = 0;
    for (let i = 1; i <= 3; i++) {
      document.body.append(element);
      const { signal } = element;
      element.addEventListener("click", () => calls++, { signal });
      element.click();
      expect(calls).toBe(i);
      element.remove();
      expect(signal.aborted).toBe(true);
      element.click();
      expect(calls).toBe(i);
    }
  });

  it("aborts its signal when removed, so listeners go with it", () => {
    document.body.innerHTML = "<outer-thing></outer-thing>";
    const element = /** @type {OuterThing} */ (document.querySelector("outer-thing"));
    const { signal } = element;
    element.remove();
    expect(signal.aborted).toBe(true);
  });
});

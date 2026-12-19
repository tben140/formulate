import { parse } from "react-native-svg";
import { inlineStyles } from "react-native-svg/css";

// react-native-svg uses css-select with a native tree adapter. A Metro build
// alone cannot tell us whether a parser upgrade still matches the right nodes.
it("applies an embedded SVG rule only to the matching path", () => {
  const tree = parse(
    '<svg><style>g > path.accent { fill: #bd2371; }</style><g><path class="accent" d="M0 0"/><path d="M1 1"/></g></svg>',
    inlineStyles,
  );
  expect(tree).toBeTruthy();
  expect(tree?.children).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        props: expect.objectContaining({
          children: [
            expect.objectContaining({
              props: expect.objectContaining({
                style: expect.objectContaining({ fill: "#bd2371" }),
              }),
            }),
            expect.objectContaining({
              props: expect.not.objectContaining({
                style: expect.objectContaining({ fill: "#bd2371" }),
              }),
            }),
          ],
        }),
      }),
    ]),
  );
});

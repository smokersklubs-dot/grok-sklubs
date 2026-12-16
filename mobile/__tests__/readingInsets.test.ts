import { readingInsets } from "../src/readingInsets";

test("phones and split view preserve the full safe area", () => {
  expect(readingInsets(320, { left: 0, right: 0 }, 760)).toEqual({ paddingLeft: 0, paddingRight: 0 });
  expect(readingInsets(675, { left: 52, right: 18 }, 760)).toEqual({ paddingLeft: 52, paddingRight: 18 });
});

test("landscape and tablet columns center between asymmetric cutouts", () => {
  expect(readingInsets(1194, { left: 0, right: 0 }, 760)).toEqual({ paddingLeft: 217, paddingRight: 217 });
  expect(readingInsets(932, { left: 60, right: 20 }, 760)).toEqual({ paddingLeft: 106, paddingRight: 66 });
});

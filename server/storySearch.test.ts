import { describe, expect, it } from "vitest";
import { storySearchConditions } from "./storySearch.js";

describe("story list search", () => {
  it("includes the public ID, headline and reporter", () => {
    expect(storySearchConditions(" st-1042 ")).toEqual(
      ["publicId", "headline", "reporter.name"].map((field) => ({
        [field]: { $regex: "st-1042", $options: "i" },
      })),
    );
  });

  it.each(["(Q2)", "3.5%", "C++", "[Draft]", "A|B", "(", "A\\B"])(
    "matches %s as literal text",
    (query) => {
      const pattern = storySearchConditions(query)[0].publicId!;
      const regex = new RegExp(pattern.$regex, pattern.$options);
      expect(regex.test("Report " + query)).toBe(true);
      expect(regex.test("Report 395% Q2 C Draft A B")).toBe(false);
    },
  );
});

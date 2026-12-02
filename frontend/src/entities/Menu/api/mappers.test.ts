import { toMenuItem } from "./mappers";

describe("toMenuItem", () => {
  it("renames the columns", () => {
    expect(
      toMenuItem({ id: "i1", title: "Меню", link: "/simple-menu", class_name: "highlight1", item_group: "main" }),
    ).toEqual({
      id: "i1",
      title: "Меню",
      link: "/simple-menu",
      className: "highlight1",
      group: "main",
    });
  });
});

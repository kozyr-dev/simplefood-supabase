import { toOrder } from "./mappers";

const row = {
  id: "o1",
  number: 8,
  status: "new" as const,
  shipping_method: "delivery" as const,
  name: "Олена",
  email: "o@example.com",
  phone: "0671234567",
  address: "Миколаїв",
  comments: null,
  subtotal: 37800,
  legacy_dishes_text: null,
  created_at: "2026-12-01T10:00:00+00:00",
  items: [
    { product_id: "p2", title: "Компот", unit_price: 3000, quantity: 1, line_total: 3000, position: 1 },
    { product_id: null, title: "Борщ", unit_price: 17400, quantity: 2, line_total: 34800, position: 0 },
  ],
};

describe("toOrder", () => {
  it("maps the order and its lines in the customer's order", () => {
    const order = toOrder(row);

    expect(order).toMatchObject({ number: 8, shippingMethod: "delivery", subtotal: 37800, legacyItemsText: null });
    expect(order.items).toEqual([
      { productId: null, title: "Борщ", unitPrice: 17400, quantity: 2, lineTotal: 34800 },
      { productId: "p2", title: "Компот", unitPrice: 3000, quantity: 1, lineTotal: 3000 },
    ]);
  });

  it("keeps an old-site order's dish list", () => {
    expect(toOrder({ ...row, items: [], legacy_dishes_text: "Борщ x2" })).toMatchObject({
      items: [],
      legacyItemsText: "Борщ x2",
    });
  });
});

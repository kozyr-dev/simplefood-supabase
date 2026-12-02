import { toSettings } from "./mappers";

describe("toSettings", () => {
  it("maps the row to the site's settings, SEO defaults included", () => {
    const share = { id: "m1", path: "m1.jpg", alt: null, width: 1200, height: 630 };

    expect(
      toSettings({
        site_name: "Simple Food",
        phone: "067 401 38 00",
        address: null,
        working_hours: "10:00-20:00",
        taking_orders_hours: null,
        facebook: null,
        instagram: "https://instagram.com/x",
        seo_title: null,
        seo_description: "Доставка",
        share,
      }),
    ).toEqual({
      siteName: "Simple Food",
      phone: "067 401 38 00",
      address: null,
      workingHours: "10:00-20:00",
      takingOrdersHours: null,
      facebook: null,
      instagram: "https://instagram.com/x",
      seo: { title: null, description: "Доставка", shareImage: share },
    });
  });
});

import type { Page, Product } from "@/shared/api";
import { toPage } from "./mappers";

const product: Product = {
  id: "p1",
  slug: "borsch",
  title: "Борщ",
  description: '<p>Смачний</p><script>alert(1)</script><img src="x" onerror="alert(2)">',
  price: 18900,
  weight: 300,
  calories: null,
  available: true,
  featured: false,
  favorite: false,
  image: null,
  categories: [],
};

const page = (sections: Page["sections"]): Page => ({
  id: "page",
  slug: "home",
  title: "Home",
  seo: { title: null, description: null, shareImage: null },
  sections,
});

describe("toPage", () => {
  it("cleans every HTML field staff can write", () => {
    const result = toPage(
      page([
        {
          id: "1",
          type: "image-banner",
          title: null,
          button: null,
          image: null,
          backgroundColor: null,
          text: '<p onclick="x()">Hi</p>',
        },
        {
          id: "2",
          type: "video",
          title: null,
          placeholderImage: null,
          videoUrl: null,
          description: "<script>x</script><b>ok</b>",
        },
        {
          id: "3",
          type: "content",
          title: null,
          button: null,
          image: null,
          content: '<a href="javascript:x()">l</a>',
          embedCode: null,
        },
        {
          id: "4",
          type: "contact",
          title: null,
          content: "<p>a</p><style>x</style>",
          secondaryContent: '<iframe src="https://evil.example"></iframe><p>b</p>',
          mapEmbedCode: null,
          showForm: true,
          formTitle: null,
        },
        {
          id: "5",
          type: "products",
          title: null,
          source: "selected",
          layout: "grid",
          anchorId: null,
          className: null,
          products: [product],
        },
      ]),
    );
    const [banner, video, content, contact, products] = result.sections;

    expect(banner).toMatchObject({ text: "<p>Hi</p>" });
    expect(video).toMatchObject({ description: "<b>ok</b>" });
    expect(content).toMatchObject({ content: "<a>l</a>" });
    expect(contact).toMatchObject({ content: "<p>a</p>", secondaryContent: "<p>b</p>" });
    expect(products.type === "products" && products.products[0].description).toBe('<p>Смачний</p><img src="x" />');
  });

  it("keeps an allowed map embed and drops anything else", () => {
    const map = '<iframe src="https://www.google.com/maps/embed?pb=1" width="600" height="450"></iframe>';
    const [ok, bad] = toPage(
      page([
        {
          id: "1",
          type: "contact",
          title: null,
          content: null,
          secondaryContent: null,
          mapEmbedCode: map,
          showForm: false,
          formTitle: null,
        },
        {
          id: "2",
          type: "content",
          title: null,
          button: null,
          image: null,
          content: null,
          embedCode: '<iframe src="https://evil.example/x"></iframe>',
        },
      ]),
    ).sections;

    expect(ok.type === "contact" && ok.mapEmbedCode).toContain("https://www.google.com/maps/embed");
    expect(bad).toMatchObject({ embedCode: null });
  });

  it("leaves the other section types and empty fields alone", () => {
    const gallery = { id: "1", type: "image-gallery" as const, title: "Фото", images: [] };
    const banner = {
      id: "2",
      type: "image-banner" as const,
      title: null,
      button: null,
      image: null,
      backgroundColor: null,
      text: null,
    };

    expect(toPage(page([gallery, banner])).sections).toEqual([gallery, banner]);
  });
});

import { toBlogPost, toBlogPostSummary } from "./mappers";

const row = {
  id: "b1",
  slug: "autumn",
  title: "Осінь",
  excerpt: "Нове меню",
  published_at: "2026-10-01T10:00:00+00:00",
  image: null,
  categories: [{ id: "c1", name: "Новини", slug: "news" }],
};

describe("blog mappers", () => {
  it("maps a list row, an empty excerpt when there is none", () => {
    expect(toBlogPostSummary(row)).toEqual({
      id: "b1",
      slug: "autumn",
      title: "Осінь",
      excerpt: "Нове меню",
      publishedAt: "2026-10-01T10:00:00+00:00",
      image: null,
      categories: [{ id: "c1", name: "Новини", slug: "news" }],
    });
    expect(toBlogPostSummary({ ...row, excerpt: null }).excerpt).toBe("");
  });

  it("maps a full post with its SEO", () => {
    const post = toBlogPost({
      ...row,
      text: "# Осінь",
      updated_at: "2026-10-02T10:00:00+00:00",
      seo_title: "SEO",
      seo_description: null,
      share: null,
    });

    expect(post).toMatchObject({ text: "# Осінь", updatedAt: "2026-10-02T10:00:00+00:00" });
    expect(post.seo).toEqual({ title: "SEO", description: null, shareImage: null });
  });
});

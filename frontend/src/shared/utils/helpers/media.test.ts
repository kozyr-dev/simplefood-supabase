import type { Media } from "@/shared/api";
import { imageProps, mediaUrl, prefixContentImages, storageImageProps, storageUrl, type StorageMedia } from "./media";

const photo: Media = {
  id: "m1",
  url: "/uploads/borsch.jpg",
  alt: "Борщ",
  width: 1600,
  height: 1200,
  formats: { medium: { url: "/uploads/medium_borsch.jpg", width: 750, height: 563 } },
};

describe("media helpers", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_API_URL = "https://api.example";
  });

  it("puts uploads on the API's public address; absolute URLs stay", () => {
    expect(mediaUrl("/uploads/a.jpg")).toBe("https://api.example/uploads/a.jpg");
    expect(mediaUrl("https://cdn.example/a.jpg")).toBe("https://cdn.example/a.jpg");
  });

  it("uses a variant when asked and present, the original otherwise", () => {
    expect(imageProps(photo, "medium")).toEqual({
      src: "https://api.example/uploads/medium_borsch.jpg",
      width: 750,
      height: 563,
      alt: "Борщ",
    });
    expect(imageProps(photo, "small").src).toBe("https://api.example/uploads/borsch.jpg");
  });

  it("has an empty alt and a fallback size when the API has none", () => {
    expect(imageProps({ ...photo, alt: null, width: null, height: null, formats: null })).toMatchObject({
      alt: "",
      width: 1200,
      height: 800,
    });
  });

  it("prefixes /uploads images in editor HTML, nothing else", () => {
    expect(prefixContentImages('<img src="/uploads/a.jpg"><img src="https://x.example/b.jpg">')).toBe(
      '<img src="https://api.example/uploads/a.jpg"><img src="https://x.example/b.jpg">',
    );
  });
});

describe("Storage media helpers", () => {
  const photo: StorageMedia = {
    id: "0b9f",
    path: "0b9f.webp",
    alt: "Борщ",
    width: 1600,
    height: 1200,
  };

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abc.supabase.co";
  });

  it("builds the public URL of the media bucket", () => {
    expect(storageUrl("0b9f.webp")).toBe("https://abc.supabase.co/storage/v1/object/public/media/0b9f.webp");
  });

  it("keeps the slashes of a nested path and encodes each segment", () => {
    expect(storageUrl("2026/11/борщ з пампушками.jpg")).toBe(
      "https://abc.supabase.co/storage/v1/object/public/media/2026/11/" + encodeURIComponent("борщ з пампушками.jpg"),
    );
    expect(storageUrl("a/b?c#d.png")).toBe("https://abc.supabase.co/storage/v1/object/public/media/a/b%3Fc%23d.png");
  });

  it("never doubles a slash: trailing on the URL, leading on the path", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321/";
    expect(storageUrl("/0b9f.webp")).toBe("http://127.0.0.1:54321/storage/v1/object/public/media/0b9f.webp");
  });

  it("gives next/image the URL, the size and the alt text", () => {
    expect(storageImageProps(photo)).toEqual({
      src: "https://abc.supabase.co/storage/v1/object/public/media/0b9f.webp",
      width: 1600,
      height: 1200,
      alt: "Борщ",
    });
  });

  it("has an empty alt and a fallback size when the row has none", () => {
    expect(storageImageProps({ ...photo, alt: null, width: null, height: null })).toMatchObject({
      alt: "",
      width: 1200,
      height: 800,
    });
  });
});

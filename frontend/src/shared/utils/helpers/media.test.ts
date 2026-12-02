import type { Media } from "@/shared/api";
import { storageImageProps, storageUrl } from "./media";

describe("Storage media helpers", () => {
  const photo: Media = {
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

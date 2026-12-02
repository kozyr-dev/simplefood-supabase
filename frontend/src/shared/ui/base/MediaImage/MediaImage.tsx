import Image, { type ImageProps } from "next/image";
import type { Media } from "@/shared/api";
import { storageImageProps } from "@/shared/utils/helpers/media";

interface MediaImageProps extends Omit<ImageProps, "src" | "width" | "height" | "alt"> {
  media: Media;
}

/**
 * An image from the Storage bucket `media`: its URL, its size and the
 * editor's alt text. Pass `sizes` where the image is narrower than the
 * screen, so next/image serves a small enough width (Storage has no size
 * variants: S10).
 */
export default function MediaImage({ media, ...rest }: MediaImageProps) {
  const { src, width, height, alt } = storageImageProps(media);
  return <Image src={src} width={width} height={height} alt={alt} {...rest} />;
}

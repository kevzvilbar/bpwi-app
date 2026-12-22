import type { ImgHTMLAttributes } from 'react';

type RawImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'alt'> & { alt: string };

/**
 * A plain `<img>` for photos next/image cannot serve: signed or authenticated field evidence, local blob/object-URL
 * previews, and signatures that must print exactly as stored. It is the single place the app opts out of the
 * `no-img-element` rule, so a missing `alt` is a type error everywhere else.
 */
export function RawImage(props: RawImageProps) {
  // eslint-disable-next-line @next/next/no-img-element -- signed/private URLs and blob previews cannot go through the next/image optimizer
  return <img {...props} alt={props.alt} />;
}

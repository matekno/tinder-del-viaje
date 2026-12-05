"use client";

// Las fotos vienen de Wikimedia ya en el tamaño justo: no hace falta next/image.
/* eslint-disable @next/next/no-img-element */

import { useState } from "react";
import type { Card } from "@/lib/types";
import { cx, gradient } from "@/lib/ui";

type Props = { card: Card; className?: string; collage?: boolean; gray?: boolean; emojiSize?: string; emojiTop?: boolean };

export function Photo({ card, className, collage = true, gray, emojiSize = "text-7xl", emojiTop }: Props) {
  const [broken, setBroken] = useState<string[]>([]);
  const ok = (u?: string | null): u is string => !!u && !broken.includes(u);
  const onError = (u: string) => () => setBroken((b) => [...b, u]);
  const filter = gray ? "grayscale contrast-125 brightness-75" : "";
  const gallery = (card.image.gallery || []).filter(ok);

  if (collage && gallery.length >= 3) {
    return (
      <div className={cx("grid grid-cols-3 grid-rows-2 gap-0.5 bg-black", className)}>
        <img src={gallery[0]} alt="" onError={onError(gallery[0])} className={cx("col-span-2 row-span-2 h-full w-full object-cover", filter)} draggable={false} />
        <img src={gallery[1]} alt="" onError={onError(gallery[1])} className={cx("h-full w-full object-cover", filter)} draggable={false} />
        <img src={gallery[2]} alt="" onError={onError(gallery[2])} className={cx("h-full w-full object-cover", filter)} draggable={false} />
      </div>
    );
  }

  const url = card.image.url;
  if (ok(url)) {
    return (
      <div className={cx("bg-black", className)}>
        <img src={url} alt="" onError={onError(url)} className={cx("h-full w-full object-cover", filter)} draggable={false} />
      </div>
    );
  }

  return (
    <div className={cx("flex justify-center", emojiTop ? "items-start pt-[22%]" : "items-center", className, gray && "grayscale")} style={{ background: gradient(card.category) }}>
      <span className={cx(emojiSize, "drop-shadow-lg")}>{card.emoji}</span>
    </div>
  );
}

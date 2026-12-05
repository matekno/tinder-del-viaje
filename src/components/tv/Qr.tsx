"use client";

import QRCode from "qrcode";
import { useEffect, useState, useSyncExternalStore } from "react";

const noop = () => () => {};

export function useAppUrl() {
  return useSyncExternalStore(noop, () => window.location.origin, () => "");
}

export function Qr({ size = 320 }: { size?: number }) {
  const url = useAppUrl();
  const [svg, setSvg] = useState("");
  useEffect(() => {
    if (url) QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" }).then(setSvg);
  }, [url]);
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="rounded-3xl bg-white p-4" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="text-[30px] font-bold text-white/90">{url.replace(/^https?:\/\//, "")}</div>
    </div>
  );
}

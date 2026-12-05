"use client";

import { useState } from "react";
import { Stage } from "@/components/tv/Stage";
import type { Card, Trip } from "@/lib/types";
import { Lobby } from "./Lobby";
import { Tutorial } from "./Tutorial";

export type Samples = { swipe: Card; variants: Card; flip: Card };

export function TvHome({ trip, samples, lobby }: { trip: Trip; samples: Samples; lobby: boolean }) {
  const [mode, setMode] = useState<"tutorial" | "lobby">(lobby ? "lobby" : "tutorial");
  return (
    <Stage>
      {mode === "tutorial" && <Tutorial trip={trip} samples={samples} onEnd={() => setMode("lobby")} />}
      {mode === "lobby" && <Lobby trip={trip} onTutorial={() => setMode("tutorial")} />}
    </Stage>
  );
}

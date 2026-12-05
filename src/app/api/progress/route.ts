import { getProgress, isRevealed } from "@/lib/db";
import { json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET() {
  return json({ ...getProgress(), revealed: { londres: isRevealed("londres"), paris: isRevealed("paris") } });
}

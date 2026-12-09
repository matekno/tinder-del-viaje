import { journey, trip } from "@/lib/data";
import { JourneyView } from "./JourneyView";

export default function Page() {
  return <JourneyView members={trip.members} journey={journey} />;
}

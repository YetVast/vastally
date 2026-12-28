import { ConnectionCentreView } from "@yetvast/auth-ui";
import "@/components/yetvastauth/connection-centre.css";

export default function YetVastAuthLoading() {
  return (
    <section
      className="yvConnectionCentreScope"
      aria-label="Loading Yet Vast Auth Connection Centre"
    >
      <ConnectionCentreView isLoading applicationName="VastMatchesVerse" />
    </section>
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { FlightGame } from "@/game/ui/FlightGame";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({ meta: [
    { title: "Fligth Simulater — Voo e combate aéreo" },
    { name: "description", content: "Voa por um arquipélago em 3D, escolhe o teu avião e enfrenta caças e navios." },
    { property: "og:title", content: "Fligth Simulater — Voo e combate aéreo" },
    { property: "og:description", content: "Quatro aviões, um grande arquipélago e missões de combate aéreo e naval." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: FlightGame,
});

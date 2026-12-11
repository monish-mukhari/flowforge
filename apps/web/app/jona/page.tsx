import { JonaChat } from "../../components/JonaChat";
import { RequireSession } from "../../components/RequireSession";
import { Suspense } from "react";
import { LoadingDots } from "../../components/LoadingDots";
export default function JonaPage() {
  return (
    <RequireSession>
      <Suspense fallback={<LoadingDots label="Loading chat" />}>
        <JonaChat />
      </Suspense>
    </RequireSession>
  );
}

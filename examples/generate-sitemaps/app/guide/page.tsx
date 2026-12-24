import { Suspense } from "react";

async function SlowNote() {
  await new Promise((resolve) => setTimeout(resolve, 300));
  return <p>This note arrives late.</p>;
}

export const dynamic = "force-dynamic";

/** The heading is in the first HTML. The note is streamed: a reader without JavaScript only sees "Loading". */
export default function Guide() {
  return (
    <main>
      <h1>How to choose a lamp</h1>
      <Suspense fallback={<p>Loading</p>}>
        <SlowNote />
      </Suspense>
    </main>
  );
}

// Route handlers are not pages and have no metadata.
export function GET() {
  return new Response("feed");
}

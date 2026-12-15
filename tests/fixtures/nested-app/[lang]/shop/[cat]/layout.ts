export function generateStaticParams({ params }: { params: { lang?: string } }) {
  return [{ cat: `${params.lang}-shoes` }];
}
export default function Layout() {
  return null;
}
